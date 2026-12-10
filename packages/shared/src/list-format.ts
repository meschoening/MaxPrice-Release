import type { DateRangePreset } from "./dates";
import { modelReportName, normalizeModelName, type ModelBreakdown } from "./models";
import type { Provider } from "./provider";

// The Desktop's list formatters, shared with the Headless client (ADR-0118 §7)
// so a table in the terminal reads exactly as the same table in the app.
// `formatCost` is the one money format: `$8.72`, two decimals, no thousands
// separator.

export function formatCost(n: number): string {
  return `$${n.toFixed(2)}`;
}

// Human label for each date-range preset — "Sessions · all time", the
// aggregate strip's "296 sessions · all time", etc. Moved out of Topbar.tsx
// (ADR-0016) so the strip and the topbar share one copy.
export const RANGE_LABEL: Record<DateRangePreset, string> = {
  today: "today",
  // Not "last 7 days": the week follows the Week setting (ADR-0083), so an
  // anchored week is not seven days back from today. "this week" is true in
  // every mode.
  week: "this week",
  "30d": "last 30 days",
  "90d": "last 90 days",
  all: "all time",
};

// The model family carrying the most cost in a row's breakdowns, or null when
// the row has no spend. `providerOf` reads each model's Provider (ADR-0157
// §3): a Codex model in no family is grouped by its recorded name. Omitted,
// every model is Claude's.
export function topModelFamily(
  breakdowns: ModelBreakdown[],
  providerOf?: (modelName: string) => Provider,
): string | null {
  // A Map, since a Codex model groups by its recorded name, which may be any
  // word, `constructor` included.
  const totals = new Map<string, number>();
  for (const bd of breakdowns) {
    const fam =
      providerOf === undefined
        ? normalizeModelName(bd.modelName)
        : modelReportName(bd.modelName, providerOf(bd.modelName));
    totals.set(fam, (totals.get(fam) ?? 0) + bd.cost);
  }
  let best: string | null = null;
  let bestCost = 0;
  for (const [fam, cost] of totals) {
    if (cost > bestCost) {
      best = fam;
      bestCost = cost;
    }
  }
  return best;
}
