import { abbreviate, apportionCents, displayedCents, formatCost } from "@maxprice/shared";
import type { ComposedSeries } from "./composed-series";
import type { GroupByAxis } from "./group-by";
import type { ChartStyle, Metric } from "@/state/filters";

// Live's chart reads out in its legend (ADR-0165 §4): each entry shows its
// series' figure for the Span, or for the moment or bar under the pointer, and
// the comparison key the previous period's. Pure, over the compose step's
// per-bucket values in the active Metric: a Cumulative chart reads the running
// total up to the moment, Bars the bar's own bucket.

// One series' figure: the whole Span with no pointer, else the bucket at
// `at` (Bars) or the running total through it (Cumulative).
export function figureAt(values: readonly number[], at: number | null, style: ChartStyle): number {
  if (at === null) return sum(values, values.length - 1);
  if (style === "cumulative") return sum(values, at);
  return values[at] ?? 0;
}

// A legend entry's figure: every series that carries its value on its axis.
export function entryFigure(
  series: readonly ComposedSeries[],
  axis: GroupByAxis,
  value: string,
  at: number | null,
  style: ChartStyle,
): number {
  let total = 0;
  for (const s of series) {
    if (s.parts[axis] === value) total += figureAt(s.values, at, style);
  }
  return total;
}

// The provider key's figures as the legend prints them (#801), from the drawn
// series, as every other entry reads. Under Cost each prints its share of the
// cents its own exact figures display, apportioned by largest remainder, so
// two that each round up never read a cent over their sum (ADR-0020); while
// that sum is the drawn total's to within half a cent, the total's displayed
// cents are apportioned instead, so the two sum to the chart's figure to the
// cent, as the Today tile's Providers half does. Spend no series draws (a
// muted entry, or an Unknown family under by model, ADR-0021) is in no
// Provider's figure. Under Tokens each prints its own count.
export function providerEntryTexts(
  series: readonly ComposedSeries[],
  values: readonly string[],
  totals: readonly number[],
  at: number | null,
  style: ChartStyle,
  metric: Metric,
): Record<string, string> {
  const exact = values.map((v) => entryFigure(series, "provider", v, at, style));
  const drawn = exact.reduce((acc, v) => acc + v, 0);
  const total = figureAt(totals, at, style);
  const reference = Math.abs(total - drawn) < 0.005 ? total : drawn;
  const cents = metric === "cost" ? apportionCents(displayedCents(reference), exact) : null;
  return Object.fromEntries(
    values.map((v, i) => [
      v,
      cents === null ? figureText(exact[i] ?? 0, metric) : formatCost((cents[i] ?? 0) / 100),
    ]),
  );
}

// The Span's total, the chart header's figure: every bucket's total, muted
// series included, since the header names the Span and not what is drawn.
export function spanTotal(totals: readonly number[]): number {
  return sum(totals, totals.length - 1);
}

export function figureText(n: number, metric: Metric): string {
  return metric === "cost" ? formatCost(n) : abbreviate(n);
}

function sum(values: readonly number[], through: number): number {
  let total = 0;
  for (let i = 0; i <= through && i < values.length; i++) total += values[i] ?? 0;
  return total;
}
