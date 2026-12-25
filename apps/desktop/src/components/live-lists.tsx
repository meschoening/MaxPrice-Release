import { Link } from "react-router-dom";
import {
  ANTHROPIC_PROVIDER,
  familyProvider,
  providerOf,
  type ModelFamily,
  type Provider,
  deriveProjectName,
  deriveProjectPath,
  formatCalendarDay,
  formatCost,
  MODEL_COLORS,
  type IdentityIndex,
  type ProjectRow,
  sessionProjectName,
  type SessionRow,
} from "@maxprice/shared";
import { useFilters, type ListTab } from "@/state/filters";
import { useFlipList } from "@/state/use-flip-list";
import {
  familyShares,
  LIST_ROWS,
  LIST_ROWS_WIDE,
  type ModelRow,
  type ModelShare,
} from "@/lib/live-lists";
import { cn } from "@/lib/utils";
import { ProviderMark } from "./provider-mark";

const TAB_NAMES: Record<ListTab, string> = {
  sessions: "Sessions",
  projects: "Projects",
  models: "Models",
};

export type LiveListsProps = {
  sessions: readonly SessionRow[];
  projects: readonly ProjectRow[];
  models: readonly ModelRow[];
  // Names each session's project as the Projects tab does.
  identity: IdentityIndex;
  // The period after a noun, "today" / "this week" (ADR-0159 §2).
  phrase: string;
  // The three-column Arrangement: nine rows, and Models as a second list.
  wide: boolean;
  tz: string | undefined;
  nowMs: number;
  // The Scope spans both Providers: each row leads with its Provider's mark,
  // a project's with each Provider's that worked in it (#801, ADR-0168 §6).
  marks?: boolean;
};

// Live's lists (ADR-0165 §5): one list with tabs, `Where it went` and its
// period, Sessions, Projects and Models, and a link to Projects. Five rows
// show; in the three-column Arrangement nine, Models becomes a second list
// under the first, and its tab goes.
export function LiveLists(props: LiveListsProps): React.ReactElement {
  const { wide, phrase } = props;
  const chosen = useFilters((s) => s.listTab);
  const setTab = useFilters((s) => s.setListTab);
  const tabs: ListTab[] = wide ? ["sessions", "projects"] : ["sessions", "projects", "models"];
  // A remembered Models tab reads Sessions while Models is its own list.
  const tab = tabs.includes(chosen) ? chosen : "sessions";
  const count = wide ? LIST_ROWS_WIDE : LIST_ROWS;
  return (
    <div className="live-rail">
      <section className="panel live-went" aria-label="Where it went">
        <div className="live-head">
          <h2>Where it went {phrase}</h2>
          <Link to="/projects" className="live-link">
            All projects
          </Link>
        </div>
        <div className="live-tabs" role="tablist" aria-label="Where it went">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={t === tab}
              className={cn(t === tab && "active")}
              onClick={() => setTab(t)}
            >
              {TAB_NAMES[t]}
            </button>
          ))}
        </div>
        <ListBody {...props} kind={tab} count={count} />
      </section>
      {wide ? (
        <section className="panel live-went" aria-label="Models">
          <div className="live-head">
            <h2>Models {phrase}</h2>
          </div>
          <ListBody {...props} kind="models" count={count} />
        </section>
      ) : null}
    </div>
  );
}

export function ListBody({
  kind,
  count,
  sessions,
  projects,
  models,
  identity,
  phrase,
  tz,
  nowMs,
  marks = false,
}: LiveListsProps & { kind: ListTab; count: number }): React.ReactElement {
  // FLIP glides (motion contract, ADR-0088): keyed rows slide to their new
  // slot when the cost order changes; the dep is the order itself.
  const keys =
    kind === "sessions"
      ? sessions.slice(0, count).map(sessionRowKey)
      : kind === "projects"
        ? projects.slice(0, count).map((p) => p.slug)
        : models.slice(0, count).map((m) => m.family);
  const flip = useFlipList(keys.join("|"));
  if (keys.length === 0) {
    return (
      <p className="live-note live-empty">
        No {TAB_NAMES[kind].toLowerCase()} {phrase}.
      </p>
    );
  }
  if (kind === "sessions") {
    const top = sessions[0]?.totalCost ?? 0;
    return (
      <div className="live-rows">
        {sessions.slice(0, count).map((s) => (
          <Link
            key={sessionRowKey(s)}
            ref={flip(sessionRowKey(s))}
            to={`/sessions/${encodeURIComponent(s.sessionId)}`}
            className="live-rw"
          >
            <RowName marks={marks ? [providerOf(s)] : null}>
              <b>{sessionProjectName(s, identity)}</b>
              <small className="mono">{s.sessionId.slice(0, 8)}</small>
            </RowName>
            <Bar frac={top > 0 ? s.totalCost / top : 0} parts={familyShares(s.modelBreakdowns)} />
            <b className="live-am num">{formatCost(s.totalCost)}</b>
            <small className="live-wh">{formatCalendarDay(s.lastActivity, tz, nowMs)}</small>
          </Link>
        ))}
      </div>
    );
  }
  if (kind === "projects") {
    const top = projects[0]?.costRange ?? 0;
    return (
      <div className="live-rows">
        {projects.slice(0, count).map((p) => (
          <Link key={p.slug} ref={flip(p.slug)} to="/projects" className="live-rw">
            <RowName marks={marks ? (p.providers ?? [ANTHROPIC_PROVIDER]) : null} wide>
              <b>{deriveProjectName(p.path)}</b>
              <small className="mono">{deriveProjectPath(p.path)}</small>
            </RowName>
            <Bar frac={top > 0 ? p.costRange / top : 0} parts={familyShares(p.modelBreakdowns)} />
            <b className="live-am num">{formatCost(p.costRange)}</b>
            <small className="live-wh num">
              {p.sessions} session{p.sessions === 1 ? "" : "s"}
            </small>
          </Link>
        ))}
      </div>
    );
  }
  const top = models[0]?.usd ?? 0;
  return (
    <div className="live-rows">
      {models.slice(0, count).map((m) => (
        <div key={m.family} ref={flip(m.family)} className="live-rw">
          <RowName marks={marks ? familyMarks(m.family) : null}>
            <b>{m.label}</b>
          </RowName>
          <Bar
            frac={top > 0 ? m.usd / top : 0}
            parts={[{ family: m.family, usd: m.usd, color: MODEL_COLORS[m.family] }]}
          />
          <b className="live-am num">{formatCost(m.usd)}</b>
          <small className="live-wh num">{Math.round(m.share * 100)}%</small>
        </div>
      ))}
    </div>
  );
}

// A bar as long as the row's share of the largest, coloured by its models.
function Bar({ frac, parts }: { frac: number; parts: readonly ModelShare[] }): React.ReactElement {
  const sum = parts.reduce((s, p) => s + p.usd, 0);
  const title = parts.map((p) => `${p.family} ${Math.round((p.usd / sum) * 100)}%`).join(", ");
  return (
    <span className="live-bar" title={title} aria-hidden>
      <span style={{ width: `${Math.max(2, frac * 100)}%` }}>
        {parts.map((p) => (
          <i key={p.family} style={{ flexGrow: sum > 0 ? p.usd / sum : 1, background: p.color }} />
        ))}
      </span>
    </span>
  );
}

// A session's row key: its Provider and id, since a Codex session and a Claude
// one may share an id (ADR-0158 §2).
function sessionRowKey(s: SessionRow): string {
  return `${providerOf(s)}:${s.sessionId}`;
}

// A family's mark: its Provider's, none for `Other models`.
function familyMarks(family: ModelFamily): Provider[] {
  const provider = familyProvider(family);
  return provider === null ? [] : [provider];
}

// A row's name, led by its Provider marks while the Scope spans both
// (`marks` null: none). `wide` keeps a project's one or two marks in one
// width, so its name lines up with its neighbours'.
export function RowName({
  marks,
  wide = false,
  children,
}: {
  marks: readonly Provider[] | null;
  wide?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  if (marks === null) return <span className="live-rn">{children}</span>;
  return (
    <span className="live-rn marked">
      <span className={cn("row-marks", wide && "wide")}>
        {marks.map((p) => (
          <ProviderMark key={p} provider={p} />
        ))}
      </span>
      <span>{children}</span>
    </span>
  );
}
