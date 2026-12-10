import type { HubConnection } from "@maxprice/shared";

// Dot and text emphasis for the hub connection state (ADR-0035), the
// usage-status.ts pattern. The label moved to `@maxprice/shared`'s
// `hubConnectionLabel` (#463), which the Headless client's `maxprice status`
// shares; these two maps are Tailwind classes, so they stay with the renderer.
// `off` returns null — there is no canonical color for the unconfigured state;
// the Settings section shows its own "Not configured" treatment, the consumer
// decides how to present `null`.
export function hubConnectionDot(conn: HubConnection): string | null {
  switch (conn) {
    case "connected":
      return "bg-good";
    case "connecting":
      return "bg-soft";
    case "fallback":
      return "bg-warn";
    case "keyless":
      return "bg-warn";
    case "mismatch":
      return "bg-bad";
    case "unauthorized":
      return "bg-bad";
    case "off":
      return null;
  }
}

// Text-emphasis class for the Settings status line's label — one class per
// state, centralizing what was a bare-else ternary in HubSection. The non-null
// return type makes a missing arm a compile error, keeping this exhaustive
// alongside the dot map above and the shared label. A failed state's word is in
// the text colour: red is a mark, never small text (ADR-0161 §6), so the red
// dot beside it carries the state.
export function hubConnectionTextClass(conn: HubConnection): string {
  switch (conn) {
    case "connected":
      return "text-text";
    case "connecting":
      return "text-soft";
    case "fallback":
      return "text-warn";
    case "keyless":
      return "text-warn";
    case "mismatch":
      return "text-text";
    case "unauthorized":
      return "text-text";
    case "off":
      return "text-soft";
  }
}
