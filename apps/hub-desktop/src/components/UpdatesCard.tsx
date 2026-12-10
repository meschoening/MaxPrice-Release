import { useEffect, useRef, useState } from "react";
import type { Update } from "@tauri-apps/plugin-updater";
import { USER_GUIDE_ADDRESS } from "@maxprice/shared";
import { ControlRow, LinkRow, Row } from "@/components/Rows";
import { StateLine } from "@/components/state-lines";
import { logHubEvent } from "@/lib/hub-log";
import { updateCardView, type UpdateCardState } from "@/lib/update-card";
import { applyUpdate, detectUpdate, updatesSupported } from "@/lib/updater";
import { openUserGuide, USER_GUIDE_HREF } from "@/lib/user-guide";
import { useAutostart } from "@/state/use-autostart";
import { useNowTick } from "@/state/use-now-tick";
import { autostartRow } from "@/lib/presentation";

// App info — the console's sixth card (map #143). A plain `panel card` peer of
// the other five, not a recessive treatment and not a footer strip: the console's
// whole grammar is a vertical stack of equal-weight cards, and a button that
// restarts the hub does not belong in furniture.
//
// The card-head's status slot is deliberately EMPTY. Every other card fills it
// with that card's health; a version behind is not a fault, so filling it would
// both duplicate the Updates row and rank "there's a newer build" alongside "the
// daemon is unreachable".
//
// Eyebrow "App info" rather than "Updates": the row below is already called
// Updates, and the client's own Settings section holding the version is
// literally App info (map #100 T3) — one design system, one name for where a
// version lives.
//
// Every update string is in `lib/update-card.ts`; this file is structure and
// wiring only. All copy decisions live there with their reasoning.
//
// Starts at login (ADR-0051) follows the Updates row, moved here when the
// Hub status card went (ADR-0163 §3): it is the app's, not the daemon's. The User guide row (#564) closes the card, as it closes the client's App
// info: the guide's address as a link, which opens the Hub tray app's Overview
// in the default browser. Its words are the client's, from the shared
// user-guide constants.
export function UpdatesCard(): React.ReactElement {
  const now = useNowTick();
  // The platform gate is STATIC and resolved once, at mount — never inferred
  // from `check()` returning null, which means "up to date" AND "no entry for
  // your platform" indistinguishably (map #143). Windows and macOS, the
  // platforms hub-latest.json carries (ADR-0148 §7).
  const [state, setState] = useState<UpdateCardState>(() =>
    updatesSupported() ? { kind: "idle" } : { kind: "unsupported" },
  );

  // The probed handle, held across the two steps. Re-probing to install would
  // double the round-trips and could answer differently in between, so step 2
  // installs exactly the update step 1 showed. A ref, not state: it is never
  // rendered, and the plugin handle is not a value to diff on.
  const held = useRef<Update | null>(null);

  const runCheck = (manual: boolean): void => {
    setState({ kind: "checking" });
    detectUpdate()
      .then((probe) => {
        if (probe.status === "unsupported") {
          setState({ kind: "unsupported" });
          return;
        }
        if (probe.status === "up-to-date") {
          held.current = null;
          setState({ kind: "up-to-date", checkedAt: new Date().toISOString() });
          return;
        }
        held.current = probe.update;
        setState({ kind: "available", version: probe.version });
      })
      .catch((err: unknown) => {
        const detail = err instanceof Error ? err.message : String(err);
        logHubEvent(`updates: ${manual ? "manual" : "launch"} check failed — ${detail}`);
        // A MANUAL failure is a state worth showing — a human asked and
        // deserves an answer. A LAUNCH failure is swallowed back to `idle`
        // (map #143 Q11): the hub autostarts at login, so the probe routinely
        // races the network coming up, and surfacing that as an error in a
        // console nobody opens for three days is a false alarm about a
        // condition that resolved in ninety seconds. The manual button is that
        // failure's remedy, and `idle` reads "we don't know" — which is true.
        setState(manual ? { kind: "error", detail } : { kind: "idle" });
      });
  };

  const runInstall = (): void => {
    const update = held.current;
    if (update === null) return;
    const version = update.version;
    setState({ kind: "installing", version });
    // This promise does not resolve: on Windows the plugin hands the installer
    // to ShellExecuteW and then calls `std::process::exit(0)` (#144), and on
    // macOS `applyUpdate` relaunches the app once the new one is in place. Only
    // the rejection path is reachable, and it is the one T2's table does not cover
    // — it returns to `available` with the button live and an `.err` line
    // under the same disclosure, the console's established shape for a failed
    // action (the firewall fix and Compact now do exactly this).
    applyUpdate(update).catch((err: unknown) => {
      const detail = err instanceof Error ? err.message : String(err);
      logHubEvent(`updates: install of ${version} failed — ${detail}`);
      setState({ kind: "available", version, installError: detail });
    });
  };

  // The launch probe. It reaches NOBODY by design — the console window is
  // `visible: false` at launch, though its webview mounts anyway — and that is
  // the point: it pre-populates the card so opening the console shows the answer
  // instantly instead of after a click. A LATENCY win, not a reach win. The real
  // answer to "nobody opens an always-on host's console" is a background probe
  // with a notification surface, which is its own effort (map #143, out of
  // scope).
  //
  // Exactly one webview probes. This card mounts only under <App/>, which
  // main.tsx renders for the `main` window alone (ADR-0050) — the always-alive
  // tray popout mounts <Popout/> and never sees this tree. The capability file
  // reinforces it: `updater:default` is granted to the `main` window only.
  //
  // The ref guard is for React StrictMode's deliberate double-invoke in dev; the
  // effect body is a network call, not an idempotent subscription.
  const probed = useRef(false);
  useEffect(() => {
    if (probed.current) return;
    probed.current = true;
    if (!updatesSupported()) return;
    runCheck(false);
    // Mount-only: the probe is a one-shot at launch, not a reaction to anything.
    // (No exhaustive-deps suppression needed — the react-hooks plugin is scoped
    // to apps/desktop in the flat config, so naming the rule here is an error.)
  }, []);

  const view = updateCardView(state, now);
  // Pending reads as "unsupported" ⇒ no row, rather than a row that flickers
  // through a wrong answer on the way to the right one.
  const { data: autostart } = useAutostart();
  const login = autostartRow(autostart ?? "unsupported");

  return (
    <section className="panel card" aria-label="App info">
      <div className="card-head">
        <h2 className="ctitle">App info</h2>
        <span className="status" />
      </div>
      <div className="krows">
        <Row label="Version" value={__APP_VERSION__} />
        <ControlRow label="Updates">
          <b title={view.valueTitle}>{view.value}</b>
          {view.sub !== undefined ? <span className="sub">{view.sub}</span> : null}
          {/* Step 1 — cheap and consequence-free, so it lives in the row. */}
          {view.action !== undefined ? (
            <button
              type="button"
              className="chip"
              disabled={view.action.disabled}
              onClick={() => {
                runCheck(true);
              }}
            >
              {view.action.label}
            </button>
          ) : null}
        </ControlRow>
      </div>
      {/* Step 2 — consequential, so it lives in the disclosure, at the
          right of the restart sentence. The control relocates rather than
          mutating: the sentence cannot be skipped on the way to the button.
          No dot — a newer build existing is not a fault, and spending the warn
          colour here would devalue the firewall item in Needs attention; and
          no box, inside a Container (ADR-0166 §10). (`chip active` is glass's
          name for the recipe the mock drew as `.chip.accent`.) */}
      {view.below?.kind === "disclosure" ? (
        <>
          <StateLine
            role="note"
            title={view.below.lead}
            reason={view.below.body}
            action={
              <button
                type="button"
                className="chip active"
                disabled={view.below.action.disabled}
                onClick={runInstall}
              >
                {view.below.action.label}
              </button>
            }
          />
          {view.below.error !== undefined ? (
            <p className="err" title={view.below.error.title}>
              {view.below.error.message}
            </p>
          ) : null}
        </>
      ) : null}
      {view.below?.kind === "err" ? <p className="err">{view.below.body}</p> : null}
      {view.below?.kind === "hint" ? (
        <p className="hint">
          {view.below.before}
          <code>{view.below.code}</code>
          {view.below.after}
        </p>
      ) : null}
      {/* Last in the card, below the Updates row's disclosure, so the
          disclosure stays under the row it belongs to. */}
      <div className="krows">
        {/* Does the always-on hub actually survive a reboot (ADR-0051)? Read
            from the host's own registry, not the daemon — and read-only: the
            one "no" the operator can act on is their own Task Manager opt-out,
            which this app honours instead of silently overriding. Absent
            entirely off Windows, where we manage no login entry. */}
        {login !== null ? (
          <Row
            label="Starts at login"
            value={login.value}
            warn={login.warn}
            title="Whether this installed app is registered to launch when you log in"
          />
        ) : null}
        <LinkRow
          label="User guide"
          value={USER_GUIDE_ADDRESS}
          href={USER_GUIDE_HREF}
          onClick={openUserGuide}
        />
      </div>
    </section>
  );
}
