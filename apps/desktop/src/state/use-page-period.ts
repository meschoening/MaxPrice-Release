import { useLocation } from "react-router-dom";
import { livePeriod, pagePeriod, pagePeriodKind, type PagePeriod } from "@/lib/page-period";
import { useFilters } from "./filters";
import { useSettings } from "./use-settings";
import { useWeekWindow } from "./use-week";

// The period of the page in view (ADR-0159 §5, `lib/page-period.ts`): what
// the figures inside Filters answer.
export function usePagePeriod(): PagePeriod {
  const { pathname } = useLocation();
  const span = useFilters((s) => s.span);
  const dateRange = useFilters((s) => s.dateRange);
  const { data: settings } = useSettings();
  const week = useWeekWindow();
  return pagePeriod(pagePeriodKind(pathname), span, dateRange, settings?.timezone, week);
}

// Live's lists' period (ADR-0159 §2): the Span by whole days.
export function useLiveListPeriod(): PagePeriod {
  const span = useFilters((s) => s.span);
  const { data: settings } = useSettings();
  const week = useWeekWindow();
  return livePeriod(span, settings?.timezone, week);
}
