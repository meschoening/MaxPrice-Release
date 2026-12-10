import { useMemo, useState } from "react";
import {
  formatCost,
  formatWallClock,
  formatWallClockSeconds,
  type ModelFamily,
} from "@maxprice/shared";
import { familyColor } from "@/lib/list-format";
import {
  buildUpPaths,
  DOT_LIMIT,
  foldedAxis,
  formatGap,
  gridLines,
  gridStep,
  nearestRequest,
  type SessionRequest,
} from "@/lib/session-requests";
import { useTimeDisplay } from "@/state/use-settings";
import { cn } from "@/lib/utils";

// The build-up chart (ADR-0167 §9): the session's running cost, a step for
// each Request over a faint area, on one axis. The axis follows the clock with
// breaks folded to a dashed line labelled with their length. Up to DOT_LIMIT
// Requests each get a dot in its model's colour; beyond it the line is drawn
// alone and each Request is a tick under the plot. The pointer reads out one
// Request; a click chooses it in the list.
export function SessionBuildUp({
  requests,
  chosen,
  onPick,
}: {
  requests: readonly SessionRequest[];
  chosen: number | null;
  onPick: (index: number) => void;
}): React.ReactElement {
  const display = useTimeDisplay();
  const axis = useMemo(() => foldedAxis(requests), [requests]);
  const total = requests.at(-1)?.total ?? 0;
  // Headroom over the total, and a floor so a free session still has a plot.
  const top = Math.max(total * 1.1, 0.01);
  const lines = gridLines(top);
  const whole = gridStep(top) >= 1;
  const paths = useMemo(() => buildUpPaths(requests, axis.x, top), [requests, axis.x, top]);
  const dots = requests.length <= DOT_LIMIT;
  const [over, setOver] = useState<number | null>(null);

  const at = (clientX: number, el: HTMLElement): number => {
    const box = el.getBoundingClientRect();
    const f = box.width > 0 ? Math.min(1, Math.max(0, (clientX - box.left) / box.width)) : 0;
    return nearestRequest(axis.x, f);
  };
  const left = (i: number): string => `${(axis.x[i] ?? 0) * 100}%`;
  const bottom = (v: number): string => `${(v / top) * 100}%`;
  const hovered = over === null ? undefined : requests[over];
  const chosenReq = chosen === null ? undefined : requests[chosen];
  const firstAt = requests[0]?.at ?? NaN;
  const lastAt = requests.at(-1)?.at ?? NaN;

  return (
    <div className="sd-build">
      <div className="sd-plot">
        {lines.map((v) => (
          <div key={v} className="sd-gl" style={{ bottom: bottom(v) }}>
            <span className="num">{whole ? `$${v}` : formatCost(v)}</span>
          </div>
        ))}
        <div
          className="sd-field"
          role="img"
          aria-label={`The session's cost as it built up, to ${formatCost(total)} over ${requests.length} requests`}
          onMouseMove={(e) => setOver(at(e.clientX, e.currentTarget))}
          onMouseLeave={() => setOver(null)}
          onClick={(e) => onPick(at(e.clientX, e.currentTarget))}
        >
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden>
            <path d={paths.area} className="area" />
            <path d={paths.line} className="step" vectorEffect="non-scaling-stroke" />
          </svg>
          {axis.breaks.map((b) => (
            <i key={b.x} className="sd-brk" style={{ left: `${b.x * 100}%` }}>
              <em>{formatGap(b.gapMs)}</em>
            </i>
          ))}
          {dots
            ? requests.map((r) => (
                <i
                  key={r.index}
                  className={cn("sd-dot", r.index === chosen && "sel")}
                  style={{
                    left: left(r.index),
                    bottom: bottom(r.total),
                    background: dotColor(r.family),
                  }}
                />
              ))
            : null}
          {!dots && chosenReq ? (
            <i
              className="sd-dot sel"
              style={{
                left: left(chosenReq.index),
                bottom: bottom(chosenReq.total),
                background: dotColor(chosenReq.family),
              }}
            />
          ) : null}
          {hovered ? (
            <>
              <i className="sd-rule" style={{ left: left(hovered.index) }} />
              <i
                className="sd-dot hov"
                style={{
                  left: left(hovered.index),
                  bottom: bottom(hovered.total),
                  background: dotColor(hovered.family),
                }}
              />
              <div
                className={cn("menu sd-tip", (axis.x[hovered.index] ?? 0) > 0.6 && "left")}
                style={{
                  left: left(hovered.index),
                  bottom: `${Math.min(62, (hovered.total / top) * 100)}%`,
                }}
              >
                <b className="num">{formatWallClockSeconds(hovered.at, display)}</b>
                <span>
                  <i className="sd-sq" style={{ background: dotColor(hovered.family) }} />
                  {hovered.family}
                </span>
                <span>
                  <em>Cost</em> <b className="num">{formatCost(hovered.cost)}</b>
                </span>
                <span>
                  <em>Total</em> <b className="num">{formatCost(hovered.total)}</b>
                </span>
              </div>
            </>
          ) : null}
        </div>
      </div>
      {!dots ? <Ticks requests={requests} x={axis.x} /> : null}
      <div className="sd-xax num">
        {Number.isNaN(firstAt) ? null : (
          <span className="start">{formatWallClock(firstAt, display)}</span>
        )}
        {Number.isNaN(lastAt) || requests.length < 2 ? null : (
          <span className="end">{formatWallClock(lastAt, display)}</span>
        )}
      </div>
    </div>
  );
}

function dotColor(family: ModelFamily): string {
  return familyColor(family);
}

// Past DOT_LIMIT, a tick per Request under the plot in its model's colour:
// one path per model, so thousands of Requests are a handful of elements.
function Ticks({
  requests,
  x,
}: {
  requests: readonly SessionRequest[];
  x: readonly number[];
}): React.ReactElement {
  const byFamily = useMemo(() => {
    const m = new Map<ModelFamily, string>();
    for (const r of requests) {
      const px = ((x[r.index] ?? 0) * 1000).toFixed(1);
      m.set(r.family, `${m.get(r.family) ?? ""}M${px},0V10`);
    }
    return [...m.entries()];
  }, [requests, x]);
  return (
    <svg className="sd-rug" viewBox="0 0 1000 10" preserveAspectRatio="none" aria-hidden>
      {byFamily.map(([family, d]) => (
        <path key={family} d={d} stroke={familyColor(family)} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}
