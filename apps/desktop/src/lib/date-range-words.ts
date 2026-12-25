import {
  formatWallClock,
  formatWallDayMonth,
  type DateRangePreset,
  type TimeDisplay,
  type WeekWindow,
} from "@maxprice/shared";

// Projects' Date range (ADR-0159 §3, ADR-0167 §2): five segments, their words
// shortened under 860px of content, and the dates the choice resolves to
// written beside them. Pure, so the words are testable without the page.

export const DATE_RANGE_PRESETS: readonly DateRangePreset[] = [
  "today",
  "week",
  "30d",
  "90d",
  "all",
];

export const DATE_RANGE_WORDS: Record<DateRangePreset, { long: string; short: string }> = {
  today: { long: "Today", short: "Today" },
  week: { long: "This week", short: "Week" },
  "30d": { long: "30 days", short: "30d" },
  "90d": { long: "90 days", short: "90d" },
  all: { long: "All time", short: "All" },
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// A YYYYMMDD (or YYYY-MM-DD) date as "Nov 29", the way Projects writes a day
// and Live's chart labels one (`chartDayText`); null for anything else.
export function monthDayText(ymd: string): string | null {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(ymd);
  const month = m === null ? undefined : MONTHS[Number(m[2]) - 1];
  return m === null || month === undefined ? null : `${month} ${Number(m[3])}`;
}

// The same date as "Jun 2026", for a place too narrow for its day and year.
export function monthYearText(ymd: string): string | null {
  const label = monthDayText(ymd);
  return label === null ? null : `${label.slice(0, 3)} ${ymd.slice(0, 4)}`;
}

// `monthDayText`, with its year when that is not `year`.
function dayText(ymd: string, year: number): string {
  const label = monthDayText(ymd);
  if (label === null) return "";
  const y = Number(ymd.slice(0, 4));
  return y === year ? label : `${label}, ${y}`;
}

// The dates beside the segments: "Dec 5" on Today, "Nov 29 to Dec 5" on a
// dated range, an anchored Week's start instant ("Dec 1, 09:00 to now"), and
// All time from the earliest first activity in view (`extentSince`, YYYYMMDD).
// Empty when All time has nothing in view to date it by.
export function dateRangeDates(opts: {
  range: DateRangePreset;
  since: string | undefined;
  today: string;
  extentSince: string | undefined;
  week: WeekWindow;
  display: TimeDisplay;
}): string {
  const { range, since, today, extentSince, week, display } = opts;
  const year = Number(today.slice(0, 4));
  const end = dayText(today, year);
  if (range === "today") return end;
  if (range === "week" && week.kind === "anchored") {
    return `${formatWallDayMonth(week.startMs, display)}, ${formatWallClock(week.startMs, display)} to now`;
  }
  const first = range === "all" ? extentSince : since;
  if (first === undefined) return "";
  const start = dayText(first, year);
  return start === end ? end : `${start} to ${end}`;
}
