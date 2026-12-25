import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  GitMerge,
  Search,
  X,
} from "lucide-react";
import {
  abbreviate,
  aggregateProjectsRange,
  corpusExtent,
  deriveProjectName,
  deriveProjectPath,
  expandProjectFilter,
  foldMachineIdList,
  foldProjectRows,
  formatCalendarDay,
  formatCost,
  MODEL_COLORS,
  MODEL_FAMILIES,
  machineName,
  modelFamily,
  parentProjectSlug,
  projectOrganizationsCell,
  ymdShift,
  type DailyRow,
  type ModelBreakdown,
  type ModelFamily,
  type ProjectAnchorSnapshot,
  type ProjectRow,
  type SessionRow,
  ANTHROPIC_PROVIDER,
  providerOf,
  type Provider,
  pickScope,
} from "@maxprice/shared";
import { useFilters } from "@/state/filters";
import { useScopeMemberships } from "@/state/use-scope-memberships";
import { spansProviders } from "@/lib/provider-scope-view";
import { ProviderMark } from "@/components/provider-mark";
import { useSettings, useTimeDisplay } from "@/state/use-settings";
import { useScope } from "@/state/use-scope";
import { useAllMembershipsScope } from "@/state/use-all-memberships-scope";
import { useOrganizationLabels } from "@/state/use-organizations";
import { useProjects } from "@/state/use-projects";
import { useSessions } from "@/state/use-sessions";
import { useRailReportInput } from "@/state/use-rail-report";
import { useMachineAxis, type MachineAxis } from "@/state/use-machine-axis";
import { useProjectAxis } from "@/state/use-project-axis";
import { useCorpusEmpty } from "@/state/use-corpus-empty";
import { useDaily } from "@/state/use-daily";
import { useWeekWindow } from "@/state/use-week";
import { useProjectTrends } from "@/state/use-project-trends";
import { useEscapeToDeselect } from "@/state/use-escape-deselect";
import { densifyDays } from "@/lib/daily-rows";
import { rangePeriod } from "@/lib/page-period";
import { DATE_RANGE_PRESETS, DATE_RANGE_WORDS, dateRangeDates } from "@/lib/date-range-words";
import { foldTrend, trendHeading } from "@/lib/project-trend";
import {
  DEFAULT_PROJECT_SORT,
  folderRowId,
  nextProjectSort,
  projectListView,
  type ProjectSort,
  type ProjectSortKey,
} from "@/lib/projects-list";
import {
  selectedIdFromParams,
  withoutSelectedParam,
  withSelectedParam,
} from "@/lib/session-selection";
import { indexSessionsBySlug, sessionsOfSlugs, TOP_SESSIONS } from "@/lib/project-sessions";
import { sessionTag } from "@/lib/session-assignment";
import { daysSince, STALE_DAYS } from "@/lib/list-format";
import { showToast } from "@/lib/toast";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { StateLine, StateNone, TryAgain } from "@/components/state-lines";
import { UnpricedChip } from "@/components/unpriced-chip";
import { SessionTag } from "@/components/session-attribution";
import { ProjectMergeDialog } from "@/components/project-merge-dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useModelFilter } from "@/state/use-model-filter";

// Projects (ADR-0167 §1–§7): the Date range and Merges in the page's header,
// the list of projects in one Container and the panel beside it in another.
// The panel describes the chosen row, a project or one of its folders, and
// all projects' totals while nothing is chosen. Under 860px of content the
// list stands alone, and a chosen row's panel takes its place, with a back
// control to the list (ADR-0167 §1 as #872 amends it). Every figure answers
// the Date range (ADR-0068) but the panel's chart, which is always the last
// 30 days.

const snapshotOf = (row: ProjectRow): ProjectAnchorSnapshot => ({
  anchor: row.slug,
  path: row.path,
  name: deriveProjectName(row.path),
});

// The `?open=` param: the projects whose folders the reader opened, so Back
// from a session returns to the list as it was, like `?selected=`.
const OPEN_PARAM = "open";

// The panel chart's window: the last 30 days, whatever the Date range.
const PANEL_DAYS_BACK = -29;

function isStale(row: ProjectRow, tz: string | undefined): boolean {
  const d = daysSince(row.lastActivity, tz);
  return d !== null && d >= STALE_DAYS;
}

// The chosen row: a project with every directory it folds, or one folder.
type Chosen = { row: ProjectRow; folder: boolean; slugs: string[] };

export function ProjectsPage(): React.ReactElement {
  const navigate = useNavigate();
  const dateRange = useFilters((s) => s.dateRange);
  const setProjects = useFilters((s) => s.setProjects);
  const models = useModelFilter();
  const { data: settings } = useSettings();
  const display = useTimeDisplay();
  const costMode = settings?.costMode ?? "auto";
  const tz = settings?.timezone;
  const week = useWeekWindow();
  const { spansOrganizations: isAll, multi } = useScope();
  // While the Scope spans both Providers each project and session leads with
  // its Provider marks (#801, ADR-0168 §6).
  const marks = spansProviders(useScopeMemberships().memberships);
  const labels = useOrganizationLabels();
  const projectAxis = useProjectAxis();
  const machineAxis = useMachineAxis();
  const [searchParams, setSearchParams] = useSearchParams();

  // The list, the trends and the sessions send one input, so the session ids
  // the search matches and the panel lists answer the question the list does.
  const input = useRailReportInput();
  const query = useProjects(input);
  const sessionsQuery = useSessions(input);
  const sessionsBySlug = useMemo(
    () => indexSessionsBySlug(sessionsQuery.data?.sessions ?? []),
    [sessionsQuery.data],
  );

  // Merging is offered from every project of all time under every tracked
  // Membership, whatever the page shows: a dead checkout stays a merge source.
  const mergeScope = useAllMembershipsScope();
  const allTimeQuery = useProjects({
    mode: costMode,
    tz,
    ...mergeScope,
    projects: [],
    models: [],
    machines: [],
  });
  const allTimeGroups = useMemo(
    () => foldProjectRows(allTimeQuery.data?.projects ?? [], projectAxis.index),
    [allTimeQuery.data, projectAxis.index],
  );
  const mergeCatalog = useMemo(() => allTimeGroups.map((g) => snapshotOf(g.row)), [allTimeGroups]);
  // The merge dialog's footer counts the source's sessions over its whole
  // history: this report is all time, every Membership, no filter (#798).
  const mergeSessions = useMemo(
    () => new Map(allTimeGroups.map((g) => [projectAxis.index.keyOf(g.row.slug), g.row.sessions])),
    [allTimeGroups, projectAxis.index],
  );
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeSource, setMergeSource] = useState<ProjectAnchorSnapshot | null>(null);
  const openMerge = (source: ProjectAnchorSnapshot | null): void => {
    setMergeSource(source);
    setMergeOpen(true);
  };

  // Worktrees fold into their repository (ADR-0061) and checkouts sharing a
  // Repo identity into one project (ADR-0062) before anything reads the rows.
  const groups = useMemo(
    () => foldProjectRows(query.data?.projects ?? [], projectAxis.index),
    [query.data, projectAxis.index],
  );
  const rows = useMemo(() => groups.map((g) => g.row), [groups]);
  const today = ymdShift(0, tz);
  const extentSince = useMemo(
    () => corpusExtent(query.data?.projects ?? [], today)?.since,
    [query.data, today],
  );
  const { firstDay, trends } = useProjectTrends(dateRange, input, today, extentSince);
  const heading = trendHeading({
    range: dateRange,
    firstDay,
    today,
    timeFormat: display.timeFormat,
  });

  // Every line's chosen-row shape, by its id: a project with all its
  // directories, a folder with its own. `aliases` takes any member's parent
  // slug to its project's id: a project folded by Repo identity or a merge
  // carries one member's slug, and Session detail links by the session's own
  // checkout (`parentProjectSlug`), whichever member that is.
  const { byId, aliases } = useMemo(() => {
    const m = new Map<string, Chosen>();
    const a = new Map<string, string>();
    for (const g of groups) {
      m.set(g.row.slug, { row: g.row, folder: false, slugs: g.members.map((mem) => mem.slug) });
      for (const mem of g.members) {
        m.set(folderRowId(mem.slug), { row: mem, folder: true, slugs: [mem.slug] });
        a.set(parentProjectSlug(mem.slug), g.row.slug);
      }
    }
    return { byId: m, aliases: a };
  }, [groups]);
  const resolveId = useCallback(
    (id: string | undefined): string | undefined =>
      id === undefined || byId.has(id) ? id : aliases.get(id),
    [byId, aliases],
  );

  // The chosen row lives in `?selected=`, written with `replace`, so opening a
  // session (a push) and its Back return here with it chosen. An id no line
  // carries, a stale link or a range that dropped it, reads as nothing chosen.
  const selectedId = resolveId(selectedIdFromParams(searchParams));
  const chosen = selectedId === undefined ? undefined : byId.get(selectedId);
  const updateSelected = useCallback(
    (next: (current: string | undefined) => string | undefined) =>
      setSearchParams(
        (prev) => {
          const id = next(selectedIdFromParams(prev));
          return id === undefined ? withoutSelectedParam(prev) : withSelectedParam(prev, id);
        },
        { replace: true },
      ),
    [setSearchParams],
  );
  const choose = (id: string): void =>
    updateSelected((cur) => (resolveId(cur) === id ? undefined : id));
  const clear = useCallback(() => updateSelected(() => undefined), [updateSelected]);
  useEscapeToDeselect(clear);

  // Under 860px the panel takes the list's place (CSS hides the list while a
  // row is chosen), so choosing a row far down the list opens the panel at the
  // page's top, focus on its back control, and going back returns to the row
  // the reader left, focused.
  const listRef = useRef<HTMLElement>(null);
  const tookOver = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list === null) return;
    if (selectedId !== undefined) {
      if (list.offsetParent !== null) return;
      tookOver.current = selectedId;
      list.closest("main")?.scrollTo({ top: 0 });
      list.parentElement
        ?.querySelector<HTMLElement>(".projects-back")
        ?.focus({ preventScroll: true });
      return;
    }
    const left = tookOver.current;
    tookOver.current = undefined;
    if (left === undefined) return;
    const row = list.querySelector<HTMLElement>(`[data-row="${CSS.escape(left)}"]`);
    row?.scrollIntoView({ block: "center" });
    row?.focus({ preventScroll: true });
  }, [selectedId]);

  const opened = useMemo(() => new Set(searchParams.getAll(OPEN_PARAM)), [searchParams]);
  const setOpened = (id: string, on: boolean): void =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        const now = new Set(prev.getAll(OPEN_PARAM));
        if (on) now.add(id);
        else now.delete(id);
        next.delete(OPEN_PARAM);
        for (const v of now) next.append(OPEN_PARAM, v);
        return next;
      },
      { replace: true },
    );

  const [sort, setSort] = useState<ProjectSort>(DEFAULT_PROJECT_SORT);
  const [search, setSearch] = useState("");
  // The projects closed by hand while the search held them open; a new search
  // starts with none.
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const view = useMemo(
    () => projectListView({ groups, sort, search, opened, closed, sessionsBySlug }),
    [groups, sort, search, opened, closed, sessionsBySlug],
  );
  const toggleFolders = (id: string, open: boolean): void => {
    if (open) {
      if (opened.has(id)) setOpened(id, false);
      if (search.trim() !== "") setClosed((c) => new Set(c).add(id));
    } else {
      if (closed.has(id)) setClosed((c) => new Set([...c].filter((x) => x !== id)));
      setOpened(id, true);
    }
  };

  // Open in Live sets the Project filter to the row's project, by its parent
  // slug: the filter's values are parent slugs (ADR-0061), so Open in Live
  // from a folder scopes Live to the project that owns it.
  const openInLive = (slug: string): void => {
    setProjects([parentProjectSlug(slug)]);
    void navigate("/live");
  };

  // The engine holds no usage at all: the page keeps its shape and the list's
  // empty line says so (ADR-0166 §9: no page swaps itself for a card).
  const corpusEmpty = useCorpusEmpty();

  const period = rangePeriod(dateRange, tz, week);
  const dates = dateRangeDates({
    range: dateRange,
    since: input.since,
    today,
    extentSince,
    week,
    display,
  });
  // The merges in force, a conflicting one included; an undone merge's
  // record is not one.
  const merges = projectAxis.index.mergeEntries.filter((e) => e.status !== "unmerged").length;

  return (
    <div className="projects" data-chosen={chosen === undefined ? "0" : "1"}>
      <div className="projects-head">
        <DateRangeSegments />
        {dates === "" ? null : <span className="projects-dates">{dates}</span>}
        <span className="grow" />
        <button
          type="button"
          className="chip ghost-btn projects-merges"
          onClick={() => openMerge(null)}
          title="Merges"
        >
          <GitMerge aria-hidden />
          <span className="lbl">Merges</span>
          {merges > 0 ? <em>{merges}</em> : null}
        </button>
      </div>

      {projectAxis.index.conflicts.length > 0 ? (
        <StateLine
          tone="warn"
          title="A project merge conflicts with another"
          reason="The newer one is ignored until you resolve it."
          action={
            <button type="button" className="chip" onClick={() => openMerge(null)}>
              Review merges
            </button>
          }
        />
      ) : null}

      <div className="projects-body">
        <section ref={listRef} className="panel projects-list" aria-label="Projects">
          <div className="projects-lhead">
            <h2>Projects {query.data === undefined ? null : <em>{view.count}</em>}</h2>
            <span className="grow" />
            <label className="projects-search">
              <Search aria-hidden />
              <input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setClosed(new Set());
                }}
                placeholder="Search projects or session ids"
                aria-label="Search projects or session ids"
              />
              {search === "" ? null : (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearch("");
                    setClosed(new Set());
                  }}
                >
                  <X aria-hidden />
                </button>
              )}
            </label>
          </div>

          <div className="projects-row projects-heads" role="row">
            <span />
            <SortHead sort={sort} onSort={setSort} k="name">
              Project
            </SortHead>
            <span className="tr" role="columnheader" aria-label="Trend" title={heading.tooltip}>
              <span aria-hidden>{heading.start}</span>
              <span aria-hidden>{heading.end}</span>
            </span>
            <SortHead sort={sort} onSort={setSort} k="cost" num>
              Cost
            </SortHead>
            <SortHead sort={sort} onSort={setSort} k="last" num>
              Last active
            </SortHead>
          </div>

          <div className="projects-rows">
            {query.isPending ? (
              <StateNone>Loading…</StateNone>
            ) : query.isError && rows.length === 0 ? (
              <StateLine
                tone="bad"
                title="Couldn’t load projects"
                reason={(query.error as Error | null)?.message ?? "The request failed."}
                action={<TryAgain onClick={() => void query.refetch()} />}
              />
            ) : view.lines.length === 0 ? (
              <StateNone>
                {search.trim() !== ""
                  ? dateRange === "all"
                    ? `Nothing matches “${search.trim()}”.`
                    : `Nothing ${period.phrase} matches “${search.trim()}”. Find searches all time.`
                  : corpusEmpty
                    ? "No Claude usage data yet"
                    : `No projects ${period.phrase}.`}
              </StateNone>
            ) : (
              view.lines.map((line) =>
                line.kind === "project" ? (
                  <Fragment key={line.id}>
                    <ProjectLine
                      id={line.id}
                      row={line.group.row}
                      trend={
                        trends === undefined
                          ? undefined
                          : foldTrend(
                              trends.bySlug,
                              line.group.members.map((m) => m.slug),
                              trends.length,
                            )
                      }
                      chosen={selectedId === line.id}
                      stale={isStale(line.group.row, tz)}
                      folders={line.folders}
                      open={line.open}
                      onToggle={() => toggleFolders(line.id, line.open)}
                      onChoose={() => choose(line.id)}
                      tz={tz}
                      marks={marks}
                    />
                    {line.sessions.length > 0 ? (
                      <div className="projects-match">
                        <small>
                          {line.sessions.length === 1
                            ? "A session id matches"
                            : `${line.sessions.length} session ids match`}
                        </small>
                        <SessionRows
                          sessions={line.sessions}
                          marks={marks}
                          multi={multi}
                          labels={labels}
                          tz={tz}
                        />
                      </div>
                    ) : null}
                  </Fragment>
                ) : (
                  <ProjectLine
                    key={line.id}
                    id={line.id}
                    row={line.row}
                    trend={
                      trends === undefined
                        ? undefined
                        : foldTrend(trends.bySlug, [line.row.slug], trends.length)
                    }
                    chosen={selectedId === line.id}
                    stale={isStale(line.row, tz)}
                    folder
                    manual={projectAxis.index.isManualSource(parentProjectSlug(line.row.slug))}
                    onChoose={() => choose(line.id)}
                    tz={tz}
                    marks={marks}
                  />
                ),
              )
            )}
          </div>
        </section>

        <aside
          className="panel projects-panel thin-scroll"
          aria-label={chosen === undefined ? "All projects" : deriveProjectName(chosen.row.path)}
        >
          {chosen === undefined ? (
            <AllPanel
              state={
                query.isPending
                  ? "loading"
                  : query.isError && rows.length === 0
                    ? "failed"
                    : "ready"
              }
              rows={rows}
              machineAxis={machineAxis}
              label={period.label}
              input={input}
              tz={tz}
              filterProjects={projectAxis.projectParams}
              filterModels={models}
            />
          ) : (
            <ChosenPanel
              key={selectedId}
              chosen={chosen}
              label={period.label}
              input={input}
              tz={tz}
              filterProjects={
                chosen.folder
                  ? [chosen.row.slug]
                  : expandProjectFilter([chosen.row.slug], projectAxis.index)
              }
              filterModels={models}
              sessions={
                sessionsQuery.data === undefined
                  ? undefined
                  : sessionsOfSlugs(sessionsBySlug, chosen.slugs)
              }
              sessionsFailed={sessionsQuery.isError}
              onRetrySessions={() => void sessionsQuery.refetch()}
              machineAxis={machineAxis}
              isAll={isAll}
              multi={multi}
              marks={marks}
              labels={labels}
              manual={
                chosen.folder &&
                projectAxis.index.isManualSource(parentProjectSlug(chosen.row.slug))
              }
              onClose={clear}
              onOpenInLive={() => openInLive(chosen.row.slug)}
              onMerge={chosen.folder ? null : () => openMerge(snapshotOf(chosen.row))}
            />
          )}
        </aside>
      </div>

      {mergeOpen ? (
        // From a project's menu it opens on Merge from that project; from
        // Merges (no source) on its Merged tab alone (ADR-0166 §3, ADR-0167 §7).
        <ProjectMergeDialog
          source={mergeSource}
          catalog={mergeCatalog}
          sessionsByKey={mergeSessions}
          identity={projectAxis.index}
          onClose={() => setMergeOpen(false)}
          onMerged={(target) => updateSelected(() => target.anchor)}
        />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- the header

// Projects' own Date range (ADR-0159 §3, ADR-0167 §2): five segments, whose
// words shorten under 860px of content.
function DateRangeSegments(): React.ReactElement {
  const dateRange = useFilters((s) => s.dateRange);
  const setDateRange = useFilters((s) => s.setDateRange);
  return (
    <div className="seg projects-range" role="group" aria-label="Date range">
      {DATE_RANGE_PRESETS.map((p) => (
        <button
          key={p}
          type="button"
          aria-label={DATE_RANGE_WORDS[p].long}
          onClick={() => setDateRange(p)}
          className={cn(p === dateRange && "active")}
          aria-pressed={p === dateRange}
        >
          <span className="long">{DATE_RANGE_WORDS[p].long}</span>
          <span className="short" aria-hidden>
            {DATE_RANGE_WORDS[p].short}
          </span>
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- the list

function SortHead({
  sort,
  onSort,
  k,
  num,
  children,
}: {
  sort: ProjectSort;
  onSort: (s: ProjectSort) => void;
  k: ProjectSortKey;
  num?: boolean;
  children: ReactNode;
}): React.ReactElement {
  const on = sort.key === k;
  return (
    <button
      type="button"
      className={cn(num && "n", on && "on")}
      aria-sort={on ? (sort.dir === "desc" ? "descending" : "ascending") : undefined}
      onClick={() => onSort(nextProjectSort(sort, k))}
    >
      {children}
      {on ? sort.dir === "desc" ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden /> : null}
    </button>
  );
}

// A row's trend: a line in the accent colour, scaled to its own largest
// point, over the Date range's steps. A single step draws a level line.
function TrendLine({ values }: { values: readonly number[] | undefined }): React.ReactElement {
  if (values === undefined || values.length === 0) return <span className="tr" />;
  const max = Math.max(...values, 0);
  const n = values.length;
  const y = (v: number): string => (max === 0 ? "22" : (22 - (v / max) * 20).toFixed(1));
  const pts =
    n === 1
      ? `0,${y(values[0] ?? 0)} 100,${y(values[0] ?? 0)}`
      : values.map((v, i) => `${((i / (n - 1)) * 100).toFixed(2)},${y(v)}`).join(" ");
  return (
    <span className="tr">
      <svg className="projects-spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden>
        <polyline
          points={pts}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </span>
  );
}

function ProjectLine({
  id,
  row,
  trend,
  chosen,
  stale,
  folder,
  folders,
  open,
  manual,
  onToggle,
  onChoose,
  tz,
  marks = false,
}: {
  // The line's id (`?selected=`'s value), which the way back from the panel
  // scrolls to.
  id: string;
  row: ProjectRow;
  trend: readonly number[] | undefined;
  chosen: boolean;
  stale: boolean;
  folder?: boolean;
  folders?: boolean;
  open?: boolean;
  manual?: boolean;
  onToggle?: () => void;
  onChoose: () => void;
  tz: string | undefined;
  marks?: boolean;
}): React.ReactElement {
  const name = deriveProjectName(row.path);
  return (
    <div
      className={cn("projects-row", folder && "folder", chosen && "cur", stale && "stale")}
      data-row={id}
      role="button"
      tabIndex={0}
      aria-current={chosen || undefined}
      onClick={onChoose}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onChoose();
        }
      }}
    >
      <span className="tw">
        {folders ? (
          <button
            type="button"
            className="projects-twist"
            aria-label={open ? `Hide ${name}'s folders` : `Show ${name}'s folders`}
            aria-expanded={open}
            onClick={(e) => {
              e.stopPropagation();
              onToggle?.();
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {open ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
          </button>
        ) : null}
      </span>
      <span className="nm">
        <b>
          {marks ? <ProviderMarks providers={row.providers ?? [ANTHROPIC_PROVIDER]} /> : null}
          <span className="trunc">{name}</span>
          {manual ? <span className="projects-tag">Merged by hand</span> : null}
        </b>
        <small className="mono">{deriveProjectPath(row.path)}</small>
      </span>
      <TrendLine values={trend} />
      <b className="n am">{formatCost(row.costRange)}</b>
      <span className="n wh">{formatCalendarDay(row.lastActivity, tz, Date.now())}</span>
    </div>
  );
}

function SessionRows({
  sessions,
  multi,
  labels,
  tz,
  marks = false,
}: {
  sessions: readonly SessionRow[];
  multi: boolean;
  labels: ReadonlyMap<string, string>;
  tz: string | undefined;
  marks?: boolean;
}): React.ReactElement {
  const now = Date.now();
  return (
    <ul className="projects-sess">
      {sessions.map((s) => {
        const tag = multi ? sessionTag(s, labels) : null;
        const families = familiesOf(s.modelsUsed);
        return (
          <li key={`${providerOf(s)}:${s.sessionId}`}>
            <Link to={`/sessions/${s.sessionId}`} className="projects-sessrow" title={s.sessionId}>
              <b className="mono sid">
                {marks ? <ProviderMarks providers={[providerOf(s)]} /> : null}
                {s.sessionId.slice(0, 8)}
                {tag === null ? null : <SessionTag tag={tag} />}
              </b>
              <span className="models">
                {families.slice(0, 1).map((f) => (
                  <span key={f}>
                    <i className="projects-sq" style={{ background: MODEL_COLORS[f] }} />
                    {f}
                  </span>
                ))}
                {families.length > 1 ? <span>+{families.length - 1}</span> : null}
              </span>
              <b className="cost">{formatCost(s.totalCost)}</b>
              <span className="when">{formatCalendarDay(s.lastActivity, tz, now)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// A row's Provider marks (ADR-0168 §6).
function ProviderMarks({ providers }: { providers: readonly Provider[] }): React.ReactElement {
  return (
    <span className="row-marks">
      {providers.map((p) => (
        <ProviderMark key={p} provider={p} />
      ))}
    </span>
  );
}

function familiesOf(models: readonly string[]): ModelFamily[] {
  const seen = new Set(models.map(modelFamily));
  return MODEL_FAMILIES.filter((f) => seen.has(f));
}

// ---------------------------------------------------------------- the panel

// How many machines, by name on hover (the machine gate's, ADR-0041 M6).
function MachinesFact({
  ids,
  machineAxis,
}: {
  ids: readonly string[];
  machineAxis: MachineAxis;
}): React.ReactElement {
  return (
    <div
      className="projects-fact"
      title={ids.map((id) => machineName(id, machineAxis.directory)).join(", ")}
    >
      <small>Machines</small>
      <b>{ids.length}</b>
    </div>
  );
}

// YYYYMMDD as YYYY-MM-DD, the form a report's dates take.
function dashed(ymd: string): string {
  return ymd.length === 8 ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6)}` : ymd;
}

function Fact({ title, children }: { title: string; children: ReactNode }): React.ReactElement {
  return (
    <div className="projects-fact">
      <small>{title}</small>
      <b>{children}</b>
    </div>
  );
}

// The panel's chart: the last 30 days by day, each day's bar stacked by model,
// for the chosen row's directories or all projects in view.
function PanelDaily({
  input,
  tz,
  filterProjects,
  filterModels,
}: {
  input: ReturnType<typeof useRailReportInput>;
  tz: string | undefined;
  filterProjects: string[];
  filterModels: string[];
}): React.ReactElement {
  const since = ymdShift(PANEL_DAYS_BACK, tz);
  const until = ymdShift(0, tz);
  // The Scope, the Provider switch's choice included (#888), and the Model
  // filter narrow it; the Machine filter, as before the rebuild, does not.
  const daily = useDaily({
    since,
    until,
    mode: input.mode,
    tz: input.tz,
    ...pickScope(input),
    projects: filterProjects,
    models: filterModels,
  });
  const days = useMemo(
    () => densifyDays(daily.data?.daily ?? [], since, until),
    [daily.data, since, until],
  );
  const max = Math.max(...days.map((d) => d.totalCost), 0);
  return (
    <div className="projects-dchart">
      <small>Last 30 days</small>
      <div
        className={cn("projects-daily", daily.isPending && "loading")}
        role="img"
        aria-label="Cost by day, the last 30 days"
      >
        {days.map((d) => (
          <span key={d.date} className="col" title={`${d.date}: ${formatCost(d.totalCost)}`}>
            {d.totalCost <= 0 ? <i className="zero" /> : null}
            {d.totalCost > 0
              ? familyCosts(d).map(([f, cost]) => (
                  <i
                    key={f}
                    style={{ height: `${(cost / max) * 100}%`, background: MODEL_COLORS[f] }}
                  />
                ))
              : null}
          </span>
        ))}
      </div>
      <div className="projects-axis">
        <span>{formatCalendarDay(days[0]?.date ?? "", tz, Date.now())}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

function familyCosts(row: DailyRow): Array<[ModelFamily, number]> {
  const by = new Map<ModelFamily, number>();
  for (const b of row.modelBreakdowns) {
    const f = modelFamily(b.modelName);
    by.set(f, (by.get(f) ?? 0) + b.cost);
  }
  return MODEL_FAMILIES.filter((f) => (by.get(f) ?? 0) > 0).map((f) => [f, by.get(f) ?? 0]);
}

// The model split: a bar over its key, each model's share of the cost.
function PanelModels({
  breakdowns,
}: {
  breakdowns: readonly ModelBreakdown[];
}): React.ReactElement {
  const totals = new Map<ModelFamily, number>();
  for (const b of breakdowns) {
    const f = modelFamily(b.modelName);
    totals.set(f, (totals.get(f) ?? 0) + b.cost);
  }
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  const parts = MODEL_FAMILIES.filter((f) => (totals.get(f) ?? 0) > 0)
    .map((f) => ({ f, cost: totals.get(f) ?? 0 }))
    .sort((a, b) => b.cost - a.cost);
  return (
    <div className="projects-dmodels">
      <small>Models</small>
      {parts.length === 0 ? (
        <StateNone>No spend to split.</StateNone>
      ) : (
        <>
          <span className="projects-split">
            {parts.map(({ f, cost }) => (
              <i key={f} style={{ flex: cost, background: MODEL_COLORS[f] }} />
            ))}
          </span>
          <div className="projects-keys">
            {parts.map(({ f, cost }) => (
              <span key={f}>
                <i className="projects-sq" style={{ background: MODEL_COLORS[f] }} />
                {f} <b>{Math.round((cost / sum) * 100)}%</b>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function PanelFigure({ label, cost, models }: { label: string; cost: number; models: string[] }) {
  return (
    <div className="projects-dfig">
      <small>{label}</small>
      <div className="projects-fig">
        {formatCost(cost)}
        <UnpricedChip models={models} />
      </div>
    </div>
  );
}

function AllPanel({
  state,
  rows,
  machineAxis,
  label,
  input,
  tz,
  filterProjects,
  filterModels,
}: {
  // Totals only once the report answered: no false $0.00 while it loads or
  // after it failed with nothing cached (the list says why).
  state: "loading" | "failed" | "ready";
  rows: ProjectRow[];
  machineAxis: MachineAxis;
  label: string;
  input: ReturnType<typeof useRailReportInput>;
  tz: string | undefined;
  filterProjects: string[];
  filterModels: string[];
}): React.ReactElement {
  const agg = aggregateProjectsRange(rows);
  const tokens = rows.reduce((a, r) => a + r.totalTokens, 0);
  const now = Date.now();
  const extent = corpusExtent(rows, "00000000");
  const lastActive = rows.reduce((a, r) => (r.lastActivity > a ? r.lastActivity : a), "");
  const machines = machineAxis.enabled
    ? foldMachineIdList(
        rows.flatMap((r) => r.machines),
        machineAxis.directory,
      )
    : [];
  if (state !== "ready") {
    return (
      <div className="projects-detail all">
        <div className="projects-dhead">
          <div className="grow">
            <h2>All projects</h2>
          </div>
        </div>
        <StateNone>
          {state === "loading" ? "Loading…" : "No totals while projects can’t load."}
        </StateNone>
      </div>
    );
  }
  return (
    <div className="projects-detail all">
      <div className="projects-dhead">
        <div className="grow">
          <h2>All projects</h2>
          <small>
            {agg.count} {agg.count === 1 ? "project" : "projects"}
          </small>
        </div>
      </div>
      <PanelFigure
        label={label}
        cost={agg.costRange}
        models={agg.breakdowns.map((b) => b.modelName)}
      />
      <div className="projects-facts">
        <Fact title="Sessions">{agg.sessions.toLocaleString("en-US")}</Fact>
        <Fact title="Tokens">{abbreviate(tokens)}</Fact>
        <Fact title="First seen">{formatCalendarDay(dashed(extent?.since ?? ""), tz, now)}</Fact>
        <Fact title="Last active">{formatCalendarDay(lastActive, tz, now)}</Fact>
        {machines.length > 1 ? <MachinesFact ids={machines} machineAxis={machineAxis} /> : null}
      </div>
      <PanelDaily
        input={input}
        tz={tz}
        filterProjects={filterProjects}
        filterModels={filterModels}
      />
      <PanelModels breakdowns={agg.breakdowns} />
      <p className="projects-hint">Choose a project for its sessions.</p>
    </div>
  );
}

function ChosenPanel({
  chosen,
  label,
  input,
  tz,
  filterProjects,
  filterModels,
  sessions,
  sessionsFailed,
  onRetrySessions,
  machineAxis,
  isAll,
  multi,
  marks,
  labels,
  manual,
  onClose,
  onOpenInLive,
  onMerge,
}: {
  chosen: Chosen;
  label: string;
  input: ReturnType<typeof useRailReportInput>;
  tz: string | undefined;
  filterProjects: string[];
  filterModels: string[];
  sessions: SessionRow[] | undefined;
  sessionsFailed: boolean;
  onRetrySessions: () => void;
  machineAxis: MachineAxis;
  isAll: boolean;
  multi: boolean;
  marks: boolean;
  labels: ReadonlyMap<string, string>;
  manual: boolean;
  onClose: () => void;
  onOpenInLive: () => void;
  onMerge: (() => void) | null;
}): React.ReactElement {
  const { row } = chosen;
  const name = deriveProjectName(row.path);
  const [showAll, setShowAll] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const now = Date.now();
  const machines = machineAxis.enabled
    ? foldMachineIdList(row.machines, machineAxis.directory)
    : [];
  const organizations = isAll ? projectOrganizationsCell(row.organizations, labels) : null;
  const total = sessions?.length ?? 0;
  const shown = sessions === undefined ? [] : showAll ? sessions : sessions.slice(0, TOP_SESSIONS);

  const copyPath = (): void => {
    setMenuOpen(false);
    void copyText(row.path).then((ok) => showToast(ok ? "Path copied" : "Couldn’t copy the path"));
  };

  return (
    <div className="projects-detail">
      <div className="projects-dhead">
        <button
          type="button"
          className="chip icon-chip ghost-btn projects-back"
          title="Back to projects"
          aria-label="Back to projects"
          onClick={onClose}
        >
          <ArrowLeft aria-hidden />
        </button>
        <div className="grow">
          <h2>
            <span className="trunc">{name}</span>
            {manual ? <span className="projects-tag">Merged by hand</span> : null}
          </h2>
          <small className="mono">{deriveProjectPath(row.path)}</small>
        </div>
        <Popover open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverTrigger className="chip icon-chip ghost-btn" aria-label="More" title="More">
            <Ellipsis aria-hidden />
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={6}
            className="menu w-auto min-w-[230px] gap-0 p-[5px] ring-0"
          >
            <div role="menu" aria-label={`${name} actions`} className="flex flex-col">
              <button
                type="button"
                role="menuitem"
                className="opt projects-opt"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenInLive();
                }}
              >
                <ArrowUpRight aria-hidden /> Open in Live
              </button>
              {onMerge === null ? null : (
                <button
                  type="button"
                  role="menuitem"
                  className="opt projects-opt"
                  onClick={() => {
                    setMenuOpen(false);
                    onMerge();
                  }}
                >
                  <GitMerge aria-hidden /> Merge into another project…
                </button>
              )}
              <button type="button" role="menuitem" className="opt projects-opt" onClick={copyPath}>
                <Copy aria-hidden /> Copy path
              </button>
            </div>
          </PopoverContent>
        </Popover>
        <button
          type="button"
          className="chip icon-chip ghost-btn projects-close"
          title="Close"
          aria-label="Close"
          onClick={onClose}
        >
          <X aria-hidden />
        </button>
      </div>

      <PanelFigure
        label={label}
        cost={row.costRange}
        models={row.modelBreakdowns.map((b) => b.modelName)}
      />

      <div className="projects-facts">
        <Fact title="Sessions">{row.sessions.toLocaleString("en-US")}</Fact>
        <Fact title="Tokens">{abbreviate(row.totalTokens)}</Fact>
        <Fact title="First seen">{formatCalendarDay(row.firstActivity ?? "", tz, now)}</Fact>
        <Fact title="Last active">{formatCalendarDay(row.lastActivity, tz, now)}</Fact>
        {machines.length > 1 ? <MachinesFact ids={machines} machineAxis={machineAxis} /> : null}
        {organizations === null ? null : (
          <div className="projects-fact" title={organizations.title}>
            <small>Organizations</small>
            <b>{organizations.text}</b>
          </div>
        )}
      </div>

      <PanelDaily
        input={input}
        tz={tz}
        filterProjects={filterProjects}
        filterModels={filterModels}
      />
      <PanelModels breakdowns={row.modelBreakdowns} />

      <div className="projects-dsess">
        <div className="projects-row2">
          <small>{showAll ? "Sessions" : "Costliest sessions"}</small>
          {total > TOP_SESSIONS ? (
            <button
              type="button"
              className="projects-link"
              aria-pressed={showAll}
              onClick={() => setShowAll((v) => !v)}
            >
              {showAll ? `Costliest ${TOP_SESSIONS}` : `All ${total}`}
            </button>
          ) : null}
        </div>
        {sessions === undefined && sessionsFailed ? (
          <StateLine
            tone="bad"
            title="Couldn’t load sessions"
            action={<TryAgain onClick={onRetrySessions} />}
          />
        ) : sessions === undefined ? (
          <StateNone>Loading…</StateNone>
        ) : shown.length === 0 ? (
          <StateNone>No sessions end in this range.</StateNone>
        ) : (
          <SessionRows sessions={shown} multi={multi} labels={labels} tz={tz} marks={marks} />
        )}
      </div>

      <div className="projects-dact">
        <button type="button" className="chip active" onClick={onOpenInLive}>
          Open in Live
        </button>
      </div>
    </div>
  );
}
