import { useEffect, useRef, useState } from "react";
import type { Update } from "@tauri-apps/plugin-updater";
import { exit } from "@tauri-apps/plugin-process";
import { useLiveStatus } from "@/state/use-live-status";
import { insideTauri } from "@/lib/tauri";
import { relaunchApp } from "@/lib/relaunch";
import { detectUpdate, applyUpdate } from "@/lib/updater";
import { useBootPaintSettled } from "@/lib/boot-paint";
import { BootPhaseContext } from "@/lib/boot-phase";
import { bootProgressView, bootStoppedWhere, type BootProgressView } from "@/lib/boot-steps";
import { showAppWindow } from "@/lib/window-show";
import {
  BOOT_PAINT_CEILING_MS,
  BOOT_WATCHDOG_MS,
  SPLASH_FADE_MS,
  bootErrorReason,
  revealHoldDelay,
  shouldReveal,
} from "@/lib/boot-splash";

// The full-window boot splash gate (map #75 T4; signal contract ADR-0047,
// progress ADR-0067, drawn as ADR-0166 §6's quiet line). From first paint
// until the engine's `ready` lands on the status stream, every route is gated:
// BootGate renders the splash INSTEAD of the app frame — no top bar — over the
// body's own wash, so the reveal never jumps background. Once ready has been
// shown for the minimum display, the frame mounts (entering on the 400ms rise
// via `.boot-frame`) while the splash fades 500ms above it, then unmounts.
//
// The splash owns pre-ready failure (never an infinite spinner): a terminal
// sidecar startup error (`bootFailure`, recorded by live-stream from
// SidecarStatus::Failed), a spent SSE reconnect budget (`disconnected`), OR a
// client-side watchdog (BOOT_WATCHDOG_MS) firing on a connected-but-never-ready
// channel — a hung engineReady on a slow/network mount — swaps the splash for
// a stop screen (ADR-0166 §7: a page on the window's own ground, no
// Container). Its words adapt: a hard failure vs a mere timeout (which may yet
// complete), so the timeout is never a false claim of failure. "Try again"
// relaunches the whole app (T4's recorded call): the Rust shell never respawns
// a dead sidecar in place, so a full relaunch is the only true rerun of the
// boot sequence. "Check for updates" PROBES in place and names what it found;
// installing it takes a second, explicit click (#150) — pre-ready the top
// bar's Update button does not exist yet, so the stop screen is the only place
// the one thing that could ship a fix is reachable. A healed connection (the
// `open` handler clears `bootFailure`) drops the screen back to the splash;
// `ready` always wins.
//
// After `ready`, the same screen answers an Engine stop (ADR-0112): the sidecar
// exited mid-session, recorded by live-stream as `engineStop`. The screen,
// worded for a stopped engine, REPLACES the frame rather than floating over
// it — the frame's numbers froze at the stop and every refetch fails — and
// `ready` stays true. It never shows a hidden window: while the app sits in
// the tray, the popout names the stop instead, and the screen waits for Open.
// "Try again" and the stop's Relaunch both restart without `--hidden`
// (`relaunchApp`), so the window comes back even after a login launch.

export function BootGate({ children }: { children: React.ReactNode }): React.ReactElement {
  const ready = useLiveStatus((s) => s.ready);
  const engineStop = useLiveStatus((s) => s.engineStop);
  // Stage 1 (ADR-0047): the engine's scan is done, so the frame MOUNTS — but
  // hidden beneath the still-opaque splash, so Live's queries run during the
  // hold instead of after it. Before ADR-0066 this mounted at reveal time, which
  // is why the app used to arrive before its contents did.
  const mounted = ready === true;
  // Stage 2 (ADR-0066): the landing page reports its data drawn.
  const paintSettled = useBootPaintSettled();
  // `revealing` starts the splash fade + the frame's rise; `splashGone`
  // unmounts the splash after that fade has run.
  const [revealing, setRevealing] = useState(false);
  const [splashGone, setSplashGone] = useState(false);
  const [minDisplayElapsed, setMinDisplayElapsed] = useState(false);
  const [ceilingElapsed, setCeilingElapsed] = useState(false);
  // When the splash first painted — the minimum-display clock. Stamped on
  // the first render, surviving re-renders (a StrictMode remount re-stamps
  // milliseconds later, which is harmless).
  const shownAtRef = useRef<number | null>(null);
  shownAtRef.current ??= performance.now();

  // The minimum-display floor, armed once the frame mounts: the remainder of
  // MIN_SPLASH_DISPLAY_MS, zero once the scan already outlasted it.
  useEffect(() => {
    if (!mounted) return;
    const shownAt = shownAtRef.current ?? performance.now();
    const timer = setTimeout(
      () => setMinDisplayElapsed(true),
      revealHoldDelay(shownAt, performance.now()),
    );
    return () => clearTimeout(timer);
  }, [mounted]);

  // The deadlock breaker, on its own clock from `ready`.
  useEffect(() => {
    if (!mounted) return;
    const timer = setTimeout(() => setCeilingElapsed(true), BOOT_PAINT_CEILING_MS);
    return () => clearTimeout(timer);
  }, [mounted]);

  useEffect(() => {
    if (revealing) return;
    if (!shouldReveal({ minDisplayElapsed, paintSettled, ceilingElapsed })) return;
    // Two frames, so the commit carrying real numbers has actually PAINTED
    // before the splash starts fading off it. One rAF only guarantees we run
    // before the next paint, not after the last one.
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setRevealing(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [revealing, minDisplayElapsed, paintSettled, ceilingElapsed]);

  useEffect(() => {
    if (!revealing) return;
    const timer = setTimeout(() => setSplashGone(true), SPLASH_FADE_MS);
    return () => clearTimeout(timer);
  }, [revealing]);

  // The frame unmounts with the stop: nothing frozen behind the screen.
  if (engineStop !== null) return <EngineStopScreen reason={engineStop} />;

  return (
    <>
      {mounted ? (
        <BootPhaseContext.Provider value={revealing ? "reveal" : "hold"}>
          {children}
        </BootPhaseContext.Provider>
      ) : null}
      {splashGone ? null : <BootSplash revealing={revealing} />}
    </>
  );
}

function retryBoot(): void {
  relaunchApp().catch((err: unknown) => console.error("[boot] relaunch failed:", err));
}

function quitApp(): void {
  if (insideTauri()) {
    exit(0).catch((err: unknown) => console.error("[boot] exit failed:", err));
  } else {
    window.close();
  }
}

// The stop screen's own "Check for updates". Pre-ready the top bar's Update
// button does not exist yet, so this is the only reachable OTA path; after an
// Engine stop, the bar has unmounted with the frame.
type UpdateAction =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "available"; version: string; note?: string }
  | { phase: "installing"; version: string }
  | { phase: "note"; text: string };

// What a stop screen says. The Boot gate's two (a hard failure, a mere
// timeout) and the Engine stop's share one page and one set of doors.
type StopCopy = {
  label: string;
  tone: "bad" | "warn";
  title: string;
  body: string;
  retryLabel: string;
  retryNote: string;
};

const BOOT_FAILED: StopCopy = {
  label: "Startup failed",
  tone: "bad",
  title: "MaxPrice couldn’t start",
  body: "The data engine didn’t come up, so there’s nothing to show yet.",
  retryLabel: "Try again",
  retryNote: "Trying again restarts MaxPrice and its data engine.",
};

const BOOT_DELAYED: StopCopy = {
  label: "Startup delayed",
  tone: "warn",
  title: "MaxPrice is still starting",
  body: "This is taking longer than a usual launch.",
  retryLabel: "Try again",
  retryNote: "Trying again restarts MaxPrice and its data engine.",
};

// ADR-0112 §3: the Boot gate's stop screen worded for a stopped engine. Its
// reason is the shell's own record of the exit, as the boot screen's is its
// startup failure.
const ENGINE_STOPPED: StopCopy = {
  label: "Engine stopped",
  tone: "bad",
  title: "MaxPrice’s engine stopped",
  body: "The data engine exited while MaxPrice was running, so nothing here can update.",
  retryLabel: "Relaunch",
  retryNote: "Relaunching restarts MaxPrice and its data engine.",
};

// The Engine stop screen: the page alone on the window's wash, in the splash's
// full-window layer, with no frame mounted behind it. Exported for its test.
export function EngineStopScreen({ reason }: { reason: string }): React.ReactElement {
  return (
    <div className="boot-splash" data-phase="error">
      <StopPage copy={ENGINE_STOPPED} reason={reason} stoppedWhere={null} />
    </div>
  );
}

function BootSplash({ revealing }: { revealing: boolean }): React.ReactElement {
  const ready = useLiveStatus((s) => s.ready);
  const progress = useLiveStatus((s) => s.bootProgress);
  const bootFailure = useLiveStatus((s) => s.bootFailure);
  const connectionState = useLiveStatus((s) => s.connectionState);
  const paintSettled = useBootPaintSettled();
  // Client-side boot watchdog: after BOOT_WATCHDOG_MS a connected-but-never-
  // ready channel surfaces the same stop screen (the timeout reason). Always
  // armed on mount; the pre-ready gate below suppresses it once ready/revealing.
  const [timedOut, setTimedOut] = useState(false);

  // Pre-ready failure only: once ready is known (or the reveal has begun)
  // the stop screen can never appear — post-ready trouble belongs to the top
  // bar's status, apart from an Engine stop, which BootGate answers in place
  // of the frame.
  const errorReason =
    revealing || ready === true ? null : bootErrorReason(bootFailure, connectionState, timedOut);
  const phase = errorReason !== null ? "error" : revealing ? "reveal" : "loading";
  // The step model (ADR-0067). `null` = no measured progress: the wire carried
  // none (a pre-ADR-0067 sidecar), and the bar runs indeterminate.
  const view = bootProgressView({ ready, progress, paintSettled, revealing });
  const stoppedWhere = phase === "error" ? bootStoppedWhere(view) : null;
  // A hard failure (dead/unreachable sidecar) vs a mere timeout (the channel is
  // up, ready just hasn't landed and may yet). The copy softens for the latter.
  const hardFailure = bootFailure !== null || connectionState === "disconnected";

  // The window is created hidden; this commit is the first thing worth looking
  // at, so it is what puts the window on screen (see lib/window-show.ts). Here
  // rather than in BootGate because BootGate's first render is the splash — but
  // it is also the render that mounts the app frame later, and the window must
  // follow the splash, not the frame. Every boot path reaches this component,
  // the pre-ready stop screen included.
  useEffect(() => {
    showAppWindow();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), BOOT_WATCHDOG_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="boot-splash" data-phase={phase}>
      {errorReason !== null ? (
        <StopPage
          copy={hardFailure ? BOOT_FAILED : BOOT_DELAYED}
          reason={errorReason}
          stoppedWhere={stoppedWhere}
        />
      ) : (
        <SplashLine view={view} />
      )}
    </div>
  );
}

// The splash itself (ADR-0166 §6): the mark and the name on one line, one thin
// bar, and under it the step's name with its count. The bar's width is the
// measured progress alone (ADR-0067). Exported for its test.
export function SplashLine({ view }: { view: BootProgressView | null }): React.ReactElement {
  return (
    <div className="boot-gate" role="status">
      <div className="boot-lockup">
        <span className="logo dollar" aria-hidden />
        <span className="wordmark">MaxPrice</span>
      </div>
      {view === null ? (
        // The no-progress degrade (ADR-0067): a sidecar that reports no boot
        // progress gives us no way to tell a long scan from a wedged one, so
        // the bar runs indeterminate rather than standing at a number it was
        // never told.
        <div className="boot-line unknown" aria-hidden>
          <i />
        </div>
      ) : (
        // The bar carries aria-valuenow rather than speaking through the
        // gate's polite live region: a value that moves ~4×/second would be a
        // screen-reader firehose, and a progressbar's value is not announced
        // on change. The step NAME below stays in the live region — it changes
        // four times a boot and each change is the one thing worth hearing.
        <div
          className="boot-line"
          role="progressbar"
          aria-label="Startup progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={view.percent}
        >
          <i style={{ width: `${view.percent}%` }} />
        </div>
      )}
      <p className="boot-step">
        <span className="sname">{view?.activeName ?? "Reading your Claude usage"}</span>
        {/* Hidden from the live region for the reason the bar's value is. */}
        {view !== null && view.count !== null ? (
          <span className="num" aria-hidden>
            {view.count}
          </span>
        ) : null}
      </p>
    </div>
  );
}

// The keys that, pressed alone, do not count as using the keyboard on the stop
// screen (StopPage's ring hold, #904).
const MODIFIER_KEYS: ReadonlySet<string> = new Set(["Shift", "Control", "Alt", "AltGraph", "Meta"]);

// The stop screen (ADR-0166 §7): a page on the window's own ground, with no
// Container — the mark and name, the title beside its dot, one sentence, where
// the boot stopped when that is known, the reason as it was logged, and one
// set of doors: retry (a relaunch either way), Check for updates, Quit.
function StopPage({
  copy,
  reason,
  stoppedWhere,
}: {
  copy: StopCopy;
  reason: string;
  stoppedWhere: string | null;
}): React.ReactElement {
  const [updateAction, setUpdateAction] = useState<UpdateAction>({ phase: "idle" });
  const retryBtn = useRef<HTMLButtonElement>(null);
  // Guard the async update flow against setState-after-unmount (BootGate
  // unmounts the splash once the fade completes).
  const cancelled = useRef(false);
  // The probed handle, held across the two steps. Re-probing to install would
  // double the round-trips and could answer differently in between, so step 2
  // installs exactly the update step 1 named. A ref, not state: it is never
  // rendered, and the plugin handle is not a value to diff on (UpdatesRow).
  const held = useRef<Update | null>(null);

  useEffect(() => {
    return () => {
      cancelled.current = true;
    };
  }, []);

  // The screen is the window's one interactive state — land focus on its
  // primary action. That focus is set by script before any input, which a
  // webview may take for keyboard focus and ring at once (#904), so the page
  // holds the ring off (`data-focus-ring`, globals.css) until the first key
  // that is not a modifier alone: from then on rings follow `:focus-visible`,
  // as on every other surface. Ignoring modifiers keeps an Alt+Tab or Cmd+Tab
  // away from the window from drawing it.
  const [ringHeld, setRingHeld] = useState(true);
  useEffect(() => {
    retryBtn.current?.focus();
    const release = (event: KeyboardEvent): void => {
      if (MODIFIER_KEYS.has(event.key)) return;
      document.removeEventListener("keydown", release, true);
      setRingHeld(false);
    };
    document.addEventListener("keydown", release, true);
    return () => document.removeEventListener("keydown", release, true);
  }, []);

  // Step 1: probe only. The click that asks a question must not also answer it
  // — being told a version exists and agreeing to take it are the two moments
  // #150 exists to keep apart, and the `timedOut` screen is a boot that may
  // yet succeed, so an unasked-for install would kill a working launch.
  const checkForUpdates = (): void => {
    setUpdateAction({ phase: "checking" });
    detectUpdate()
      .then((probe) => {
        if (cancelled.current) return;
        if (probe.status === "available") {
          held.current = probe.update;
          setUpdateAction({ phase: "available", version: probe.version });
          return;
        }
        // `unsupported` stays its own answer: this channel does not serve every
        // platform (ADR-0071 excludes Linux), and reporting that as "up to
        // date" would be a lie in the one direction that matters.
        held.current = null;
        setUpdateAction(
          probe.status === "up-to-date"
            ? { phase: "note", text: "You’re up to date." }
            : { phase: "note", text: "Updates aren’t available here." },
        );
      })
      .catch((err: unknown) => {
        console.warn("[boot] update check failed:", err);
        if (cancelled.current) return;
        setUpdateAction({ phase: "note", text: "Couldn’t check for updates." });
      });
  };

  // Step 2: install exactly what step 1 named, on a second explicit click.
  const installUpdate = (version: string): void => {
    const update = held.current;
    if (update === null) return;
    setUpdateAction({ phase: "installing", version });
    // applyUpdate relaunches on success, so only the rejection is reachable —
    // it lands back on `available` with the offer intact (UpdatesRow).
    applyUpdate(update).catch((err: unknown) => {
      console.error("[boot] update install failed:", err);
      if (cancelled.current) return;
      setUpdateAction({ phase: "available", version, note: "The update failed to install." });
    });
  };

  // The Check button locks while a probe/install is in flight; the escape
  // hatches (retry / Quit) lock only during the destructive install — a hung
  // probe must never trap the user on the screen, and a named-but-unaccepted
  // offer is deliberately not busy at all.
  const updateInstalling = updateAction.phase === "installing";
  const updateBusy = updateAction.phase === "checking" || updateInstalling;
  const updateLabel =
    updateAction.phase === "checking"
      ? "Checking…"
      : updateAction.phase === "installing"
        ? "Installing…"
        : updateAction.phase === "available"
          ? `Update to ${updateAction.version}`
          : "Check for updates";
  // One control, two jobs, decided by the state rather than by a second button
  // appearing beside the three.
  const onUpdateClick =
    updateAction.phase === "available"
      ? () => installUpdate(updateAction.version)
      : checkForUpdates;

  return (
    <div
      className="boot-stop"
      role="alertdialog"
      aria-label={copy.label}
      data-focus-ring={ringHeld ? "held" : undefined}
    >
      <div className="boot-lockup">
        <span className="logo dollar" aria-hidden />
        <span className="wordmark">MaxPrice</span>
      </div>
      <h2>
        <span className={`dot ${copy.tone}`} aria-hidden />
        {copy.title}
      </h2>
      <p>{copy.body}</p>
      {/* The payoff of having steps at all (ADR-0067): name WHERE it stopped,
          with the count it stopped at. "Stopped while reading session files —
          825 / 1,253 files." is a report a user can act on and forward; the
          logged reason below is not. */}
      {stoppedWhere !== null ? <p className="boot-where">{stoppedWhere}</p> : null}
      <pre className="boot-reason">{reason}</pre>
      {updateAction.phase === "note" ? <p>{updateAction.text}</p> : null}
      {updateAction.phase === "available" ? (
        <p>
          {updateAction.note ??
            `MaxPrice ${updateAction.version} is available. Installing it restarts the app.`}
        </p>
      ) : null}
      <div className="boot-acts">
        <button
          ref={retryBtn}
          type="button"
          className="chip active"
          disabled={updateInstalling}
          onClick={retryBoot}
        >
          {copy.retryLabel}
        </button>
        <button type="button" className="chip" disabled={updateBusy} onClick={onUpdateClick}>
          {updateLabel}
        </button>
        <button type="button" className="chip" disabled={updateInstalling} onClick={quitApp}>
          Quit MaxPrice
        </button>
      </div>
      <p className="boot-note">{copy.retryNote}</p>
    </div>
  );
}
