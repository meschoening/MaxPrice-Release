// The top bar's Update button and its leaf (ADR-0166 §8): what the offer
// knows, how each gesture moves it, and the words it shows. Pure, so the
// state machine is pinnable without a Tauri host; `state/use-update-offer.ts`
// wires it to the updater and the shell's events.
//
// No dialog opens when an update is found: the button appears in the bar and
// waits. The leaf under it holds the one decision, Later or Install and
// relaunch. Later closes the leaf and leaves the button, so the offer outlives
// every dismissal until the app relaunches into the new version.

// The shell's broadcast of a pending update (ambient.rs's
// UPDATE_AVAILABLE_EVENT; keep in lockstep), and the tray popout's update row
// asking the main window to open the leaf (emitted by Popout.tsx's UpdateRow).
export const UPDATE_AVAILABLE_EVENT = "update:available";
export const UPDATE_OPEN_LEAF_EVENT = "update:open-leaf";

export type UpdateOffer =
  | { kind: "none" }
  // `failure`: the last install's error, shown in the leaf until it closes.
  | { kind: "waiting"; version: string; open: boolean; failure: string | null }
  // The leaf stays open while it installs, its buttons locked.
  | { kind: "installing"; version: string };

export type UpdateOfferEvent =
  // A probe found `version`. `open`: the gesture that asked for the probe
  // wants the leaf open (the tray popout's update row).
  | { type: "found"; version: string; open: boolean }
  // The leaf opens (the button, or the popout's row) or closes (Later, Esc,
  // a click outside).
  | { type: "open" }
  | { type: "close" }
  | { type: "install" }
  | { type: "install-failed"; detail: string };

export const NO_OFFER: UpdateOffer = { kind: "none" };

export function nextUpdateOffer(offer: UpdateOffer, event: UpdateOfferEvent): UpdateOffer {
  // An install in flight is past every gesture: the app is about to relaunch,
  // and a re-probe answering mid-download must not hand the leaf back its
  // buttons. Only the install's own failure returns it.
  if (offer.kind === "installing") {
    return event.type === "install-failed"
      ? { kind: "waiting", version: offer.version, open: true, failure: event.detail }
      : offer;
  }
  switch (event.type) {
    case "found":
      // A re-probe refreshes the version and keeps the leaf as it was, unless
      // the gesture behind it asked to open it.
      return {
        kind: "waiting",
        version: event.version,
        open: event.open || (offer.kind === "waiting" && offer.open),
        failure: offer.kind === "waiting" && event.version === offer.version ? offer.failure : null,
      };
    case "open":
      return offer.kind === "waiting" ? { ...offer, open: true } : offer;
    case "close":
      // The failure line belongs to the attempt; closing the leaf dismisses it.
      return offer.kind === "waiting" ? { ...offer, open: false, failure: null } : offer;
    case "install":
      return offer.kind === "waiting" ? { kind: "installing", version: offer.version } : offer;
    case "install-failed":
      return offer;
  }
}

export type UpdateOfferView = {
  /** The bar button's label, and its accessible name where it is an icon. */
  button: string;
  open: boolean;
  body: string;
  /** The progress line under the sentence, both buttons locked. */
  installing: boolean;
  /** The failed install's line, its reason riding as the line's title. */
  failure: { message: string; title: string } | null;
};

export const UPDATE_TITLE = "Update available";
const INSTALL_FAILED = "Couldn’t install the update. Try again.";

/** The button and its leaf, or null when no update is waiting. Pure. */
export function updateOfferView(offer: UpdateOffer): UpdateOfferView | null {
  switch (offer.kind) {
    case "none":
      return null;
    case "waiting":
      return {
        button: "Update",
        open: offer.open,
        body: `MaxPrice ${offer.version} is ready to install. Installing relaunches the app.`,
        installing: false,
        failure: offer.failure === null ? null : { message: INSTALL_FAILED, title: offer.failure },
      };
    case "installing":
      // The window is about to vanish under the user, so the leaf says so.
      return {
        button: "Updating…",
        open: true,
        body: "Downloading and installing the update. MaxPrice relaunches when it is ready.",
        installing: true,
        failure: null,
      };
  }
}
