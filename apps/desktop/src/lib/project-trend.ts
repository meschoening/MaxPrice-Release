import {
  formatWallClock,
  tzClockParts,
  type BucketRow,
  type DailyByProjectResponse,
  type DailyRow,
  type DateRangePreset,
  type IntradayResponse,
  type TimeFormat,
} from "@maxprice/shared";
import { monthDayText, monthYearText } from "./date-range-words";

// A project row's trend (ADR-0167 §3): its cost over the Date range, like every
// other figure in the row (ADR-0068), by hour on Today, by day on This week
// and 30 days, and by week on 90 days and All time. Composed from the
// per-project series the intraday and daily reports already carry, so there
// is no new report and no new wire shape (ADR-0167's consequence).
//
// Pure, so the bucketing is testable without the page's queries.

export type TrendStep = "hour" | "day" | "week";

export function trendStep(range: DateRangePreset): TrendStep {
  if (range === "today") return "hour";
  if (range === "90d" || range === "all") return "week";
  return "day";
}

// The first day the trend covers, as YYYYMMDD: a dated bound as it is, the
// local date of a set-start Week's instant, and on All time (no bound) the
// earliest first activity among the projects in view, if there is any.
export function trendFirstDay(
  since: string | undefined,
  extentSince: string | undefined,
  tz: string | undefined,
): string | undefined {
  if (since === undefined) return extentSince;
  if (/^\d{8}$/.test(since)) return since;
  const p = tzClockParts(since, tz);
  return `${p.year}${String(p.month).padStart(2, "0")}${String(p.day).padStart(2, "0")}`;
}

const STEP_WORDS: Record<TrendStep, string> = { hour: "an hour", day: "a day", week: "7 days" };

// The trend column's title: the line's two ends, like a small axis, and a
// tooltip that names the step. `firstDay` is `trendFirstDay`'s, undefined when
// All time has nothing in view, which leaves both ends empty; `today` is
// YYYYMMDD. A line that covers only today has no start of its own.
export function trendHeading(opts: {
  range: DateRangePreset;
  firstDay: string | undefined;
  today: string;
  timeFormat: TimeFormat;
}): { start: string; end: string; tooltip: string } {
  const { range, firstDay, today, timeFormat } = opts;
  const tooltip = `Trend: each point is ${STEP_WORDS[trendStep(range)]}`;
  if (range === "today") {
    // Any UTC midnight, read in UTC: the words for 00:00 in the user's format.
    return { start: formatWallClock(0, { tz: "UTC", timeFormat }), end: "Now", tooltip };
  }
  if (firstDay === undefined) return { start: "", end: "", tooltip };
  if (firstDay === today) return { start: "", end: "Today", tooltip };
  // Only All time reaches back far enough for the year to matter, and a full
  // date with its year is wider than the column.
  const earlierYear = range === "all" && firstDay.slice(0, 4) < today.slice(0, 4);
  const start = (earlierYear ? monthYearText(firstDay) : monthDayText(firstDay)) ?? "";
  return { start, end: "Today", tooltip };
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
// today and only the oldest may be short.
export function rollUp(
  days: readonly string[],
  costs: readonly number[],
  step: TrendStep,
): number[] {
  if (step === "day" || step === "hour") return [...costs];
  const out: number[] = [];
  const n = days.length;
  const first = n % 7;
  if (first > 0) out.push(sum(costs.slice(0, first)));
  for (let i = first; i < n; i += 7) out.push(sum(costs.slice(i, i + 7)));
  return out;
}

// How many points `rollUp` gives `days` at the step.
export function stepCount(days: readonly string[], step: TrendStep): number {
  if (step === "day" || step === "hour") return days.length;
  return Math.ceil(days.length / 7);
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
