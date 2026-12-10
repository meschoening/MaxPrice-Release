import { Component, useEffect, type ErrorInfo, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { emit } from "@tauri-apps/api/event";
import {
  chatgptPopoutView,
  LIMIT_STATE_WORDS,
  popoutNoDataWords,
  popoutView,
  RANKED_ROW_WORDS,
  rankedPopoutView,
  trayRankedPopoutView,
  type PopoutHead,
  type Provider,
  type PopoutLimitRow,
  type PopoutViewState,
  type RankedPopoutRow,
  type RankedPopoutViewState,
} from "@maxprice/shared";
import { insideTauri } from "../lib/tauri";
import { relaunchApp } from "../lib/relaunch";
import { UPDATE_OPEN_LEAF_EVENT } from "../lib/update-offer";
import { cn } from "../lib/utils";
import { MembershipNameView } from "./membership-name";
import { ProviderMark } from "./provider-mark";
import { usePendingUpdate, usePopoutData } from "../state/use-popout-data";
import { useNowTick } from "../state/use-now-tick";
import { useSettings } from "../state/use-settings";

// The tray Popout (map #168 M3; ADR-0050, rebuilt as ADR-0163 §1's Figure):
// the most used limit as a figure over a meter (ADR-0142 §2), then plain
// rows that never repeat it — the other windows of one Membership, the
// Model-scoped one setting-gated, or with several the next three
// Memberships and `N more` — then Today, a pending-only update row, and the
// Open and Quit buttons. Every quantity is a popout-owned sidecar fetch
// (use-popout-data — T5 decision 8); every window manipulation lives Rust-side
// (ADR-0050 — blur dismissal never reaches this file; Esc invokes hide_popout).
//
// The event this bundle listens for ("popout:shown") and the commands the
// buttons invoke (Open, Quit, and Relaunch after an Engine stop) are the
// popout's whole IPC surface, per the ACL note in capabilities/popout.json.

// Fire a Tauri command and log its rejection — never `void` it (the hub's
// rule): the popout is the only UI on screen when it is open, and a dead
// button that logs nothing is indistinguishable from a working one.
function run(command: string, action: () => Promise<unknown>): void {
  action().catch((err: unknown) => {
    console.warn(`[popout] ${command} failed:`, err);
  });
}

export function Popout(): React.ReactElement {
  // Esc dismisses; the hide lives Rust-side like every window manipulation.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && insideTauri()) void invoke("hide_popout");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <PopoutErrorBoundary>
      <PopoutDash />
    </PopoutErrorBoundary>
  );
}

function PopoutDash(): React.ReactElement {
  // 1Hz so the head's reset countdown stays current. Throttled by the OS
  // while the window is hidden, which is exactly when nobody is looking.
  const now = useNowTick(1000);
  const data = usePopoutData();
  const pendingUpdate = usePendingUpdate();
  const { data: settings } = useSettings();

  const ladder = {
    anyError: data.anyError,
    engineStopped: data.engineStopped,
    settled: data.settled,
    ready: data.ready,
    hasData: data.hasData,
    todayCost: data.todayCost,
    todayTokens: data.todayTokens,
    now,
    allOrganizations: data.allOrganizations,
  };
  // While the Scope holds a ChatGPT Membership (#801, ADR-0168 §7) the
  // Popout reads the tray's set over both Providers (`data.tray`).
  const tray = data.tray;
  const ranked =
    tray?.kind === "ranked"
      ? trayRankedPopoutView({ ...ladder, memberships: tray.memberships })
      : tray === null && data.ranked !== null
        ? rankedPopoutView({ ...ladder, ...data.ranked })
        : null;
  const view =
    tray?.kind === "chatgpt"
      ? chatgptPopoutView({ ...ladder, membership: tray.membership })
      : popoutView({
          ...ladder,
          reading: data.reading,
          usageConnection: data.usageConnection,
          limits: data.limits,
          windowStates: data.windowStates,
          plan: data.plan,
          showModelLimit: settings?.showModelLimit ?? false,
          organizationName: data.organizationName,
        });

  const drawn = ranked ?? view;

  return (
    <div className="popout-root" role="group" aria-label="MaxPrice">
      {ranked === null ? (
        <PopoutBody view={view} providers={data.providers} />
      ) : (
        <RankedPopoutBody view={ranked} providers={data.providers} />
      )}
      {pendingUpdate !== null ? <UpdateRow version={pendingUpdate} /> : null}
      <PopoutActions relaunch={drawn.kind === "down" && drawn.stopped} />
    </div>
  );
}

// Exported for its test: pure over the view state, unlike the hook-fed dash.
export function PopoutBody({
  view,
  providers = ["anthropic"],
}: {
  view: PopoutViewState;
  // The Tracked providers, whose first session the first-launch inset waits
  // for (#801).
  providers?: readonly Provider[];
}): React.ReactElement {
  if (view.kind === "loading") return <div className="pbody" />;
  if (view.kind === "down") {
    return (
      <div className="pbody centered">
        <div className="inset danger pstate">
          <p className="lead">
            <span className="pdot" aria-hidden />
            {view.stopped ? (
              "MaxPrice’s engine stopped — relaunch to start it again."
            ) : (
              <>MaxPrice isn&apos;t responding — open the window to retry.</>
            )}
          </p>
        </div>
      </div>
    );
  }
  if (view.kind === "no-data") {
    return (
      <div className="pbody centered">
        <div className="inset pstate">
          <p>{popoutNoDataWords(providers)}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="pbody">
      <PopoutHeadView head={view.head} />
      <div className="prows">
        {view.rows.map((row) => (
          <LimitRow key={row.key ?? row.kind} row={row} />
        ))}
      </div>
      <TodayRow label={view.todayLabel} cost={view.todayText} tokens={view.todayTokensText} />
    </div>
  );
}

// Today closes the body under a hairline (ADR-0163 §1): its label, the day's
// tokens, and the cost at the trailing edge.
function TodayRow({
  label,
  cost,
  tokens,
}: {
  label: string;
  cost: string;
  tokens: string;
}): React.ReactElement {
  return (
    <div className="ptoday">
      <span className="name">{label}</span>
      <span className="tokens num">{tokens}</span>
      <b className="num">{cost}</b>
    </div>
  );
}

// The ranked Popout (#638; ADR-0163 §1): the most used window's head, the
// next three most used Memberships a row each, `N more` for the rest, then
// Today. Every row is one 30px `.prow`, the height the shell gives each line
// (`popout_content_height`). Exported for its test; the ladder's other
// states are `PopoutBody`'s.
export function RankedPopoutBody({
  view,
  providers,
}: {
  view: RankedPopoutViewState;
  providers?: readonly Provider[];
}): React.ReactElement {
  if (view.kind !== "ranked") return <PopoutBody view={view} providers={providers} />;
  return (
    <div className="pbody">
      <PopoutHeadView head={view.head} />
      <div className="prows">
        {view.rows.map((row) => (
          <RankedRow key={row.key} row={row} />
        ))}
        {view.more !== null ? (
          <div className={cn("prow pmore", view.more.hot && "hot")}>
            <span className="name">{view.more.text}</span>
          </div>
        ) : null}
      </div>
      <TodayRow label={view.todayLabel} cost={view.todayText} tokens={view.todayTokensText} />
    </div>
  );
}

// One Membership: its name (`wk` for a window that is not the 5-hour one),
// then its most used live window's percent, in the text colour at any level:
// no row has a meter (ADR-0163 §1). A stale reading keeps its last-known
// percent, greyed, beside "key expired"; an idle one an em dash; the rest
// their state's words (`RANKED_ROW_WORDS`). A name that does not fit keeps
// its start and ends in an ellipsis (`MembershipNameView`, #872).
// While both Providers show, its Provider's mark leads it (ADR-0168 §6, §7),
// and a Credit limit is tagged `credit` (#801).
function RankedRow({ row }: { row: RankedPopoutRow }): React.ReactElement {
  const name = (
    <span className="name pname">
      {row.provider !== undefined ? <ProviderMark provider={row.provider} /> : null}
      <MembershipNameView name={row.name} className="pname-text" title={row.label} />
      {row.windowTag !== null ? (
        <span className={cn("pwtag", row.windowTag === "credit" && "credit")}>{row.windowTag}</span>
      ) : null}
    </span>
  );
  if (row.state === "readable" && row.pct !== null) {
    return (
      <div className="prow">
        {name}
        <b className="pval num">{row.pct}%</b>
      </div>
    );
  }
  if (row.state === "stale") {
    return (
      <div className="prow off" data-state="stale">
        {name}
        <span className="pnote">{LIMIT_STATE_WORDS.stale}</span>
        <b className="pval quiet num">{row.pct === null ? "—" : `${row.pct}%`}</b>
      </div>
    );
  }
  if (row.state === "idle" || row.state === "readable") {
    return (
      <div className="prow off">
        {name}
        <b className="pval quiet num">—</b>
      </div>
    );
  }
  return (
    <div className="prow off" data-state={row.state}>
      {name}
      <span className="pnote">{RANKED_ROW_WORDS[row.state]}</span>
    </div>
  );
}

// One window row of the one-Membership Popout: its percent, or an em dash,
// quiet, when there is no fresh reading (ADR-0030: never a stale percent). A
// plan with no such limit says so in the percent's place (`none on Ultra`,
// ADR-0142 §2). A ChatGPT Membership's `Credits` line shows its balance in
// the percent's place (`1,250`, ADR-0168 §5).
function LimitRow({ row }: { row: PopoutLimitRow }): React.ReactElement {
  const { label, pct } = row;
  if (row.valueText !== undefined) {
    return (
      <div className="prow">
        <span className="name">{label}</span>
        <b className="pval num">{row.valueText}</b>
      </div>
    );
  }
  return (
    <div className={pct === null ? "prow off" : "prow"}>
      <span className="name">{label}</span>
      {row.note !== null ? (
        <span className="pnote">{row.note}</span>
      ) : (
        <b className={cn("pval num", pct === null && "quiet")}>{pct === null ? "—" : `${pct}%`}</b>
      )}
    </div>
  );
}

// The head (ADR-0163 §1): the name of what it describes, the most used
// limit's percent as a display figure, its window and reset on one line, and
// a meter the Popout's full width, the meter alone turning amber or red. With
// no window in flight an em dash over an empty meter reads `Nothing used`;
// while no limit can be read, an inset in its place. All three keep one
// height, so the shell sizes the window by the rows alone. A name that does
// not fit keeps its start and ends in an ellipsis (`MembershipNameView`).
function PopoutHeadView({ head }: { head: PopoutHead }): React.ReactElement {
  if (head.kind === "none") {
    return (
      <div className="phead inset">
        <p className="lead">No limits read</p>
        <p>Connect an account in Settings.</p>
      </div>
    );
  }
  // The name's query container (`.mname-acct`'s cap, #872), led by its
  // Provider's mark while both Providers show (#801).
  const name = (
    <div className="pfig-who">
      {head.provider !== undefined ? <ProviderMark provider={head.provider} /> : null}
      <MembershipNameView name={head.name} title={head.title} />
    </div>
  );
  if (head.kind === "idle") {
    return (
      <div className="phead idle">
        {name}
        <span className="pfig-num quiet num" aria-label="No window in use">
          —
        </span>
        <span className="pfig-meta">{head.note ?? "Nothing used"}</span>
        <span className="pmeter" aria-hidden />
      </div>
    );
  }
  return (
    <div className="phead">
      {name}
      <span className="pfig-num num">{head.valueText}</span>
      <span className="pfig-meta num">{head.metaText}</span>
      <span
        className="pmeter"
        role="meter"
        aria-valuenow={head.pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Most used limit: ${head.valueText}`}
        data-tone={head.tone ?? undefined}
      >
        <i style={{ width: `${Math.min(100, head.pct)}%` }} />
      </span>
    </div>
  );
}

// The pending-only update row (charter decision 6), one row above the actions
// (ADR-0163 §1). Clicking it opens the top bar's Update leaf in the main
// window (ADR-0166 §8) — the broadcast reaches it even after a "Later" closed
// it — then opens the main window in the same gesture (the blur of which hides
// this popout, Rust-side).
function UpdateRow({ version }: { version: string }): React.ReactElement {
  const open = (): void => {
    if (!insideTauri()) return;
    run("open update flow", async () => {
      await emit(UPDATE_OPEN_LEAF_EVENT, { version });
      await invoke("open_main_window");
    });
  };
  return (
    <button type="button" className="pupdate" onClick={open}>
      <span className="up" aria-hidden>
        ↑
      </span>
      Update available
      <span className="ver num">v{version}</span>
    </button>
  );
}

// The two doors out, side by side (ADR-0163 §1): Open, the primary button,
// and Quit — shared verbatim with the error fallback below: whatever else
// has gone wrong, these must behave identically. After an Engine stop a
// third leads them at full width as the primary button (ADR-0112 §4):
// Relaunch MaxPrice, the one way back, which restarts the app without
// `--hidden` so the window comes back even after a login launch. Exported
// for its test.
export function PopoutActions({ relaunch = false }: { relaunch?: boolean }): React.ReactElement {
  return (
    <div className="pactions">
      {relaunch ? (
        <button
          type="button"
          className="chip active wide"
          onClick={() => run("relaunch_app", relaunchApp)}
        >
          Relaunch MaxPrice
        </button>
      ) : null}
      <button
        type="button"
        className={cn("chip", !relaunch && "active")}
        onClick={() => run("open_main_window", () => invoke("open_main_window"))}
      >
        Open
      </button>
      <button
        type="button"
        className="chip"
        onClick={() => run("quit_app", () => invoke("quit_app"))}
      >
        Quit
      </button>
    </div>
  );
}

// The popout's error boundary (the hub's pattern): a frameless tray surface
// has no titlebar, no menu and no reload — if its tree throws, React 19 tears
// the whole root down and a tray click re-shows a blank window with no way to
// reach the app or quit it. The fallback keeps both doors open.
class PopoutErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(err: unknown, info: ErrorInfo): void {
    console.error("[popout] render failed:", err, info.componentStack);
  }

  render(): ReactNode {
    return this.state.failed ? <PopoutFallback /> : this.props.children;
  }
}

function PopoutFallback(): React.ReactElement {
  return (
    <div className="popout-root" role="group" aria-label="MaxPrice">
      <div className="pbody centered">
        <div className="inset danger pstate">
          <p className="lead">
            <span className="pdot" aria-hidden />
            Popout UI error — restart the app.
          </p>
        </div>
      </div>
      <PopoutActions />
    </div>
  );
}
