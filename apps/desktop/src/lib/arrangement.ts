/* The three arrangements, as a value TypeScript can read (map #151 / T13 #164,
   ADR-0073), and the component floors pages arrange themselves on.

   The arrangement is a CSS fact: `globals.css`'s "responsive thresholds" block
   is the source of truth, and every page rule is an `@container` query against
   it. The numbers below are a SECOND copy of the CSS literals, which
   `arrangement.test.ts` reads `globals.css` to pin, so no literal there drifts
   from what it names. `use-arrangement.ts` reads Live's three-column floor,
   the one place TypeScript must agree with a query: Live's three columns also
   show more rows and a second list. */

export type Arrangement = "narrow" | "medium" | "wide";

/** Below this `content` width the row surfaces stack. */
export const NARROW_MAX_CONTENT = 800;
/** At or above this `content` width the void inside each row fills with ink. */
export const WIDE_MIN_CONTENT = 1520;

/* The CSS side of the narrow boundary. `max-width` is inclusive, so the query
   has to stop just short of 800 rather than at it — and it has to stop close
   enough that no reachable width falls between the two forms, because CSS and
   this module must agree at every width a window can actually produce. A
   fractional-DPI Windows desktop gives `content` widths in multiples of 1/dpr
   (0.25px at the extreme), and no such multiple lies strictly between 799.98 and
   800, so the two are the same boundary in practice. Pinned by the test. */
export const NARROW_MAX_QUERY = 799.98;

/** Live's own Arrangements (ADR-0165 §1), component floors rather than
    boundaries: one column under 860px of content, Today beside Limits from
    860px, and three columns, the lists standing beside the rest, from 1400px.
    They ride this module so the test can tell them apart from a boundary that
    has drifted, and because the three-column form also shows more rows and a
    second list, which only TypeScript can decide. */
export const LIVE_TWO_UP_MIN_CONTENT = 860;
export const LIVE_THREE_UP_MIN_CONTENT = 1400;
/** Projects and Session detail take the same two floors (ADR-0167 §1, §8),
    and write "under 860px" as a max query, which stops just short of 860 as
    `NARROW_MAX_QUERY` stops short of 800: Projects' list stands alone, and
    Session detail's facts sit under its figure. */
export const ONE_COLUMN_MAX_QUERY = 859.98;
/** Under 720px of its own width (the `lim` container) a Limits row leaves its
    Organization's name to the opened row and drops `resets in` (#930). */
export const LIVE_LIMITS_SHORT_MAX_CONTAINER = 719.98;
/** At or under this width a row of Live's list (the `went` container) drops
    its bar. */
export const LIVE_ROW_COMPACT_MAX_CONTAINER = 479;

/** Session detail's own Arrangements (ADR-0167 §8), floors like Live's: the
    Requests stand beside the leading Container from LIVE_THREE_UP_MIN_CONTENT
    (1400px), and under 860px of content (ONE_COLUMN_MAX_QUERY) the facts sit
    under the figure, in four columns, then two at or under
    SESSION_FACTS_TWO_UP_MAX_CONTENT. */
export const SESSION_FACTS_TWO_UP_MAX_CONTENT = 559.98;
/** The Requests' own container (`reqs`, ADR-0167 §10): at or under the
    first width the pause column goes (a 720 window, and beside the lead at
    1920), at or under the second, narrower than any window shows them, the
    model and the running total go too. */
export const REQUESTS_NO_PAUSE_MAX_CONTAINER = 700;
export const REQUESTS_NARROWEST_MAX_CONTAINER = 440;

/** The top bar's three widths, on the `frame` container (the window), as it
    sheds words (ADR-0162 §1): from this width up each set filter also shows
    as a chip, */
export const TOP_BAR_CHIPS_MIN_FRAME = 1500;
/** at or below this the status words go and the Find field narrows (the
    Filters panel also drops to two columns, ADR-0162 §4), */
export const TOP_BAR_COMPACT_MAX_FRAME = 1099;
/** and at or below this the bar keeps marks and icons alone, and Settings'
    index becomes a strip above its page (ADR-0164 §1). */
export const TOP_BAR_ICONS_MAX_FRAME = 899;

export function arrangementFor(contentWidth: number): Arrangement {
  if (contentWidth >= WIDE_MIN_CONTENT) return "wide";
  if (contentWidth < NARROW_MAX_CONTENT) return "narrow";
  return "medium";
}
