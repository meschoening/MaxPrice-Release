import { useRef, useState } from "react";
import { Link, matchPath, NavLink, useLocation, useNavigate } from "react-router-dom";
import { ArrowUpCircle, Check, Contrast, RotateCw, Search, TriangleAlert } from "lucide-react";
import {
  connectionRows,
  engineBusy,
  statusHead,
  updatedLine,
  type ConnectionsInput,
} from "@/lib/connections";
import { SETTINGS_ACCOUNTS_ANCHOR } from "@/lib/connect-flow";
import { finderShortcut } from "@/lib/finder";
import { isMacOS } from "@/lib/platform";
import { settingsSectionId, SETTINGS_SECTIONS } from "@/lib/settings-sections";
import { capitalized, cn } from "@/lib/utils";
import { useFinder } from "@/state/use-finder";
import { useLiveStatus } from "@/state/use-live-status";
import { useMachineAxis } from "@/state/use-machine-axis";
import { installUpdate, useUpdateOffer } from "@/state/use-update-offer";
import { UPDATE_TITLE, updateOfferView } from "@/lib/update-offer";
import { manualRefreshDisplay, useManualRefresh } from "@/state/use-manual-refresh";
import { useNowTick } from "@/state/use-now-tick";
import { useTimeDisplay } from "@/state/use-settings";
import { formatWallClock, PROVIDER_NAMES, type Provider } from "@maxprice/shared";
import { usePagePeriod } from "@/state/use-page-period";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ProviderChoice } from "@/lib/provider-scope-view";
import { useAccountsFilter } from "@/state/use-accounts-filter";
import { useProviderChoice } from "@/state/use-provider-choice";
import { FiltersButton, SetFilterChips } from "./filters-panel";
import { ProviderMark } from "./provider-mark";

// The top bar (ADR-0162 §1): one flat strip across the top of the window, not
// a Container, with a hairline under it. From the leading edge: the app's mark
// and name, the navigation, the status in words; at the trailing edge the set
// filters' chips (wide windows only), the Provider switch, Update while an
// update waits (ADR-0166 §8), Filters, the Find field and Appearance. As the
// window narrows it keeps its order and sheds words (`globals.css` § the top
// bar), and every control keeps its place. On Settings, where nothing is
// filtered, it shows neither the Provider switch nor Filters (ADR-0164 §5);
// Update is not a filter, so it stays.

const MAC = isMacOS();
const SHORTCUT = finderShortcut(MAC);

const NAV = [
  { to: "/live", label: "Live" },
  { to: "/projects", label: "Projects" },
  { to: "/settings", label: "Settings" },
] as const;

export function TopBar(): React.ReactElement {
  const onSettings = useLocation().pathname === "/settings";
  return (
    <header className="top-bar">
      <div className="tb-brand">
        <span className="logo dollar" aria-hidden />
        <span className="tb-wordmark">MaxPrice</span>
      </div>
      <Nav />
      <StatusButton />
      <span className="tb-grow" />
      {onSettings ? null : (
        <>
          <SetFilterChips />
          <ProviderSwitch />
        </>
      )}
      <UpdateButton />
      {onSettings ? null : <FiltersButton />}
      <FindField />
      <AppearanceButton />
    </header>
  );
}

// Live, Projects, Settings. Session detail keeps Projects selected (§2).
function Nav(): React.ReactElement {
  const { pathname } = useLocation();
  const onSession = matchPath("/sessions/:id", pathname) !== null;
  return (
    <nav className="tb-nav" aria-label="Primary">
      {NAV.map((n) => (
        <NavLink
          key={n.to}
          to={n.to}
          className={({ isActive }) =>
            cn((isActive || (onSession && n.to === "/projects")) && "active")
          }
        >
          {n.label}
        </NavLink>
      ))}
    </nav>
  );
}

// --- the status and Connections (§5) ------------------------------------------

function useConnectionsInput(now: number): ConnectionsInput {
  const machineAxis = useMachineAxis();
  return {
    connectionState: useLiveStatus((s) => s.connectionState),
    usageConnection: useLiveStatus((s) => s.usageConnection),
    usageLastReadAt: useLiveStatus((s) => s.usageLastReadAt),
    hubConnection: useLiveStatus((s) => s.hubConnection),
    // The last SETTLED hub state, feeding the sticky-connecting rule.
    lastSettledHub: useLiveStatus((s) => s.lastSettledHubConnection),
    hubSeed: useLiveStatus((s) => s.hubSeed),
    saturated: useLiveStatus((s) => s.saturation?.saturated ?? false),
    watcherDegraded: useLiveStatus((s) => s.watcherDegraded),
    machineCount: machineAxis.enabled ? machineAxis.folded.length : 0,
    chatgpt: useLiveStatus((s) => s.chatgpt),
    codexBinary: useLiveStatus((s) => s.codexBinary),
    codexKeychain: useLiveStatus((s) => s.codexKeychain),
    codexHomes: useLiveStatus((s) => s.codexHomes),
    now,
  };
}

// A dot and a few words beside the navigation; narrow, the dot alone. It
// opens Connections: a row per connection, when the data last updated, and
// Refresh, which keeps its ⇧R shortcut.
function StatusButton(): React.ReactElement {
  const now = useNowTick(1000);
  const input = useConnectionsInput(now);
  const rows = connectionRows(input);
  const head = statusHead(input, rows);
  const [open, setOpen] = useState(false);
  // While a manual refresh is in its transient window, ⇧R's included, a cue
  // beside the words says how it is going, so a refresh run with Connections
  // closed is seen (the retired refresh pill's job). It sits beside the
  // connection's words, never in their place, so a fault stays named; its
  // icon stays at every width, and the announcement is always in the tree.
  const phase = useManualRefresh((s) => s.phase);
  const added = useManualRefresh((s) => s.added);
  const failure = useManualRefresh((s) => s.failure);
  const manual = manualRefreshDisplay(phase, added, failure);
  const refreshText = manual === null ? null : capitalized(manual.text);
  const label = refreshText === null ? head.text : `${head.text}. ${refreshText}`;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className="tb-status"
        aria-label={`Connections: ${label}`}
        title={label}
        data-engine-busy={engineBusy(rows) ? "" : undefined}
      >
        <span className={cn("dot", head.tone, head.pulse && "pulse-anim")} aria-hidden />
        <span className="tb-statustext">{head.text}</span>
        {manual !== null ? (
          <span className={cn("tb-refresh", manual.tone === "warn" && "warn")} aria-hidden>
            {manual.busy ? (
              <RotateCw className="conn-spin" />
            ) : manual.tone === "warn" ? (
              <TriangleAlert />
            ) : (
              <Check />
            )}
            <span className="tb-refreshtext">{refreshText}</span>
          </span>
        ) : null}
        <span className="sr-only" aria-live="polite">
          {refreshText ?? ""}
        </span>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        collisionPadding={12}
        aria-label="Connections"
        className="menu connections gap-0 p-1.5 ring-0"
      >
        <div className="fp-head">
          <b>Connections</b>
        </div>
        <ul className="conn-rows">
          {rows.map((row) => (
            <li key={row.key} className="conn-row">
              <span className={cn("dot", row.tone)} aria-hidden />
              <span className="conn-name">{row.name}</span>
              {row.fix === "accounts" ? (
                <Link
                  className="conn-detail conn-fix"
                  to={`/settings#${SETTINGS_ACCOUNTS_ANCHOR}`}
                  onClick={() => setOpen(false)}
                >
                  {row.detail}
                </Link>
              ) : (
                <em className="conn-detail">{row.detail}</em>
              )}
            </li>
          ))}
        </ul>
        <ConnectionsFoot now={now} />
      </PopoverContent>
    </Popover>
  );
}

function ConnectionsFoot({ now }: { now: number }): React.ReactElement {
  const lastEventAt = useLiveStatus((s) => s.lastEventAt);
  const phase = useManualRefresh((s) => s.phase);
  const added = useManualRefresh((s) => s.added);
  const failure = useManualRefresh((s) => s.failure);
  const trigger = useManualRefresh((s) => s.trigger);
  const lastAddedAt = useManualRefresh((s) => s.lastAddedAt);
  // While a manual refresh is in its transient window it says how it went.
  // After it, new usage last arrived at the later of the stream's last event
  // and the last refresh that found some.
  const manual = manualRefreshDisplay(phase, added, failure);
  const updatedAt =
    lastEventAt === null || lastAddedAt === null
      ? (lastEventAt ?? lastAddedAt)
      : Math.max(lastEventAt, lastAddedAt);
  const line = manual === null ? updatedLine(updatedAt, now) : capitalized(manual.text);
  return (
    <div className="conn-foot">
      {/* Plain text: the status button's live region announces the refresh. */}
      <em className={cn(manual?.tone === "warn" && "text-warn")}>{line}</em>
      <button
        type="button"
        className="chip tb-ctl"
        onClick={trigger}
        disabled={manual?.busy === true}
        title="Refresh now (⇧R)"
      >
        <RotateCw aria-hidden className={cn(manual?.busy && "conn-spin")} />
        Refresh
        <kbd aria-hidden>⇧R</kbd>
      </button>
    </div>
  );
}

// --- Offline (ADR-0166 §11) ---------------------------------------------------

// Under the bar once the stream is Offline: what the figures on screen are
// worth, and Reconnect. Reconnecting stays in the status alone, so a brief
// drop never moves the page; this pushes it down, and goes when the
// connection returns. Reconnect is Connections' Refresh, which reopens a down
// stream at once rather than waiting out its backoff (ADR-0019).
export function OfflineStrip(): React.ReactElement | null {
  const offline = useLiveStatus((s) => s.offline);
  const lostAt = useLiveStatus((s) => s.connectionLostAt);
  const display = useTimeDisplay();
  const busy = useManualRefresh((s) => s.phase === "refreshing");
  const trigger = useManualRefresh((s) => s.trigger);
  if (!offline) return null;
  return (
    <div className="offline-strip" role="status">
      <span className="dot bad" aria-hidden />
      <p>
        <b>The engine isn’t answering.</b>
        {lostAt !== null ? ` These figures are from ${formatWallClock(lostAt, display)}.` : null}
      </p>
      <button type="button" className="chip" onClick={trigger} disabled={busy}>
        <RotateCw aria-hidden className={cn(busy && "conn-spin")} />
        Reconnect
      </button>
    </div>
  );
}

// --- the Provider switch (§3) -------------------------------------------------

function ProviderSwitch(): React.ReactElement | null {
  const period = usePagePeriod();
  const filter = useAccountsFilter(period, { withMoney: false });
  const provider = useProviderChoice((s) => s.provider);
  const setProvider = useProviderChoice((s) => s.setProvider);
  return (
    <ProviderSwitchView
      providers={filter?.model.providers ?? []}
      value={provider}
      onChange={setProvider}
    />
  );
}

// All, Claude, ChatGPT, each Provider led by its mark; nothing at all on an
// install whose tracked Accounts are one Provider's. A choice whose Provider
// no tracked Account has any more reads All.
export function ProviderSwitchView({
  providers,
  value,
  onChange,
}: {
  providers: readonly Provider[];
  value: ProviderChoice;
  onChange: (p: ProviderChoice) => void;
}): React.ReactElement | null {
  if (providers.length < 2) return null;
  const shown = value === "all" || providers.includes(value) ? value : "all";
  const choices: ProviderChoice[] = ["all", ...providers];
  return (
    <div className="seg tb-provider" role="group" aria-label="Provider">
      {choices.map((p) => (
        <button
          key={p}
          type="button"
          className={cn(shown === p && "active")}
          aria-pressed={shown === p}
          aria-label={p === "all" ? "All Providers" : PROVIDER_NAMES[p]}
          onClick={() => onChange(p)}
        >
          {p === "all" ? (
            "All"
          ) : (
            <>
              <ProviderMark provider={p} />
              <span className="tb-lbl">{PROVIDER_NAMES[p]}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

// --- Update (ADR-0166 §8) -----------------------------------------------------

// The waiting update, in the accent colour; narrow, its icon alone. It opens a
// leaf under it with the one decision. Nothing at all while no update waits,
// which on Linux, with no updater, is always.
function UpdateButton(): React.ReactElement | null {
  const offer = useUpdateOffer((s) => s.offer);
  const dispatch = useUpdateOffer((s) => s.dispatch);
  const install = useRef<HTMLButtonElement>(null);
  const view = updateOfferView(offer);
  if (view === null) return null;
  return (
    <Popover
      open={view.open}
      // Every way out locks while it installs: the app is about to relaunch.
      onOpenChange={(next) => {
        if (!view.installing) dispatch({ type: next ? "open" : "close" });
      }}
    >
      <PopoverTrigger className="chip tb-ctl tb-update" aria-label={view.button}>
        <ArrowUpCircle aria-hidden />
        <span className="tb-lbl">{view.button}</span>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        collisionPadding={12}
        aria-label={UPDATE_TITLE}
        tabIndex={-1}
        // The decision's own button takes focus, as the dialog's did.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          install.current?.focus({ preventScroll: true });
        }}
        className="menu update-leaf gap-0 p-0 ring-0 outline-none"
      >
        <h3>{UPDATE_TITLE}</h3>
        <p>{view.body}</p>
        {view.installing ? (
          <span className="busy-hairline" aria-hidden>
            <i />
          </span>
        ) : null}
        {view.failure !== null ? (
          // A dialog's failure line; the reason, logged in full, rides as its
          // title.
          <p className="dialog-fail" role="alert" title={view.failure.title}>
            <span className="dot bad" aria-hidden />
            <span>{view.failure.message}</span>
          </p>
        ) : null}
        <div className="update-leaf-btns">
          <button
            type="button"
            className="chip"
            disabled={view.installing}
            onClick={() => dispatch({ type: "close" })}
          >
            Later
          </button>
          <button
            ref={install}
            type="button"
            className="chip active"
            disabled={view.installing}
            onClick={installUpdate}
          >
            {view.installing ? "Installing…" : "Install and relaunch"}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

// --- Find (§6) and Appearance (§1) --------------------------------------------

// A field in the bar that opens the finder; an icon when narrow.
function FindField(): React.ReactElement {
  const setOpen = useFinder((s) => s.setOpen);
  return (
    <button
      type="button"
      className="tb-find tb-ctl"
      aria-label={`Find (${SHORTCUT.aria})`}
      title={`Find (${SHORTCUT.aria})`}
      onClick={(e) => {
        // WebKit does not focus a clicked button, and the dialog hands focus
        // back to whatever held it when it opened.
        e.currentTarget.focus();
        setOpen(true);
      }}
    >
      <Search aria-hidden />
      <span className="tb-lbl">Find anything</span>
      <kbd className="tb-lbl" aria-hidden>
        {SHORTCUT.kbd}
      </kbd>
    </button>
  );
}

// Opens Settings › Appearance and changes nothing itself (ADR-0160).
function AppearanceButton(): React.ReactElement {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      className="chip icon-chip ghost-btn tb-ctl"
      aria-label="Appearance"
      title="Appearance, in Settings"
      onClick={() => void navigate(`/settings#${settingsSectionId(SETTINGS_SECTIONS.appearance)}`)}
    >
      <Contrast aria-hidden />
    </button>
  );
}
