import { useMemo, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChartCardBody } from "@/components/chart-card-body";
import { composeSeries } from "@/lib/composed-series";
import { spanTotal } from "@/lib/chart-readout";
import { chartDayText, type ChartSource } from "@/lib/chart-source";
import type { DailyRow } from "@maxprice/shared";
import type { GroupByAxis } from "@/lib/group-by";
import { useChartSource } from "@/state/use-chart-source";
import { useWeekWindow } from "@/state/use-week";
import { useBootPaintPublisher } from "@/lib/boot-paint";
import type { ChartStyle, Metric, Span } from "@/state/filters";

// The props the chart card receives — the full chart-card state. `axes` is the
// normalized EFFECTIVE group-by selection straight from the store (never
// re-normalized in render — the store canonicalizes on set/merge and the array
// is referentially stable, which the compose memo depends on). The log-scale
// props always ride along: the legend/chart gate the toggle on the model/token-
// type axes internally (ADR-0032/0040).
export type ChartSourceProps = {
  span: Span;
  metric: Metric;
  axes: GroupByAxis[];
  chartStyle: ChartStyle;
  ghostOverlay: boolean;
  onToggleGhost: () => void;
  logScale: boolean;
  onToggleLogScale: () => void;
  // The chart's header (ADR-0165 §4), handed the Span's total in the active
  // Metric (null while it loads) and the models its rows used, for the
  // unpriced chip beside the figure.
  renderHead: (head: { total: number | null; models: readonly string[] }) => ReactNode;
};

// The models the current window used, for the unpriced chip beside the
// chart's figure. A grouped daily source keeps its usage in its per-project or
// per-machine map, over both windows, and its `rows` may be zero-filled for
// alignment, so every row the source holds is read, kept to the current
// window's labels.
function windowModels(source: ChartSource): string[] {
  const inWindow = new Set(source.labels);
  const models = new Set<string>();
  const add = (rows: readonly DailyRow[]): void => {
    for (const r of rows) if (inWindow.has(r.date)) for (const m of r.modelsUsed) models.add(m);
  };
  add(source.rows);
  for (const p of Object.values(source.projectData ?? {})) add(p.rows);
  for (const m of Object.values(source.machineData ?? {})) {
    add(m.rows);
    for (const p of Object.values(m.projects ?? {})) add(p.rows);
  }
  return [...models];
}

// The ghost-overlay legend label for a span's previous period. `today`'s ghost
// is the prior calendar day (ADR-0020); every other span's previous period is
// the immediately-prior window of the same length — for `week` that is the
// previous Week, rolling or anchored alike (ADR-0083; the anchored ghost is
// `weekStart − 7d` onward, aligned by time-into-week).
const PREV_RANGE_LABELS: Record<Span, string> = {
  "15m": "Previous 15 minutes",
  "1h": "Previous hour",
  today: "Yesterday",
  week: "Last week",
  "30d": "Previous 30 days",
};
function prevRangeLabelFor(span: Span): string {
  return PREV_RANGE_LABELS[span];
}

// The cost-over-time chart card — the ONE query→compose→render tail
// (architecture review 2026-07-18, candidate 1; it replaced six per-combo
// data-source components). `useChartSource` resolves the active span × axes
// combo to the compose inputs (prev* already ghost-gated) plus the active
// source's own query status — scoped to the ONE query whose rows this combo
// draws, never the OR of the five span-independent useLiveData queries
// (ADR-0033 review f1). `metric` stays out of the hook: toggling it recomposes
// but never touches sourcing, and no axis toggle beyond project/machine ever
// refetches (ADR-0033's one-bit sourcing rule lives in the hook).
export function CostChartCard(props: ChartSourceProps): React.ReactElement {
  const {
    span,
    metric,
    axes,
    chartStyle,
    ghostOverlay,
    onToggleGhost,
    logScale,
    onToggleLogScale,
    renderHead,
  } = props;
  const week = useWeekWindow();
  const source = useChartSource({ span, chartStyle, axes, ghostOverlay, week });
  // The boot gate's chart publisher (ADR-0066), and the reason the gate needs
  // TWO: this card's query lives behind `useChartSource`, scoped away from the
  // five `useLiveData` queries, and on the intraday spans it is `/api/intraday`
  // — which `useLiveData().isPending` never observes. Both terminal branches
  // count as settled: drawn content and `isError`. Holding the splash over an
  // error would hide the error behind a timer.
  useBootPaintPublisher("live:chart", !source.isLoading);
  // Try again (ADR-0166 §10). `useChartSource` hands back no query handle, and
  // the one that failed is whichever source this combo reads, so it refetches
  // every mounted query in error, which includes it.
  const queryClient = useQueryClient();
  const retry = (): void => {
    void queryClient.refetchQueries({
      type: "active",
      predicate: (q) => q.state.status === "error",
    });
  };
  const composed = useMemo(
    () =>
      composeSeries({
        axes,
        metric,
        rows: source.rows,
        prevRows: source.prevRows,
        projectData: source.projectData,
        prevProjectData: source.prevProjectData,
        machineData: source.machineData,
        prevMachineData: source.prevMachineData,
        machineOrder: source.machineOrder,
      }),
    [axes, metric, source],
  );
  const head = useMemo(
    () => ({
      total: source.isLoading || source.isError ? null : spanTotal(composed.totals),
      models: windowModels(source),
    }),
    [source, composed.totals],
  );
  // The days as the axis writes them (`chartDayText`, #872).
  const shownLabels = useMemo(() => source.labels.map(chartDayText), [source.labels]);
  return (
    <>
      {renderHead(head)}
      <ChartCardBody
        composed={composed}
        labels={shownLabels}
        span={span}
        weekAnchored={week.kind === "anchored"}
        metric={metric}
        axes={axes}
        chartStyle={chartStyle}
        ghostOverlay={ghostOverlay}
        onToggleGhost={onToggleGhost}
        logScale={logScale}
        onToggleLogScale={onToggleLogScale}
        isLoading={source.isLoading}
        isError={source.isError}
        errorMessage={source.errorMessage}
        onRetry={retry}
        prevRangeLabel={prevRangeLabelFor(span)}
      />
    </>
  );
}
