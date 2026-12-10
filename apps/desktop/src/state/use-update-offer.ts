import { useEffect } from "react";
import { create } from "zustand";
import type { Update } from "@tauri-apps/plugin-updater";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { applyUpdate, detectUpdate, updatesSupported } from "@/lib/updater";
import { logClientEvent } from "@/lib/client-log";
import { errorReason } from "@/lib/toast";
import {
  NO_OFFER,
  nextUpdateOffer,
  UPDATE_AVAILABLE_EVENT,
  UPDATE_OPEN_LEAF_EVENT,
  type UpdateOffer,
  type UpdateOfferEvent,
} from "@/lib/update-offer";

// The update offer behind the top bar's Update button (ADR-0166 §8). The
// CHECK SCHEDULE lives Rust-side (ADR-0076: the ambient module checks at boot
// and every ~6h), so the offer is TRIGGERED rather than self-scheduled: by the
// shell's `update:available` broadcast, by the verdict already held in Rust
// state at mount (`get_pending_update` — the check may land before this
// webview parses), and by the tray popout's update row, which opens the leaf.
// On each trigger it runs its own `detectUpdate()`: the plugin's `check()` is
// what yields the `Update` handle `applyUpdate` needs.

type UpdateOfferState = {
  offer: UpdateOffer;
  dispatch: (event: UpdateOfferEvent) => void;
};

export const useUpdateOffer = create<UpdateOfferState>((set) => ({
  offer: NO_OFFER,
  dispatch: (event) => set((s) => ({ offer: nextUpdateOffer(s.offer, event) })),
}));

// The probed handle the install takes. Outside the store: it is never
// rendered, and the plugin handle is not a value to diff on.
let held: Update | null = null;

// One probe at a time: a request made while one is out joins it, and a
// request to open the leaf is answered once, by that probe's find, so a Later
// clicked after it is never undone by a second find.
let probing = false;
let openRequested = false;

function probe(open: boolean): void {
  if (useUpdateOffer.getState().offer.kind === "installing") return;
  openRequested ||= open;
  if (probing) return;
  probing = true;
  detectUpdate()
    .then((result) => {
      if (result.status !== "available") return;
      // The reducer ignores a find that lands mid-install; so must the handle.
      if (useUpdateOffer.getState().offer.kind === "installing") return;
      held = result.update;
      useUpdateOffer
        .getState()
        .dispatch({ type: "found", version: result.version, open: openRequested });
    })
    .catch((err: unknown) => {
      // A failed probe must never block the app — log and move on.
      console.warn("[updater] update probe failed:", err);
    })
    .finally(() => {
      probing = false;
      openRequested = false;
    });
}

/** Install the waiting update and relaunch; only a failure returns. */
export function installUpdate(): void {
  const update = held;
  const { offer, dispatch } = useUpdateOffer.getState();
  if (update === null || offer.kind !== "waiting") return;
  dispatch({ type: "install" });
  // applyUpdate relaunches the app on success, so there is no resolved branch.
  applyUpdate(update).catch((err: unknown) => {
    const detail = errorReason(err);
    // The durable trace (ADR-0059): the leaf shows the reason only as a title.
    logClientEvent(`updates: install failed — ${detail}`);
    dispatch({ type: "install-failed", detail });
  });
}

/**
 * Mount once, in the main window's frame (Layout), `enabled` from the reveal:
 * the boot's own probes wait for it. The popout's row is heard from mount, so
 * an app started hidden at login, whose window has not revealed when the row
 * opens it, still opens with the leaf open: the leaf is in the frame, behind
 * the splash until the reveal. Where updates are not delivered (Linux,
 * ADR-0071; or outside Tauri) it does nothing, so the button never appears.
 */
export function useUpdateOfferTriggers(enabled: boolean): void {
  useEffect(() => {
    if (!updatesSupported()) return;
    const unlistenOpen = listen(UPDATE_OPEN_LEAF_EVENT, () => {
      // An offer already held opens at once, and the re-probe only refreshes
      // it: a Later clicked before the probe answers must stay closed. Where
      // the main window had no offer yet, the probe finds it with the leaf open.
      const { offer, dispatch } = useUpdateOffer.getState();
      const held = offer.kind !== "none";
      if (held) dispatch({ type: "open" });
      probe(!held);
    });
    return () => void unlistenOpen.then((off) => off());
  }, []);
  useEffect(() => {
    if (!enabled || !updatesSupported()) return;
    let cancelled = false;
    invoke<string | null>("get_pending_update")
      .then((pending) => {
        if (!cancelled && pending !== null) probe(false);
      })
      .catch((err: unknown) => {
        console.warn("[updater] get_pending_update failed:", err);
      });
    const unlistenAvailable = listen(UPDATE_AVAILABLE_EVENT, () => probe(false));
    return () => {
      cancelled = true;
      void unlistenAvailable.then((off) => off());
    };
  }, [enabled]);
}
