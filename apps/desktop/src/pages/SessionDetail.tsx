import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  abbreviate,
  foldMachineIdList,
  formatCost,
  parentProjectSlug,
  sessionProjectName,
  type SessionEventFrame,
  type SessionSummaryFrame,
} from "@maxprice/shared";
import { useNowTick } from "@/state/use-now-tick";
import { useTimeDisplay } from "@/state/use-settings";
import { useSessionStream, useSessionStreamInput } from "@/state/use-session-stream";
import { useSessionRow } from "@/state/use-session-row";
import { useMachineAxis, type MachineAxis } from "@/state/use-machine-axis";
import { useProjectAxis } from "@/state/use-project-axis";
import { useOrganizationLabels } from "@/state/use-organizations";
import { sessionEventsQueryKey, type SessionEventsData } from "@/state/use-session-events";
import { MachineChip } from "@/components/machine-chip";
import { UnpricedChip } from "@/components/unpriced-chip";
import { ZeroCostNote } from "@/components/zero-cost-note";
import { StateLine, StateMissing, StateNone, TryAgain } from "@/components/state-lines";
import { useFilters } from "@/state/filters";
import { finderSessionPath } from "@/lib/finder";
import { SessionBuildUp } from "@/components/session-build-up";
import { SessionRequestList } from "@/components/session-request-list";
import { familyColor } from "@/lib/list-format";
import { withSelectedParam } from "@/lib/session-selection";
import {
  formatTook,
  modelShares,
  sessionRequests,
  startedText,
  type SessionRequest,
} from "@/lib/session-requests";
import { cn } from "@/lib/utils";

// Session detail (ADR-0167 §8–§11). Under the head the shell builds (Back,
// `Session <id>` with the full id to copy, one line of context;
// `page-head.tsx`), one Container leads with the session's cost: the fixed
// title `Cost` over the figure, the other facts beside it, the build-up chart
// and its model key. Then the Requests in a second Container. From 1400px of
// content the Requests stand beside the leading Container; under 860px the
// facts sit under the figure (globals.css). The data path is the stream
// `useSessionEvents` opens (ADR-0012's frames); a cost mode, filter or Scope
// change re-keys and re-streams it.

// The facts' relative words ("Today, 14:02") age while the page is open.
const NOW_TICK_MS = 30_000;

export function SessionDetailPage(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const sessionId = id ?? "";
  const input = useSessionStreamInput();
  const query = useSessionStream(sessionId);
  const data: SessionEventsData | undefined = query.data;
  // One identity per stream: another session, cost mode, filter or Scope.
  const identity = JSON.stringify(
    sessionEventsQueryKey(sessionId, input.costMode, input.models, input.machines, input.scope),
  );
  const freshFrom = useFreshFrom(identity, query.isFetching, data);

  // A failed request, one that never reached the summary frame, fails the
  // page. A mid-stream `error` frame after a summary keeps the Requests that
  // did arrive and says the list may be short (SessionContent).
  const requestFailed =
    query.isError || (data !== undefined && data.summary === null && data.error !== null);

  if (requestFailed) {
    return (
      <div className="sd">
        <section className="panel sd-c" aria-label="Session">
          <StateLine
            tone="bad"
            title="Couldn’t load this session"
            reason={
              <span className="num break-words">
                {data?.error ?? (query.error as Error | undefined)?.message ?? "Request failed."}
              </span>
            }
            action={<TryAgain onClick={() => void query.refetch()} />}
          />
        </section>
      </div>
    );
  }
  if (data === undefined || data.summary === null) return <Loading />;
  if (data.summary.eventCount === 0 && !query.isFetching) {
    return (
      <MissingSession
        sessionId={sessionId}
        filtered={!input.unfiltered && (input.models.length > 0 || input.machines.length > 0)}
        unfiltered={input.unfiltered}
      />
    );
  }
  return (
    <SessionContent
      // A new stream starts with no Request chosen: its indices are its own.
      key={identity}
      sessionId={sessionId}
      summary={data.summary}
      events={data.events}
      streamError={data.error}
      streaming={query.isFetching}
      freshFrom={freshFrom}
      zeroCostMode={input.costMode === "display"}
      onRetry={() => void query.refetch()}
    />
  );
}

// The arrival flash: a re-stream (SSE invalidation) rebuilds the list, and the
// rows past the previous settled count are new, entering on the arrive rise.
// The first pour of a key has no settled baseline, so nothing flashes, and a
// key change (another session, cost mode, filter or Scope) resets it.
function useFreshFrom(
  identity: string,
  isFetching: boolean,
  data: SessionEventsData | undefined,
): number | null {
  const settledCount = useRef<number | null>(null);
  const [freshFrom, setFreshFrom] = useState<number | null>(null);
  const prevIdentity = useRef(identity);
  if (prevIdentity.current !== identity) {
    prevIdentity.current = identity;
    settledCount.current = null;
    if (freshFrom !== null) setFreshFrom(null);
  }
  const wasFetching = useRef(false);
  useEffect(() => {
    if (isFetching && !wasFetching.current) setFreshFrom(settledCount.current);
    if (!isFetching && wasFetching.current) settledCount.current = data?.events.length ?? 0;
    wasFetching.current = isFetching;
  }, [isFetching, data]);
  // Drop the marker once the 900ms arrive animation is done.
  useEffect(() => {
    if (isFetching || freshFrom === null) return;
    const t = setTimeout(() => setFreshFrom(null), 1500);
    return () => clearTimeout(t);
  }, [isFetching, freshFrom]);
  return freshFrom;
}

function SessionContent({
  sessionId,
  summary,
  events,
  streamError,
  streaming,
  freshFrom,
  zeroCostMode,
  onRetry,
}: {
  sessionId: string;
  summary: SessionSummaryFrame;
  events: readonly SessionEventFrame[];
  streamError: string | null;
  streaming: boolean;
  freshFrom: number | null;
  zeroCostMode: boolean;
  onRetry: () => void;
}): React.ReactElement {
  const built = useRef<{ events: readonly SessionEventFrame[]; requests: SessionRequest[] }>({
    events: [],
    requests: [],
  });
  const requests = useMemo(() => {
    const next = sessionRequests(events, built.current);
    built.current = { events, requests: next };
    return next;
  }, [events]);

  // The chosen Request opens in the list and rings its dot. A choice on the
  // chart also brings its row into view.
  const [chosen, setChosen] = useState<number | null>(null);
  const pick = useCallback((index: number) => {
    setChosen(index);
    requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`.sd-rq[data-request="${index}"]`);
      const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      row?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
    });
  }, []);

  // In the `display` cost mode a session whose logs stored no cost reads
  // $0.00 throughout; the note says why and where to price it.
  const allZeroCost = zeroCostMode && requests.length > 0 && requests.every((r) => r.cost === 0);
  const filteredOut = summary.eventCount === 0;

  return (
    <div className="sd">
      <section className="panel sd-c sd-lead" aria-label="Cost">
        <div className="sd-leadrow">
          <div className="sd-figblock">
            <h2>Cost</h2>
            <span className="sd-fig num">
              {formatCost(summary.totalCost)}
              <UnpricedChip models={summary.modelBreakdowns.map((b) => b.modelName)} />
            </span>
          </div>
          <Facts sessionId={sessionId} summary={summary} requests={requests} />
        </div>
        {allZeroCost ? <ZeroCostNote /> : null}
        {requests.length > 0 ? (
          <>
            <SessionBuildUp requests={requests} chosen={chosen} onPick={pick} />
            <ModelKey requests={requests} />
          </>
        ) : null}
      </section>

      <section className="panel sd-c sd-reqbox" aria-label="Requests">
        <div className="sd-rhead">
          <h2>
            Requests <em className="num">{summary.eventCount.toLocaleString("en-US")}</em>
          </h2>
          {streaming && requests.length < summary.eventCount ? (
            <small className="num">
              Loading {requests.length.toLocaleString("en-US")} of{" "}
              {summary.eventCount.toLocaleString("en-US")}
            </small>
          ) : requests.length > 0 ? (
            <small>Choose one for its tokens</small>
          ) : null}
          <span className={cn("stream-bar", !streaming && "done")} aria-hidden>
            <i />
          </span>
        </div>
        {streamError !== null ? (
          <StateLine
            tone="warn"
            title="The session stopped loading early"
            reason={<span className="num">Its list may be short. {streamError}</span>}
            action={<TryAgain onClick={onRetry} />}
          />
        ) : null}
        {filteredOut ? (
          // Only while a re-stream is on its way: a settled empty stream is
          // MissingSession's page.
          <StateNone>Loading…</StateNone>
        ) : (
          <SessionRequestList
            requests={requests}
            chosen={chosen}
            onChoose={setChosen}
            freshFrom={freshFrom}
          />
        )}
      </section>
    </div>
  );
}

// The facts beside the figure: Requests, Tokens, Took and Started from the
// stream; Project, Machine and Organization from the session's row and summary.
function Facts({
  sessionId,
  summary,
  requests,
}: {
  sessionId: string;
  summary: SessionSummaryFrame;
  requests: readonly SessionRequest[];
}): React.ReactElement {
  const display = useTimeDisplay();
  const now = useNowTick(NOW_TICK_MS);
  const row = useSessionRow(sessionId);
  const projectIndex = useProjectAxis().index;
  const machineAxis = useMachineAxis();
  const labels = useOrganizationLabels();
  const first = requests[0]?.at ?? NaN;
  const last = requests.at(-1)?.at ?? NaN;
  // The session's row names its Organization, not its Account: the wire
  // carries no Account for a session (ADR-0167's consequence names one).
  const organization =
    row?.organizationUuid === undefined ? undefined : labels.get(row.organizationUuid);
  return (
    <div className="sd-facts">
      <Fact title="Requests">{summary.eventCount.toLocaleString("en-US")}</Fact>
      <Fact title="Tokens">{abbreviate(summary.totalTokens)}</Fact>
      <Fact title="Took">
        {Number.isNaN(first) || Number.isNaN(last) ? "—" : formatTook(last - first)}
      </Fact>
      <Fact title="Started">{Number.isNaN(first) ? "—" : startedText(first, display, now)}</Fact>
      {row ? (
        <Fact title="Project">
          <Link
            className="sd-plain"
            to={`/projects?${withSelectedParam(new URLSearchParams(), parentProjectSlug(row.projectPath)).toString()}`}
            title={row.path}
          >
            {sessionProjectName(row, projectIndex)}
          </Link>
        </Fact>
      ) : null}
      {machineAxis.enabled && summary.machines.length > 0 ? (
        <Fact title={summary.machines.length > 1 ? "Machines" : "Machine"}>
          <Machines ids={summary.machines} machineAxis={machineAxis} />
        </Fact>
      ) : null}
      {organization !== undefined ? <Fact title="Organization">{organization}</Fact> : null}
    </div>
  );
}

function Machines({
  ids,
  machineAxis,
}: {
  ids: readonly string[];
  machineAxis: MachineAxis;
}): React.ReactElement {
  return (
    <span className="sd-machines">
      {foldMachineIdList([...ids], machineAxis.directory).map((mid) => (
        <MachineChip key={mid} id={mid} machineAxis={machineAxis} />
      ))}
    </span>
  );
}

function Fact({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="sd-fact">
      <small>{title}</small>
      <b>{children}</b>
    </div>
  );
}

// Under the chart: each model's cost and its count of Requests.
function ModelKey({ requests }: { requests: readonly SessionRequest[] }): React.ReactElement {
  const shares = useMemo(() => modelShares(requests), [requests]);
  return (
    <div className="sd-keys">
      {shares.map((s) => (
        <span key={s.family}>
          <i className="sd-sq" style={{ background: familyColor(s.family) }} />
          {s.family}
          <b className="num">{formatCost(s.cost)}</b>
          <em className="num">
            {s.count.toLocaleString("en-US")} {s.count === 1 ? "request" : "requests"}
          </em>
        </span>
      ))}
    </div>
  );
}

// While the summary frame is on its way: both Containers, each with a quiet
// line where its content will be, so the page keeps its shape.
function Loading(): React.ReactElement {
  return (
    <div className="sd" aria-busy="true">
      <section className="panel sd-c sd-lead" aria-label="Cost">
        <div className="sd-figblock">
          <h2>Cost</h2>
          <StateNone>Loading the session…</StateNone>
        </div>
      </section>
      <section className="panel sd-c sd-reqbox" aria-label="Requests">
        <div className="sd-rhead">
          <h2>Requests</h2>
        </div>
      </section>
    </div>
  );
}

// A settled stream with no Requests has three causes, each a page for
// something that is not there (ADR-0166 §10, #798): a title, one sentence and
// one button, with no Container. With a Model or Machine filter on, the
// session has Requests that don't match. Under the Scope alone, its
// Memberships may all be outside it, so the page offers the finder's view of
// every Membership with no filter. Only that view can say the session is not
// on this machine: an unknown id, a session forgotten in Storage and one an
// Excluded organization keeps out all stream nothing.
function MissingSession({
  sessionId,
  filtered,
  unfiltered,
}: {
  sessionId: string;
  filtered: boolean;
  unfiltered: boolean;
}): React.ReactElement {
  const setModels = useFilters((s) => s.setModels);
  const setMachines = useFilters((s) => s.setMachines);
  return filtered ? (
    <StateMissing
      title="No requests match the current filters"
      action={
        <button
          type="button"
          className="chip"
          onClick={() => {
            setModels([]);
            setMachines([]);
          }}
        >
          Clear filters
        </button>
      }
    >
      Session <span className="num break-all">{sessionId}</span> has requests, but none match the
      model or machine filters in Filters. Clear them to see the whole session.
    </StateMissing>
  ) : !unfiltered ? (
    <StateMissing
      title="No requests in this view"
      action={
        <Link to={finderSessionPath(sessionId)} className="chip">
          Show every Membership
        </Link>
      }
    >
      Session <span className="num break-all">{sessionId}</span> has no requests in the Memberships
      Filters shows. Look at it across every Membership to see whether it is on this machine.
    </StateMissing>
  ) : (
    <StateMissing
      title="Session not found"
      action={
        <Link to="/live" className="chip">
          Back to Live
        </Link>
      }
    >
      No session has the id <span className="num break-all">{sessionId}</span>. It may have been
      forgotten in Settings › Storage, or belong to an Organization this machine excludes.
    </StateMissing>
  );
}
