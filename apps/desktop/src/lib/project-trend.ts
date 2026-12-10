import type {
  BucketRow,
  DailyByProjectResponse,
  DailyRow,
  DateRangePreset,
  IntradayResponse,
} from "@maxprice/shared";

// A project row's trend (ADR-0167 §3): its cost over the Date range, like every
// other figure in the row (ADR-0068), by hour on Today, by day on This week
// and 30 days, by week on 90 days and by month on All time. Composed from the
// per-project series the intraday and daily reports already carry, so there
// is no new report and no new wire shape (ADR-0167's consequence).
//
// Pure, so the bucketing is testable without the page's queries.

export type TrendStep = "hour" | "day" | "week" | "month";

export function trendStep(range: DateRangePreset): TrendStep {
  if (range === "today") return "hour";
  if (range === "90d") return "week";
  if (range === "all") return "month";
  return "day";
}

// The trend column's title names its step: "Trend, by day".
export function trendTitle(step: TrendStep): string {
  return `Trend, by ${step}`;
}

// Every calendar date from `first` to `last`, inclusive, as YYYY-MM-DD. Both
// bounds take either form, dashed or dashless. Civil arithmetic in UTC, so no
// zone's daylight saving moves a day.
export function daysBetween(first: string, last: string): string[] {
  const from = civil(first);
  const to = civil(last);
  if (from === null || to === null || from > to) return [];
  const out: string[] = [];
  for (let at = from; at <= to; at += 86_400_000) {
    const d = new Date(at);
    out.push(
      `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`,
    );
  }
  return out;
}

function civil(ymd: string): number | null {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(ymd);
  if (m === null) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

// The day buckets' costs, rolled up to the step. A week is seven days counted
// back from the last day, so the newest point is always a whole week ending
// today and only the oldest may be short. A month is the calendar month.
export function rollUp(
  days: readonly string[],
  costs: readonly number[],
  step: TrendStep,
): number[] {
  if (step === "day" || step === "hour") return [...costs];
  const out: number[] = [];
  if (step === "week") {
    const n = days.length;
    const first = n % 7;
    if (first > 0) out.push(sum(costs.slice(0, first)));
    for (let i = first; i < n; i += 7) out.push(sum(costs.slice(i, i + 7)));
    return out;
  }
  let month = "";
  days.forEach((day, i) => {
    const m = day.slice(0, 7);
    if (m !== month) {
      month = m;
      out.push(0);
    }
    out[out.length - 1] = (out[out.length - 1] ?? 0) + (costs[i] ?? 0);
  });
  return out;
}

// How many points `rollUp` gives `days` at the step.
export function stepCount(days: readonly string[], step: TrendStep): number {
  if (step === "day" || step === "hour") return days.length;
  if (step === "week") return Math.ceil(days.length / 7);
  return new Set(days.map((d) => d.slice(0, 7))).size;
}

function sum(xs: readonly number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}

// One slug's daily rows over `days`: a day with no row costs nothing, since
// the engine omits a day with no spend.
export function dailyCosts(rows: readonly DailyRow[], days: readonly string[]): number[] {
  const byDay = new Map(rows.map((r) => [r.date, r.totalCost]));
  return days.map((d) => byDay.get(d) ?? 0);
}

// Every slug's trend from `/api/daily-by-project`.
export function trendsFromDaily(
  body: DailyByProjectResponse,
  days: readonly string[],
  step: TrendStep,
): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const [slug, entry] of Object.entries(body.projects)) {
    out.set(slug, rollUp(days, dailyCosts(entry.rows, days), step));
  }
  return out;
}

// Every slug's trend from `/api/intraday`'s per-project hours (Today).
export function trendsFromIntraday(body: IntradayResponse): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const [slug, entry] of Object.entries(body.byProject)) {
    out.set(
      slug,
      entry.buckets.map((b: BucketRow) => b.totalCost),
    );
  }
  return out;
}

// A folded row's trend: its directories' trends added point by point. A
// directory with no series (no spend in the range) adds nothing. `length` is
// the step count, so a row whose directories all lack a series still draws a
// flat line of the right length.
export function foldTrend(
  bySlug: ReadonlyMap<string, readonly number[]>,
  slugs: readonly string[],
  length: number,
): number[] {
  const out = Array.from({ length }, () => 0);
  for (const slug of new Set(slugs)) {
    const series = bySlug.get(slug);
    if (series === undefined) continue;
    series.forEach((v, i) => {
      if (i < length) out[i] = (out[i] ?? 0) + v;
    });
  }
  return out;
}
