import {
  MODEL_COLORS,
  MODEL_LEGEND_ORDER,
  modelFamily,
  type ModelBreakdown,
  type ModelFamily,
} from "@maxprice/shared";

// Live's one list (ADR-0165 §5), as pure data; `live-lists.tsx` draws it. A
// row is the name over its id or path, a bar as long as the row's share of the
// largest and coloured by its models, the cost, and when it was last active.

// Five rows show; in the three-column Arrangement nine (ADR-0165 §5).
export const LIST_ROWS = 5;
export const LIST_ROWS_WIDE = 9;

export type ModelShare = { family: ModelFamily; usd: number; color: string };

// A row's cost by Model family, in legend order, zero families dropped: the
// bar's segments. An unknown model's cost draws in the unknown grey last.
export function familyShares(breakdowns: readonly ModelBreakdown[]): ModelShare[] {
  const totals = new Map<ModelFamily, number>();
  for (const b of breakdowns) {
    const family = modelFamily(b.modelName);
    totals.set(family, (totals.get(family) ?? 0) + b.cost);
  }
  return [...MODEL_LEGEND_ORDER, "Unknown" as const]
    .filter((f) => (totals.get(f) ?? 0) > 0)
    .map((family) => ({ family, usd: totals.get(family) ?? 0, color: MODEL_COLORS[family] }));
}

export type ModelRow = { family: ModelFamily; label: string; usd: number; share: number };

// The Models tab: the period's cost by Model family, most first, from every
// project row of the period (each row's breakdowns are its in-window cost,
// ADR-0068), with each family's share of the period's total.
export function modelRows(rows: ReadonlyArray<{ modelBreakdowns: ModelBreakdown[] }>): ModelRow[] {
  const totals = new Map<ModelFamily, number>();
  for (const row of rows) {
    for (const s of familyShares(row.modelBreakdowns)) {
      totals.set(s.family, (totals.get(s.family) ?? 0) + s.usd);
    }
  }
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  return [...totals.entries()]
    .filter(([, usd]) => usd > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([family, usd]) => ({
      family,
      label: family === "Unknown" ? "Other models" : family,
      usd,
      share: sum > 0 ? usd / sum : 0,
    }));
}
