import type { SettingsPageSection } from "./settings-sections";

// The Settings index's rules (ADR-0164 §1), apart from the DOM so they test
// as data. `components/settings/settings-index.tsx` measures the page and
// calls them.

// How far under the scroller's top a section's heading must have passed for
// it to be the one in view: about a heading's height, so the section whose
// heading has just scrolled away still counts.
export const IN_VIEW_SLACK = 72;

// After a jump the index keeps the jumped-to section until the reader
// scrolls; a scroll this long after the last one the page made itself is the
// reader's, whichever input made it (a scrollbar drag sends no key or wheel).
export const PROGRAMMATIC_SCROLL_MS = 1500;

export interface PageGeometry {
  // The scroller's top edge, in viewport pixels.
  scrollerTop: number;
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  // Each section's top edge, in viewport pixels, in page order.
  sections: readonly { name: SettingsPageSection; top: number }[];
}

// The section in view: the last whose top has passed the scroller's top (by
// the slack), the first before any has, and the last once the page is
// scrolled to its end, where a short last section can never reach the top.
export function sectionInView(g: PageGeometry): SettingsPageSection | undefined {
  const atEnd = g.scrollTop > 0 && g.scrollTop + g.clientHeight >= g.scrollHeight - 2;
  if (atEnd) return g.sections.at(-1)?.name;
  const line = g.scrollerTop + IN_VIEW_SLACK;
  return (g.sections.filter((s) => s.top <= line).at(-1) ?? g.sections[0])?.name;
}
