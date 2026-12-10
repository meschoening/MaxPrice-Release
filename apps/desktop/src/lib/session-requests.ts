import {
  formatCalendarDay,
  formatWallClock,
  formatWallDayMonth,
  modelFamily,
  tzClockParts,
  type ModelFamily,
  type SessionEventFrame,
  type TimeDisplay,
} from "@maxprice/shared";

// Session detail's Requests and its build-up chart (ADR-0167 §9, §10), the
// arithmetic without the markup. A Request is one streamed event frame: its
// cost is the frame's own, and the running total is the plain in-order sum of
// those costs, so the last total is the summary's figure (ADR-0012's frame
// contract: the events sum to `summary.totalCost`).

// A pause this long is a break: a line in the list, and a fold in the chart's
// axis (ADR-0167 §9, §10; the prototype's value, which the rebuild may tune).
export const BREAK_MS = 20 * 60_000;
// Up to this many Requests each get a dot on the chart; beyond it the line is
// drawn alone and each Request is a tick under the plot (§9).
export const DOT_LIMIT = 60;

export interface SessionRequest {
  // Its place in the session, 0-based: the key the chart and list share.
  readonly index: number;
  readonly timestamp: string;
  // Epoch-ms of `timestamp`, NaN when it does not parse.
  readonly at: number;
  // The pause since the Request before it, null for the first.
  readonly gapMs: number | null;
  // The model as recorded, and its family, which names and colours it.
  readonly model: string;
  readonly family: ModelFamily;
  readonly input: number;
  readonly output: number;
  readonly cacheWrite: number;
  readonly cacheRead: number;
  readonly tokens: number;
  readonly cost: number;
  // The session's cost up to and including this Request.
  readonly total: number;
}

// `prev`, the frames and Requests of the last call, lets a growing stream
// keep the Requests it already built: the frames the two share from the start
// keep their Request objects, so a memoised row renders only when it is new.
export function sessionRequests(
  events: readonly SessionEventFrame[],
  prev?: { events: readonly SessionEventFrame[]; requests: readonly SessionRequest[] },
): SessionRequest[] {
  const out: SessionRequest[] = [];
  let total = 0;
  let prevAt: number | null = null;
  if (prev !== undefined) {
    while (
      out.length < events.length &&
      out.length < prev.events.length &&
      events[out.length] === prev.events[out.length]
    ) {
      const kept = prev.requests[out.length];
      if (kept === undefined) break;
      out.push(kept);
      total = kept.total;
      prevAt = kept.at;
    }
  }
  for (let index = out.length; index < events.length; index++) {
    const e = events[index]!;
    const at = Date.parse(e.timestamp);
    total += e.cost;
    const gapMs =
      prevAt === null || Number.isNaN(at) || Number.isNaN(prevAt) ? null : Math.max(0, at - prevAt);
    out.push({
      index,
      timestamp: e.timestamp,
      at,
      gapMs: index === 0 ? null : gapMs,
      model: e.model,
      family: modelFamily(e.model),
      input: e.inputTokens,
      output: e.outputTokens,
      cacheWrite: e.cacheCreationTokens,
      cacheRead: e.cacheReadTokens,
      tokens: e.inputTokens + e.outputTokens + e.cacheCreationTokens + e.cacheReadTokens,
      cost: e.cost,
      total,
    });
    prevAt = at;
  }
  return out;
}

export function isBreak(gapMs: number | null): boolean {
  return gapMs !== null && gapMs >= BREAK_MS;
}

// The pause before a Request, as its row says it: `start` for the first,
// `34 s`, `2 min 14 s`, then `1 h 12 min` from an hour.
export function formatGap(gapMs: number | null): string {
  if (gapMs === null) return "start";
  const s = Math.round(gapMs / 1000);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return formatHours(s);
}

// How long the session took, first Request to last: `43 min`, `1 h 5 min`,
// `under a minute`.
export function formatTook(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return "under a minute";
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return formatHours(s);
}

function formatHours(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export interface FoldedAxis {
  // Each Request's place on the axis, 0 to 1.
  readonly x: number[];
  // Each folded break: where its dashed line stands and how long it was.
  readonly breaks: Array<{ x: number; gapMs: number }>;
}

// The share of the active time a folded break keeps on the axis.
const FOLD_SHARE = 0.045;

// The chart's axis follows the clock with breaks folded (§9): a pause of
// BREAK_MS or more takes a fixed sliver of the axis instead of its length, so
// the stretches of work fill the plot. With no time between the Requests at
// all (one Request, or every one in the same instant, or unparseable times)
// they are spread evenly.
export function foldedAxis(requests: readonly SessionRequest[]): FoldedAxis {
  const n = requests.length;
  if (n === 0) return { x: [], breaks: [] };
  const active = requests.reduce(
    (sum, r) => sum + (r.gapMs === null || isBreak(r.gapMs) ? 0 : r.gapMs),
    0,
  );
  const anyBreak = requests.some((r) => isBreak(r.gapMs));
  // A session of breaks alone still gives each break a width.
  const cut = active > 0 ? active * FOLD_SHARE : anyBreak ? 1 : 0;
  let at = 0;
  const raw: number[] = [];
  const breaks: Array<{ at: number; gapMs: number }> = [];
  for (const r of requests) {
    if (isBreak(r.gapMs)) {
      breaks.push({ at: at + cut / 2, gapMs: r.gapMs ?? 0 });
      at += cut;
    } else if (r.gapMs !== null) {
      at += r.gapMs;
    }
    raw.push(at);
  }
  if (at <= 0) {
    return {
      x: requests.map((_, i) => (n === 1 ? 0.5 : i / (n - 1))),
      breaks: [],
    };
  }
  return {
    x: raw.map((v) => v / at),
    breaks: breaks.map((b) => ({ x: b.at / at, gapMs: b.gapMs })),
  };
}

// A dollar step that puts at most four gridlines under `top`.
const STEPS = [0.01, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
export function gridStep(top: number): number {
  for (const s of STEPS) if (top / s <= 4.5) return s;
  return 10 ** Math.ceil(Math.log10(top / 4));
}

// The gridline values under `top`, at `gridStep(top)`. Integer steps keep
// float drift out of the labels.
export function gridLines(top: number): number[] {
  if (!(top > 0)) return [];
  const step = gridStep(top);
  const out: number[] = [];
  for (let k = 1; k * step < top; k++) out.push(Math.round(k * step * 100) / 100);
  return out;
}

// The Request nearest `f` (0 to 1) on the axis.
export function nearestRequest(x: readonly number[], f: number): number {
  let best = 0;
  for (let i = 1; i < x.length; i++) {
    if (Math.abs((x[i] ?? 0) - f) < Math.abs((x[best] ?? 0) - f)) best = i;
  }
  return best;
}

export interface ModelShare {
  readonly family: ModelFamily;
  readonly cost: number;
  readonly count: number;
}

// The chart's model key: each model's cost and its count of Requests,
// costliest first.
export function modelShares(requests: readonly SessionRequest[]): ModelShare[] {
  const by = new Map<ModelFamily, { cost: number; count: number }>();
  for (const r of requests) {
    const cur = by.get(r.family) ?? { cost: 0, count: 0 };
    cur.cost += r.cost;
    cur.count += 1;
    by.set(r.family, cur);
  }
  return [...by.entries()]
    .map(([family, v]) => ({ family, ...v }))
    .sort((a, b) => b.cost - a.cost || b.count - a.count);
}

// The step line and its area, in a 1000 × 100 view: each Request steps the
// total up at its place on the axis. `top` is the plot's ceiling in dollars.
export function buildUpPaths(
  requests: readonly SessionRequest[],
  x: readonly number[],
  top: number,
): { line: string; area: string } {
  if (requests.length === 0 || !(top > 0)) return { line: "", area: "" };
  const y = (v: number): string => (100 - (v / top) * 100).toFixed(2);
  let path = "";
  let prevY = "100.00";
  for (const [i, r] of requests.entries()) {
    const px = ((x[i] ?? 0) * 1000).toFixed(1);
    const ny = y(r.total);
    path += `${i === 0 ? "M" : "L"}${px},${prevY} L${px},${ny} `;
    prevY = ny;
  }
  return {
    line: `${path}L1000,${prevY}`,
    area: `${path}L1000,${prevY} L1000,100 L0,100 Z`,
  };
}

// The local calendar day of an instant in the display's zone, `YYYY-MM-DD`.
function localYmd(at: number, tz: string | undefined): string {
  const p = tzClockParts(at, tz);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

// The head's when: `Dec 5, 2026, 14:02 to 14:45`, naming the second day too
// when the session ran past midnight (`Dec 4, 2026, 23:10 to Dec 5, 01:20`).
export function sessionWhen(first: number, last: number, display: TimeDisplay): string {
  if (Number.isNaN(first)) return "";
  const year = tzClockParts(first, display.tz).year;
  const start = `${formatWallDayMonth(first, display)}, ${year}, ${formatWallClock(first, display)}`;
  if (Number.isNaN(last) || last === first) return start;
  const sameDay = localYmd(first, display.tz) === localYmd(last, display.tz);
  const end = sameDay
    ? formatWallClock(last, display)
    : `${formatWallDayMonth(last, display)}, ${formatWallClock(last, display)}`;
  return `${start} to ${end}`;
}

// The Started fact: `Today, 14:02`, `Yesterday, 09:40`, `Nov 30, 16:05`.
export function startedText(first: number, display: TimeDisplay, now: number): string {
  if (Number.isNaN(first)) return "";
  const day = formatCalendarDay(localYmd(first, display.tz), display.tz, now);
  return `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${formatWallClock(first, display)}`;
}
