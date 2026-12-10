import {
  resolveDateRange,
  type DateRangePreset,
  type Span,
  type WeekWindow,
} from "@maxprice/shared";

// Each page owns its time (ADR-0159). The period a page's figures answer,
// resolved for the wire, with the words that name it:
//
//   · Live's lists follow the chart's Span by whole days (§2): `15m`, `1h` and
//     `today` list today, `week` the Week, `30d` the last 30 days.
//   · Projects follows its own Date range (§3).
//   · A page with no period, Settings and Session detail, reads the Week
//     (§5), which is what the figures inside Filters show there.
//
// The figures inside Filters follow the page behind them (§5), so the panel
// and the page share this one rule.

export type PagePeriodKind = "live" | "projects" | "none";

export interface PagePeriod {
  since?: string;
  until?: string;
  // The period's name, for a title: "Today", "This week", "Last 30 days".
  label: string;
  // The period after a noun: "No sessions today", "Cost in the last 30 days".
  phrase: string;
}

export function pagePeriodKind(pathname: string): PagePeriodKind {
  if (pathname === "/live") return "live";
  if (pathname === "/projects") return "projects";
  return "none";
}

// The whole-day window Live's lists show for a Span (ADR-0159 §2).
export function spanListPreset(span: Span): "today" | "week" | "30d" {
  if (span === "week") return "week";
  if (span === "30d") return "30d";
  return "today";
}

const PRESET_WORDS: Record<DateRangePreset, { label: string; phrase: string }> = {
  today: { label: "Today", phrase: "today" },
  week: { label: "This week", phrase: "this week" },
  "30d": { label: "Last 30 days", phrase: "in the last 30 days" },
  "90d": { label: "Last 90 days", phrase: "in the last 90 days" },
  all: { label: "All time", phrase: "yet" },
};

export function livePeriod(span: Span, tz: string | undefined, week: WeekWindow): PagePeriod {
  return rangePeriod(spanListPreset(span), tz, week);
}

export function rangePeriod(
  preset: DateRangePreset,
  tz: string | undefined,
  week: WeekWindow,
): PagePeriod {
  return { ...resolveDateRange(preset, tz, week), ...PRESET_WORDS[preset] };
}

export function pagePeriod(
  kind: PagePeriodKind,
  span: Span,
  dateRange: DateRangePreset,
  tz: string | undefined,
  week: WeekWindow,
): PagePeriod {
  if (kind === "live") return livePeriod(span, tz, week);
  if (kind === "projects") return rangePeriod(dateRange, tz, week);
  return rangePeriod("week", tz, week);
}

// Filters' line on what its costs cover (ADR-0159 §5).
export function periodNote(kind: PagePeriodKind, period: PagePeriod): string {
  if (kind === "live") return `Costs ${period.phrase}, the period Live's lists show.`;
  if (kind === "projects") return `Costs ${period.phrase}, Projects' Date range.`;
  return `Costs ${period.phrase}.`;
}
