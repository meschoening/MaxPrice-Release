import { useEffect, useRef } from "react";
import { Outlet } from "react-router-dom";
import { useLiveStream } from "@/lib/live-stream";
import { useMainWindowVisibility } from "@/lib/window-visibility";
import { useManualRefreshHotkey } from "@/state/use-manual-refresh-hotkey";
import {
  useSeedAccounts,
  useSeedHomeOrganization,
  useSeedOpenaiHome,
} from "@/state/use-organizations";
import { syncCredentials } from "@/lib/credential-ops";
import { tauriCredentialIo } from "@/lib/usage-credential";
import { pushGatewaysAtLaunch } from "@/lib/gateway-config";
import { useLegacyMove } from "@/state/use-usage-keys";
import { readHubPassword, pushHubConfigToSidecar } from "@/lib/hub-config";
import { useSettings } from "@/state/use-settings";
import { insideTauri } from "@/lib/tauri";
import { useBootPhase } from "@/lib/boot-phase";
import { BootGate } from "./BootSplash";
import { OfflineStrip, TopBar } from "./top-bar";
import { PageHead } from "./page-head";
import { useUpdateOfferTriggers } from "@/state/use-update-offer";
import { ToastHost } from "./toast";
import { Finder } from "./finder";

export function Layout() {
  useLiveStream();
  // Follows the main window on/off screen so a window hidden in the tray — or
  // never shown at all on a `--hidden` autostart launch — stops refetching
  // every report for nobody (F9). Mounted beside useLiveStream because it
  // drives that module's invalidation pause and shares its lifetime.
  useMainWindowVisibility();
  useManualRefreshHotkey();
  // ADR-0098: persist the boot login as the Home organization on first launch.
  useSeedHomeOrganization();
  // #631: persist the sidecar's Account seed and Pending account folds.
  useSeedAccounts();
  // #801: persist ChatGPT's Home membership the sidecar picked.
  useSeedOpenaiHome();
  // #633: move the legacy key into its Account's entry once its Account is known.
  useLegacyMove();
  const { data: settings } = useSettings();

  // Push the stored keyset to the sidecar once on mount so the usage poller
  // can start immediately without waiting for the Settings page to open
  // (ADR-0023; every Account's key and the legacy key since #633, ADR-0138 §6).
  // The push awaits `getSidecarUrl` internally, so this resolves once the
  // sidecar is ready. A legacy `orgId`, in whichever entry holds it, is pushed
  // so the sidecar stamps the usage history, then dropped once acknowledged
  // (ADR-0104, `syncKeyset`). Failures are swallowed — a down sidecar at boot
  // is non-fatal; the poller idles until a key is pushed later from the
  // Settings page, and an unacknowledged `orgId` stays for the next push.
  useEffect(() => {
    void syncCredentials(tauriCredentialIo).catch(() => {
      /* sidecar may not be up yet at boot; poller idles until pushed */
    });
    // Every connected Gateway, likewise (ADR-0141 §7, #651).
    void pushGatewaysAtLaunch().catch(() => {
      /* sidecar may not be up yet at boot; no Gateway drains until pushed */
    });
  }, []);

  // Push the configured hub URL + stored keychain password to the sidecar ONCE
  // the settings first load (ADR-0035/0037), so the sidecar's hub connection
  // starts without waiting for the Settings page to open. This is BOOT-ONLY
  // (F35): the Usage hub row's connect/disconnect/auto-heal own every subsequent push,
  // so a later Settings change must NOT re-push here — two racing configure()
  // calls per Settings action tore the hub connection down and rebuilt it. The
  // run-once ref is set BEFORE the empty-URL bail, so a fresh boot with no hub
  // that later connects from Settings never triggers a surprise second push from
  // this effect. Only under Tauri (the keychain read needs the host); a fresh
  // boot with no hub URL must NOT push (the sidecar defaults to `off`). Failures
  // are swallowed — a down sidecar at boot is non-fatal.
  const pushedHubConfig = useRef(false);
  useEffect(() => {
    if (pushedHubConfig.current || !insideTauri() || settings === undefined) return;
    pushedHubConfig.current = true;
    if (settings.hubUrl === "") return;
    void readHubPassword()
      .then((password) => pushHubConfigToSidecar(settings.hubUrl, password, settings.hubAutoHeal))
      .catch(() => {
        /* sidecar may not be up yet at boot; hub stays off until pushed */
      });
  }, [settings]);
  // The frame (ADR-0162 §1): the top bar across the window, the page under
  // it. <main> stays the definite-height scroll container — the list pages'
  // `h-full` layouts depend on it, and the bar staying put costs nothing.
  //
  // BootGate holds the whole frame behind the full-window splash at launch —
  // the hooks above still run from first paint (the SSE stream is how `ready`
  // arrives). Two stages: `ready` MOUNTS the frame (hidden, so Live's queries
  // run during the hold — ADR-0066), and Live's first paint reveals it wearing
  // `.boot-frame`'s one-shot rise.
  return (
    <BootGate>
      <AppFrame />
    </BootGate>
  );
}

// The glass frame itself, split out so it can read the boot phase (ADR-0066).
// It is mounted — and its queries running — throughout the hold, so anything
// that paints or self-dismisses on a mount-time timer must wait for the reveal
// or it happens behind an opaque splash and is missed: the Update button's
// triggers (a leaf the popout opens), and ToastHost's dismiss timers. The
// Offline strip sits under the bar, in flow, so it pushes the page down
// (ADR-0166 §11). `data-boot` drives both the
// hidden hold and the rise (which would otherwise be spent while hidden and
// leave the frame popping in flat).
//
// `.app-frame` / `.app-content` are the two layout query containers (map #151
// T1) — see globals.css "responsive thresholds" for why the content container
// sits on this wrapper rather than on <main>, which is the scroll container.
function AppFrame(): React.ReactElement {
  const phase = useBootPhase();
  useUpdateOfferTriggers(phase === "reveal");
  return (
    <div
      data-boot={phase}
      aria-hidden={phase === "hold" || undefined}
      className="app-frame boot-frame h-screen w-screen flex flex-col text-text"
    >
      {phase === "reveal" ? (
        <>
          <ToastHost />
          {/* The ⌘K finder (#640): main window only, so the popout never
              answers its hotkey; mounted at the reveal, behind no splash. */}
          <Finder />
        </>
      ) : null}
      <TopBar />
      <OfflineStrip />
      <div className="app-content">
        <PageHead />
        {/* `relative` is load-bearing, not decoration: <main> is the app's ONLY
            scroll container, and an absolutely-positioned descendant whose
            containing block is the initial one is NOT clipped by an ancestor's
            `overflow` — it is laid out against the document and stretches it.
            Settings' four `sr-only` storage notes (Tailwind's utility is
            `position: absolute`) sat ~1127px down, so the DOCUMENT became
            scrollable by ~442px on that page alone; wheeling past <main>'s end
            chained into it and dragged the whole frame off screen. Making
            <main> a containing block clips every such escapee back into the
            scroll region it visually belongs to, for any page. */}
        <main className="thin-scroll relative flex-1 min-h-0 overflow-auto -m-2 p-2">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
