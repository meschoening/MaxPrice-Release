import { Fragment, memo, useMemo } from "react";
import { abbreviate, formatCost, formatWallClockSeconds, type TimeDisplay } from "@maxprice/shared";
import { familyColor } from "@/lib/list-format";
import { formatGap, isBreak, type SessionRequest } from "@/lib/session-requests";
import { useTimeDisplay } from "@/state/use-settings";
import { cn } from "@/lib/utils";

// A Request's four token counts, in the order its bar draws them (ADR-0167
// §10), each in its token type's colour.
const KINDS = [
  { key: "cacheRead", name: "Cache read", color: "var(--tt-read)" },
  { key: "cacheWrite", name: "Cache write", color: "var(--tt-create)" },
  { key: "output", name: "Output", color: "var(--tt-output)" },
  { key: "input", name: "Input", color: "var(--tt-input)" },
] as const;

// The Requests (ADR-0167 §10): a row each, its time, the pause before it, its
// model, a bar as long as its tokens coloured by token type, its tokens, its
// cost and the running total. A chosen row opens to its four counts; a break
// of BREAK_MS or more is a line in the list. The page scrolls, with the column
// titles held at the top; the list has no scroller of its own. Each row skips
// its layout and paint while off screen (`content-visibility`, globals.css),
// so a session of thousands of Requests scrolls as lightly as one of thirty.
export function SessionRequestList({
  requests,
  chosen,
  onChoose,
  freshFrom,
}: {
  requests: readonly SessionRequest[];
  chosen: number | null;
  onChoose: (index: number | null) => void;
  // Rows from this index on arrived in the latest re-stream.
  freshFrom: number | null;
}): React.ReactElement {
  const display = useTimeDisplay();
  const maxTokens = useMemo(() => requests.reduce((m, r) => Math.max(m, r.tokens), 0), [requests]);
  return (
    <div className="sd-reqs" role="table" aria-label="Requests">
      <div className="sd-rq sd-rq-head" role="row">
        <span role="columnheader">Time</span>
        <span role="columnheader" className="af">
          After
        </span>
        <span role="columnheader" className="md">
          Model
        </span>
        <span role="columnheader" className="tb">
          Tokens, by type
        </span>
        <span role="columnheader" className="n">
          Tokens
        </span>
        <span role="columnheader" className="n">
          Cost
        </span>
        <span role="columnheader" className="n tot">
          Total
        </span>
      </div>
      {requests.map((r) => (
        <Fragment key={r.index}>
          {isBreak(r.gapMs) ? (
            <div className="sd-break" role="row">
              <span role="cell">{formatGap(r.gapMs)} later</span>
            </div>
          ) : null}
          <RequestRow
            r={r}
            maxTokens={maxTokens}
            chosen={r.index === chosen}
            fresh={freshFrom !== null && r.index >= freshFrom}
            display={display}
            onChoose={onChoose}
          />
        </Fragment>
      ))}
    </div>
  );
}

// Memoised: a re-stream rebuilds the Request objects only from the summary
// frame on, and a choice changes two rows, so the rest skip their render.
const RequestRow = memo(function RequestRow({
  r,
  maxTokens,
  chosen,
  fresh,
  display,
  onChoose,
}: {
  r: SessionRequest;
  maxTokens: number;
  chosen: boolean;
  fresh: boolean;
  display: TimeDisplay;
  onChoose: (index: number | null) => void;
}): React.ReactElement {
  return (
    <>
      <button
        type="button"
        role="row"
        data-request={r.index}
        aria-expanded={chosen}
        className={cn("sd-rq", chosen && "cur", fresh && "fresh")}
        onClick={() => onChoose(chosen ? null : r.index)}
      >
        <span role="cell" className="num">
          {formatWallClockSeconds(r.at, display)}
        </span>
        <span role="cell" className="af num">
          {formatGap(r.gapMs)}
        </span>
        <span role="cell" className="md" title={r.model}>
          <i className="sd-sq" style={{ background: familyColor(r.family) }} />
          {r.family}
        </span>
        <span role="cell" className="tb" aria-hidden>
          {r.tokens > 0 && maxTokens > 0 ? (
            <span className="len" style={{ width: `${(r.tokens / maxTokens) * 100}%` }}>
              {KINDS.filter((k) => r[k.key] > 0).map((k) => (
                <i key={k.key} style={{ flexGrow: r[k.key], background: k.color }} />
              ))}
            </span>
          ) : null}
        </span>
        <span role="cell" className="n num">
          {abbreviate(r.tokens)}
        </span>
        <b role="cell" className="n num">
          {formatCost(r.cost)}
        </b>
        <span role="cell" className="n tot num">
          {formatCost(r.total)}
        </span>
      </button>
      {chosen ? (
        <div className="sd-rqd" role="row">
          {KINDS.map((k) => (
            <span key={k.key} role="cell">
              <small>
                <i className="sd-sq" style={{ background: k.color }} />
                {k.name}
              </small>
              <b className="num">{r[k.key].toLocaleString("en-US")}</b>
            </span>
          ))}
        </div>
      ) : null}
    </>
  );
});
