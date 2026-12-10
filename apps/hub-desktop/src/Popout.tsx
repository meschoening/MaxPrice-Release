import { Component, useEffect, type ErrorInfo, type ReactNode } from "react";
import {
  hubDaemonDot,
  hubDaemonLabel,
  hubDaemonState,
  hubDotPulse,
  hubKeyRow,
  isDeliberateLoopback,
  liveClientCount,
  type HubAppStatus,
  type HubDaemonState,
  type HubRowStatus,
} from "@maxprice/shared";
import { useHubDaemonExited } from "@/state/use-hub-daemon-exited";
import { useHubStatus } from "@/state/use-hub-status";
import { useHubClients } from "@/state/use-hub-clients";
import { useHubStream } from "@/state/use-hub-stream";
import { useFirewallCheck } from "@/state/use-firewall";
import {
  hidePopout,
  openMainWindow,
  quitApp,
  relaunchApp,
  setPopoutShape,
  setTrayTone,
  setTrayTooltip,
} from "@/lib/tauri";
import { dotVariant } from "@/lib/dot-variant";
import { applyStoredTheme } from "@/lib/theme";
import { popoutHeadlineLine, popoutShape, trayTone, trayTooltip } from "@/lib/presentation";

// Fire a Tauri command and log its rejection — never `void` it. Both sides of
// these calls name the command with a STRING (lib/tauri.test.ts pins all three
// precisely because a one-sided rename fails silently), and the popout is the
// only hub UI on screen when it is open: a dead button that logs nothing is
// indistinguishable from a working one. The label IS the command name, so the
// warning points straight at the pinned string.
function run(command: string, action: () => Promise<void>): void {
  action().catch((err: unknown) => {
    console.warn(`[hub] ${command} failed:`, err);
  });
}

// The hub Popout (ADR-0050, ADR-0163 §2): the glance surface that replaced
// the native two-item tray menu, Headline since Map 11. The Hub's state leads
// as a large word beside its dot, with the clients line under it; beneath
// that, only what needs doing (a key row or the Access row while its dot is
// not the good one, and ChatGPT while a login is signed out, ADR-0168 §8);
// then the actions as buttons. A stopped daemon
// (ADR-0112 §6) trades the clients line for what Restart hub does, and puts
// Restart hub above Open and Quit. Every word comes from @maxprice/shared's
// hub-rows.ts, through presentation.ts; nothing here re-derives a state. The
// shell sizes the window for what it lists before it shows (TrayStatus below).
export function Popout(): React.ReactElement {
  const { data: status, isError } = useHubStatus();
  const { data: firewall } = useFirewallCheck();
  // A focus refetch so re-opening corrects the last-shown count within one
  // loopback round-trip: showing the window flips document.visibilityState,
  // and the app-wide default disables focus refetch — the popout is the
  // surface that wants it. Accepted artifact per T3: the count can be a blink
  // stale on open.
  const { data: clients } = useHubClients({ refetchOnFocus: true });

  const exited = useHubDaemonExited(isError);
  const daemon = hubDaemonState(isError, status, firewall, exited);
  const count = clients !== undefined ? liveClientCount(clients.clients) : null;

  // theme-boot.js stamps <html data-theme> once before first paint and
  // re-stamps only on an OS flip. This webview is created at launch and only
  // ever hidden/shown (never reloaded), so that boot stamp would otherwise be
  // frozen for the whole process — changing the console's Appearance would
  // leave the popout in the launch Theme, and globals.css keys the popout's
  // tokens and its wash off `:root[data-theme]`. Re-stamp from storage on
  // every show.
  //
  // No IPC needed, and deliberately none: the popout blur-hides the instant
  // the console takes focus, so it can never be VISIBLE while the Theme is
  // changed — a stamp on show is always current. The `storage` listener is
  // belt-and-braces (the two webviews are same-origin, so it may fire live),
  // never the path this relies on.
  useEffect(() => {
    applyStoredTheme();
    const onVisibility = (): void => {
      if (document.visibilityState !== "hidden") applyStoredTheme();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("storage", applyStoredTheme);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("storage", applyStoredTheme);
    };
  }, []);

  // Esc dismisses. The keydown is ours; the hide is Rust's (T3: all window
  // manipulation lives in Rust — blur dismissal never reaches this file).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") run("hide_popout", hidePopout);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return <PopoutContent daemon={daemon} status={status} liveClients={count} />;
}

// The Popout's markup, props only, so the tests render it without a Hub.
// `status` is the console's (the Claude Accounts and the password state);
// `liveClients` is null while the roster has not been fetched.
//
// `role="group"`, not `role="menu"`: the frame holds the headline and the
// rows as well as the buttons, and no arrow-key navigation exists (Esc is the
// only key we handle). The role can't simply be dropped — an `aria-label` on
// a role-less generic div is not exposed — so it names the surface instead of
// advertising navigation we don't implement.
export function PopoutContent({
  daemon,
  status,
  liveClients,
}: {
  daemon: HubDaemonState;
  status:
    | (HubRowStatus & Pick<HubAppStatus, "accounts"> & Partial<Pick<HubAppStatus, "chatgpt">>)
    | undefined;
  liveClients: number | null;
}): React.ReactElement {
  const shape = popoutShape(daemon, status);
  return (
    <div className="popout-frame" role="group" aria-label="MaxPrice Hub">
      <Headline
        dot={dotVariant(hubDaemonDot(daemon, isDeliberateLoopback(status)))}
        pulse={hubDotPulse(daemon)}
        state={hubDaemonLabel(daemon)}
        line={popoutHeadlineLine(daemon, liveClients)}
      />
      {shape.rows.length === 0 ? null : (
        <div className="pattention" role="group" aria-label="Needs attention">
          {shape.rows.map((row) => (
            <div key={row.key} className="prow">
              <span aria-hidden className={`dot ${dotVariant(row.dot)}`} />
              <span className="name">{row.name}</span>
              <span className="state">{row.words}</span>
            </div>
          ))}
        </div>
      )}
      <PopoutActions restart={shape.restart} />
    </div>
  );
}

// The headline (ADR-0163 §2): the app's name as a label, the Hub's state as
// a large word beside its dot, and one line under it.
function Headline({
  dot,
  pulse = false,
  state,
  line,
}: {
  dot: string;
  pulse?: boolean;
  state: string;
  line: string;
}): React.ReactElement {
  return (
    <div className="pheadline">
      <span className="plabel">MaxPrice Hub</span>
      <div className="pstate">
        <span aria-hidden className={`dot ${dot}${pulse ? " pulse-anim" : ""}`} />
        {state}
      </div>
      <p className="pline">{line}</p>
    </div>
  );
}

// The doors out, shared verbatim with the error fallback below — whatever
// else has gone wrong, these must behave identically. Open is the primary
// button; a stopped daemon puts Restart hub above both as the primary,
// full-width (ADR-0112 §6, ADR-0163 §2): the shell never respawns the daemon,
// so relaunching the whole hub app is the one way back.
function PopoutActions({ restart = false }: { restart?: boolean }): React.ReactElement {
  return (
    <div className="pactions">
      {restart ? (
        <button
          type="button"
          className="chip active wide"
          onClick={() => run("relaunch_app", relaunchApp)}
        >
          Restart hub
        </button>
      ) : null}
      <button
        type="button"
        className={restart ? "chip" : "chip active"}
        onClick={() => run("open_main_window", openMainWindow)}
      >
        Open
      </button>
      <button type="button" className="chip" onClick={() => run("quit_app", quitApp)}>
        Quit
      </button>
    </div>
  );
}

// The tray tooltip, and on macOS the menu-bar icon's tone (ADR-0148 §3), are
// driven from the popout webview, not the console (ADR-0050 amending
// ADR-0049): the popout is the semantic tray surface, it is always-alive
// (pre-created, only ever hidden), and it must open showing current chips —
// one webview, one writer. Rejections are logged, never swallowed: while both
// windows are hidden the tray is the only hub UI, and a silently frozen one is
// indistinguishable from a quiet hub.
//
// It is a render-nothing SIBLING of <Popout/> rather than an effect inside it,
// mounted outside the error boundary: React 19 unmounts the whole root on an
// uncaught render error, so an effect living in Popout would die with it and
// pin the tooltip on its last string forever. The SSE subscription rides along
// for the same reason — it exists to flip the tray fast when the daemon dies
// (no directory callbacks; the popout renders no directory).
export function TrayStatus(): null {
  useHubStream({ directories: false });
  const { data: status, isError } = useHubStatus();
  const { data: firewall } = useFirewallCheck();
  const exited = useHubDaemonExited(isError);

  const state = hubDaemonState(isError, status, firewall, exited);
  const tooltip = trayTooltip(state, status === undefined ? undefined : hubKeyRow(status.accounts));
  const tone = trayTone(state, status);
  // The Popout's shape, for the shell to size the window by before it shows
  // it (ADR-0050, ADR-0163 §2): how many rows it lists and whether Restart
  // hub stands above the actions. The same derivation the Popout renders.
  const shape = popoutShape(state, status);
  const rows = shape.rows.length;
  const restart = shape.restart;
  useEffect(() => {
    setTrayTooltip(tooltip).catch((err: unknown) => {
      console.warn("[hub] tray tooltip update failed:", err);
    });
  }, [tooltip]);
  useEffect(() => {
    setTrayTone(tone).catch((err: unknown) => {
      console.warn("[hub] tray icon update failed:", err);
    });
  }, [tone]);
  useEffect(() => {
    setPopoutShape(rows, restart).catch((err: unknown) => {
      console.warn("[hub] popout size update failed:", err);
    });
  }, [rows, restart]);

  return null;
}

// The popout's error boundary — local to this file on purpose, not a general
// facility (it is the app's only one). The popout is a frameless 224-wide tray
// surface with no titlebar, no menu and no reload: if its tree throws, React
// 19 tears the whole root down and the tray click re-shows a blank window with
// no way to reach the console or quit the hub. The fallback keeps both doors
// open at the popout's own size and styling.
export class PopoutErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(err: unknown, info: ErrorInfo): void {
    console.error("[hub] popout render failed:", err, info.componentStack);
  }

  render(): ReactNode {
    return this.state.failed ? <PopoutFallback /> : this.props.children;
  }
}

// The headline's honest state plus the actions. Recovery really is a
// relaunch — the boundary's state lives as long as this never-reloaded
// webview does.
function PopoutFallback(): React.ReactElement {
  return (
    <div className="popout-frame" role="group" aria-label="MaxPrice Hub">
      <Headline dot="bad" state="UI error" line="Restart the app to recover." />
      <PopoutActions />
    </div>
  );
}
