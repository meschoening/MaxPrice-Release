import { useMemo } from "react";
import { GlassChart } from "@/components/glass-chart";
import { StateLine, StateNone, TryAgain } from "@/components/state-lines";
import { buildChartModel, type ChartBrand } from "@/lib/chart-model";
import { labelModeFor, type LabelMode } from "@/lib/chart-layout";
import type { Composed } from "@/lib/composed-series";
import { logScaleApplies, type GroupByAxis } from "@/lib/group-by";
import type { ChartStyle, Metric, Span } from "@/state/filters";
import { cn } from "@/lib/utils";

// The model's only theme input: the brand color, the empty selection's
// single-series fallback. A literal var() — the SVG renderer paints through
// the DOM, where CSS custom properties resolve, so theme flips restyle the
// chart with no re-render (the old getComputedStyle indirection existed only
// for ECharts' canvas, deleted in M3).
const CHART_BRAND: ChartBrand = { brand: "var(--accent)" };

export type CostChartProps = {
  // The precomposed series set (ADR-0033): the data-source component runs
  // `composeSeries` (it also needs the legend groups for the chart foot) and
  // hands the chart the finished cross-product. The chart only routes it to a
  // builder — it never recomposes.
  composed: Composed;
  // X-axis labels for the current window (the compose input's `rows[i].date`).
  labels: string[];
  // The active span tab. Drives the x-axis label mode — the daily spans
  // (week / 30d) and the span-less compact strips label days, the intraday spans
  // label times — and is forwarded to the chart, whose layout puts it in the
  // shapeKey (a span switch rebuilds; a growing span's bucket count doesn't).
  // Compact strip callers omit it (a fixed 30-day strip).
  span?: Span;
  // ADR-0083: an anchored Week's `week` span reads `/api/intraday` — dated
  // instants, labeled as times. Absent (compact strips) ⇒ rolling.
  weekAnchored?: boolean;
  metric: Metric;
  // The normalized group-by selection — only consulted for the log-scale gate
  // (the series split itself is already baked into `composed`).
  axes: GroupByAxis[];
  // Cumulative (a running-total line, the default) / Bars (per-bucket). The
  // running total is a pure client-side transform of the same per-bucket data.
  chartStyle: ChartStyle;
  ghostOverlay: boolean;
  // Log scale (ADR-0040, amending ADR-0032/0033): honoured for every model- or
  // token-type-bearing selection, never in compact. Draws each series as a line
  // on one shared symlog y-axis so series whose magnitudes span several orders
  // stay legible at once.
  logScale?: boolean;
  isLoading?: boolean;
  // Mute (ADR-0042): every drawn series is muted away. Nulls the model (the
  // svg keeps its bare frame) and shows the "All series muted" note — the
  // legend below stays live to unmute. Distinct from isEmpty, the genuine
  // no-data state.
  allMuted?: boolean;
  // A failed data fetch (engine 5xx, the intraday bucket-count 400, or a
  // schema-parse reject). Surfaces a bad-tone error overlay that takes
  // precedence over the empty overlay, so a failed request reads distinctly
  // from a genuinely empty window instead of a silent "No usage" chart.
  isError?: boolean;
  errorMessage?: string;
  // The failed load's Try again (ADR-0166 §10). Absent, the line has no button.
  onRetry?: () => void;
  prevRangeLabel?: string;
  className?: string;
  // Strip-sized rendering (ADR-0016): ~64px tall, no axis labels, edge-to-edge
  // grid. The layout builds against COMPACT_VIEW; the container height drops
  // to h-16 and the svg stretches to fill it (preserveAspectRatio "none").
  compact?: boolean;
  // Live's chart: its height is the CSS box's, between a floor and a ceiling
  // (ADR-0165 §1), and its legend follows the pointer (`onHoverIndex`).
  fluidHeight?: boolean;
  onHoverIndex?: (index: number | null) => void;
};

export function CostChart(props: CostChartProps): React.ReactElement {
  const {
    composed,
    labels,
    span,
    weekAnchored = false,
    metric,
    axes,
    chartStyle,
    ghostOverlay,
    logScale = false,
    isLoading,
    allMuted = false,
    isError = false,
    errorMessage,
    onRetry,
    prevRangeLabel,
    className,
    compact = false,
    fluidHeight = false,
    onHoverIndex,
  } = props;

  // Drives the "No usage in this range" overlay. Compose distinguishes the two
  // emptiness flavors (`isEmpty` is "no projects matched" when the project axis
  // is on — the densified rows never hit length 0 — and "no rows" otherwise);
  // the labels guard covers the degenerate empty-window case the model memo
  // also nulls on.
  const isEmpty = composed.isEmpty || labels.length === 0;

  const model = useMemo(() => {
    if (isLoading) return null;
    if (allMuted) return null;
    if (composed.isEmpty || labels.length === 0) return null;
    // The "now" line marks the rightmost bucket — the in-progress "now" bucket.
    // True for every span: the daily-resolution tabs (week / 30d) and, as of
    // Part 5's T5.4b, the intraday tabs (then 15m / 1h / 6h / 24h; since
    // ADR-0020 and ADR-0142: 15m / 1h / today), whose rightmost bucket
    // ends at "now" too.
    const showNowLine = true;
    return buildChartModel({
      composed,
      labels,
      metric,
      chartStyle,
      // Log scale (ADR-0040, amending ADR-0032/0033): every model- or
      // token-type-bearing selection, never compact.
      logScale: logScale && logScaleApplies(axes) && !compact,
      showGhost: ghostOverlay,
      showNowLine,
      prevRangeLabel,
      theme: CHART_BRAND,
    });
  }, [
    composed,
    labels,
    metric,
    axes,
    chartStyle,
    ghostOverlay,
    logScale,
    compact,
    prevRangeLabel,
    isLoading,
    allMuted,
  ]);

  // The x-axis label mode: daily spans (week / 30d) and the span-less compact
  // strips label days; the intraday spans (15m / 1h / today) label
  // times — as does an ANCHORED week (ADR-0083), whose buckets are dated
  // instants from `/api/intraday` rather than calendar days. Rides the
  // layout's shapeKey, so a mode flip is a rebuild.
  const labelMode: LabelMode = labelModeFor(span, weekAnchored);

  // The svg always renders — with a null model it's the bare 3:1 frame, a
  // stable layout box the loading/error/muted/empty overlays cover. Non-compact
  // height comes from the svg's intrinsic 720×240 ratio; compact fills h-16.
  return (
    <div className={cn("relative w-full", compact ? "h-16" : "", className)}>
      <div className={compact ? "h-full" : undefined} role="img" aria-label="Cost over time">
        <GlassChart
          model={model}
          compact={compact}
          labelMode={labelMode}
          span={span}
          fluidHeight={fluidHeight}
          onHoverIndex={onHoverIndex}
        />
      </div>
      {isLoading ? (
        <div
          className={cn(
            "absolute inset-0 flex items-end gap-2 pointer-events-none",
            compact ? "px-0 py-1" : "px-10 pt-4 pb-8",
          )}
        >
          {Array.from({ length: 7 }).map((_, i) => (
            <div
              key={i}
              className="chart-skel-bar"
              style={{ height: `${30 + ((i * 37) % 50)}%` }}
            />
          ))}
        </div>
      ) : isError ? (
        compact ? (
          // The 64px strip has no room for the trouble line — a bare line, in the
          // text colour: red is a mark, never small text (ADR-0161 §6).
          <div className="absolute inset-0 flex items-center justify-center text-xs text-text">
            Couldn’t load this chart.
          </div>
        ) : (
          // The trouble line over the bare frame (ADR-0166 §10): no box.
          <div className="absolute inset-0 flex items-center justify-center bg-panel px-6">
            <StateLine
              tone="bad"
              className="max-w-[560px]"
              title="Couldn’t load this chart."
              reason={
                errorMessage ? <span className="num break-words">{errorMessage}</span> : undefined
              }
              action={onRetry === undefined ? undefined : <TryAgain onClick={onRetry} />}
            />
          </div>
        )
      ) : allMuted ? (
        // The all-muted note (ADR-0042). Backdrop keeps the Card tone
        // (bg-panel) so the note reads as part of the panel over the bare
        // chart frame the nulled model leaves behind.
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded bg-panel text-center">
          <span className="text-sm font-medium text-text">All series muted.</span>
          <span className="text-xs text-soft">Click an entry in the legend to show it again.</span>
        </div>
      ) : isEmpty ? (
        compact ? (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-soft">
            No usage in this range.
          </div>
        ) : (
          // Nothing to show: one soft line where the plot would be (ADR-0166 §10).
          <div className="absolute inset-0 flex items-center justify-center">
            <StateNone>No usage in this range.</StateNone>
          </div>
        )
      ) : null}
    </div>
  );
}
