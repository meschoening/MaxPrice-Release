import { useMemo, useState } from "react";
import { CostChart } from "@/components/cost-chart";
import { GlassToggle } from "@/components/glass-toggle";
import type { Composed } from "@/lib/composed-series";
import { entryFigure, figureAt, figureText, providerEntryTexts } from "@/lib/chart-readout";
import { AXIS_LABELS, logScaleApplies, selectionLabel, type GroupByAxis } from "@/lib/group-by";
import { applyMute } from "@/lib/mute";
import { useFilters, type ChartStyle, type Metric, type Span } from "@/state/filters";
import { cn } from "@/lib/utils";

// The cost-chart render tail — the <CostChart> plus its legend, which is the
// chart's readout (ADR-0165 §4). `CostChartCard` (components/cost-chart-card.tsx)
// resolves the active span × axes combo's data through `useChartSource` and
// hands the finished inputs here — the one place the chart and its legend are
// wired. It is not purely presentational: it reads the chart-local mute state
// (muted / toggleMute) from the filters store and applies applyMute HERE — the
// single shared application point (ADR-0042), so the Live chart gets muting and
// nothing else (the compact strip charts call CostChart directly) ever does. It
// also holds the bucket under the pointer, which the legend's figures follow.
export type ChartCardBodyProps = {
  composed: Composed;
  // X-axis labels for the current window (the compose input's `rows[i].date`).
  labels: string[];
  span: Span;
  // ADR-0083: whether the `week` span frames an anchored Week — its buckets are
  // dated instants rather than calendar days, which flips the x-axis label mode.
  weekAnchored: boolean;
  metric: Metric;
  axes: GroupByAxis[];
  chartStyle: ChartStyle;
  ghostOverlay: boolean;
  onToggleGhost: () => void;
  // Log scale (ADR-0032/0033) — the legend gates the switch on the model axis.
  logScale: boolean;
  onToggleLogScale: () => void;
  // Query state — scoped to the ONE query whose rows this combo draws, never the
  // OR of the five span-independent useLiveData queries (the daily flat path
  // passes its chart-window-scoped status, ADR-0033 review f1).
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry: () => void;
  prevRangeLabel: string;
};

export function ChartCardBody({
  composed,
  labels,
  span,
  weekAnchored,
  metric,
  axes,
  chartStyle,
  ghostOverlay,
  onToggleGhost,
  logScale,
  onToggleLogScale,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  prevRangeLabel,
}: ChartCardBodyProps): React.ReactElement {
  // Mute (ADR-0042) — applied HERE, the one shared render tail. A pure
  // post-compose pass: muted series drop from the draw, the tooltip totals
  // subtract them, and the legend below stays on the FULL entry set so a muted
  // value can be shown again.
  const muted = useFilters((s) => s.muted);
  const toggleMute = useFilters((s) => s.toggleMute);
  const applied = useMemo(() => applyMute(composed, muted), [composed, muted]);
  // The bucket under the pointer, null off the plot: the legend's figures read
  // the moment or bar there, else the whole Span.
  const [hover, setHover] = useState<number | null>(null);
  const at = hover !== null && hover < labels.length ? hover : null;
  const fmt = (n: number): string => figureText(n, metric);
  const logApplies = logScaleApplies(axes);
  const isMuted = (axis: GroupByAxis, value: string): boolean => muted[axis].includes(value);
  const showAxisLabels = applied.legendGroups.length > 1;
  // The comparison's figure: the previous period's total, or its value at the
  // moment under the pointer. Only while it is fetched, which is while it is on.
  const prev =
    ghostOverlay && applied.prevTotals ? figureAt(applied.prevTotals, at, chartStyle) : null;
  return (
    <>
      <CostChart
        composed={applied}
        labels={labels}
        span={span}
        weekAnchored={weekAnchored}
        metric={metric}
        axes={axes}
        chartStyle={chartStyle}
        ghostOverlay={ghostOverlay}
        logScale={logScale}
        isLoading={isLoading}
        allMuted={applied.allMuted}
        isError={isError}
        errorMessage={errorMessage}
        onRetry={onRetry}
        prevRangeLabel={prevRangeLabel}
        fluidHeight
        onHoverIndex={setHover}
      />
      <div className="live-legend" aria-label={`Legend: ${selectionLabel(axes)}`}>
        {at !== null ? <span className="live-when num">{labels[at]}</span> : null}
        {/* Ungrouped, the one series is the total, read out like an entry. */}
        {applied.legendGroups.length === 0 ? (
          <span className="live-lg">
            <i className="live-sq" style={{ background: "var(--accent)" }} aria-hidden />
            Total
            <b className="num">{fmt(figureAt(applied.totals, at, chartStyle))}</b>
          </span>
        ) : null}
        {applied.legendGroups.map((group) => {
          // The Providers' figures sum to the drawn total to the cent (#801).
          const providerTexts =
            group.axis === "provider"
              ? providerEntryTexts(
                  applied.series,
                  group.entries.map((e) => e.value),
                  applied.totals,
                  at,
                  chartStyle,
                  metric,
                )
              : null;
          return (
            <span key={group.axis} className="live-lgroup">
              {showAxisLabels ? (
                <span className="live-laxis">{AXIS_LABELS[group.axis]}</span>
              ) : null}
              {group.entries.map((e) => {
                const off = isMuted(group.axis, e.value);
                return (
                  <button
                    key={e.value}
                    type="button"
                    className={cn("live-lg", off && "off")}
                    aria-pressed={off}
                    title={off ? `Show ${e.label}` : `Hide ${e.label}`}
                    onClick={() => toggleMute(group.axis, e.value)}
                  >
                    {"color" in e ? (
                      <i className="live-sq" style={{ background: e.color }} aria-hidden />
                    ) : null}
                    {e.label}
                    <b className="num">
                      {off
                        ? ""
                        : (providerTexts?.[e.value] ??
                          fmt(entryFigure(applied.series, group.axis, e.value, at, chartStyle)))}
                    </b>
                  </button>
                );
              })}
            </span>
          );
        })}
        {/* The comparison's key IS its toggle (ADR-0034, ADR-0165 §4): pressed
            means drawn, unlike the entries, whose pressed means hidden. */}
        <button
          type="button"
          className={cn("live-lg", !ghostOverlay && "off")}
          aria-pressed={ghostOverlay}
          title={`Compare with ${prevRangeLabel.toLowerCase()}`}
          onClick={onToggleGhost}
        >
          <i className="live-dash" aria-hidden />
          {prevRangeLabel}
          <b className="num">{prev !== null ? fmt(prev) : ""}</b>
        </button>
        <span className="live-legend-end">
          <GlassToggle
            label="Log scale"
            checked={logScale && logApplies}
            onToggle={onToggleLogScale}
            disabled={!logApplies}
            title={
              logApplies
                ? "Log scale: the y axis in decades, so small series stay legible (draws lines)"
                : "Log scale needs a grouping by model or token type"
            }
          />
        </span>
      </div>
    </>
  );
}
