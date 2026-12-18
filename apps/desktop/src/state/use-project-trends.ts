import { useMemo } from "react";
import {
  pickScope,
  tzClockParts,
  type DateRangePreset,
  type IntradayHookInput,
  type ReportQueryInput,
} from "@maxprice/shared";
import {
  daysBetween,
  stepCount,
  trendStep,
  trendsFromDaily,
  trendsFromIntraday,
  type TrendStep,
} from "@/lib/project-trend";
import { useDailyByProject } from "./use-daily-by-project";
import { useIntraday } from "./use-intraday";

const HOUR_MS = 3_600_000;

export type ProjectTrends = {
  step: TrendStep;
  // Each directory's trend, by its raw slug.
  bySlug: ReadonlyMap<string, number[]>;
  // The points every trend has.
  length: number;
};

// The Projects rows' trends (ADR-0167 §3) for the page's report input, which
// already carries the Date range's bounds, the Scope and the filters, so the
// trend answers exactly what the row's cost does.
//
//   · Today: `/api/intraday`'s `today` span by the hour, with its per-project
//     map. It runs local midnight to now, the same day the Date range sends.
//   · Otherwise `/api/daily-by-project` over the same bounds, rolled up by
//     day, week or month. All time sends no bounds (the report's cached
//     path), and its days run from `extentSince`, the earliest first activity
//     of the projects in view, to today.
//
// `today` is the Settings timezone's date (YYYYMMDD). Undefined while the
// report is loading or when it failed.
export function useProjectTrends(
  range: DateRangePreset,
  input: ReportQueryInput,
  today: string,
  extentSince: string | undefined,
): ProjectTrends | undefined {
  const hourly = range === "today";
  const intraday = useIntraday(todayTrendsInput(input), { enabled: hourly });
  // No placeholder data: a trend from the last range's query would sit beside
  // the new range's cost, so a row draws none until its own arrives.
  const daily = useDailyByProject(input, { enabled: !hourly });

  const step = trendStep(range);
  const first = firstDay(input.since, extentSince, input.tz);
  const days = useMemo(
    () => (first === undefined ? [] : daysBetween(first, today)),
    [first, today],
  );

  return useMemo(() => {
    if (hourly) {
      if (intraday.data === undefined) return undefined;
      return {
        step,
        bySlug: trendsFromIntraday(intraday.data),
        length: intraday.data.buckets.length,
      };
    }
    if (daily.data === undefined) return undefined;
    return {
      step,
      bySlug: trendsFromDaily(daily.data, days, step),
      length: stepCount(days, step),
    };
  }, [hourly, intraday.data, daily.data, days, step]);
}

// Today's trend request: the page's report input as an hourly `today` span,
// its Scope whole (the Provider switch's choice included, #888) and its
// filters. The Date range's bounds are the span's own (local midnight to now).
export function todayTrendsInput(input: ReportQueryInput): IntradayHookInput {
  return {
    mode: input.mode ?? "auto",
    tz: input.tz,
    ...pickScope(input),
    projects: input.projects,
    models: input.models,
    machines: input.machines,
    span: "today",
    bucketMs: HOUR_MS,
    includePrevious: false,
    includeByProject: true,
  };
}

// The first day the trend covers: a dated bound as it is, an anchored Week's
// instant as its local date, and All time's extent.
function firstDay(
  since: string | undefined,
  extentSince: string | undefined,
  tz: string | undefined,
): string | undefined {
  if (since === undefined) return extentSince;
  if (/^\d{8}$/.test(since)) return since;
  const p = tzClockParts(since, tz);
  return `${p.year}${String(p.month).padStart(2, "0")}${String(p.day).padStart(2, "0")}`;
}
