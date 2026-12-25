import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Check, ChevronDown } from "lucide-react";
import { DEFAULT_CLAUDE_PATHS, isoFromYmd, ymdShift } from "@maxprice/shared";
import { useFilters, type ChartStyle, type Metric, type Span } from "@/state/filters";
import { useLiveData, type LiveData } from "@/state/use-live-data";
import { useLiveListPeriod } from "@/state/use-page-period";
import { useSettings, useTimeDisplay } from "@/state/use-settings";
import { useWeekWindow } from "@/state/use-week";
import { useMachineAxis } from "@/state/use-machine-axis";
import { useProjectAxis } from "@/state/use-project-axis";
import { useNoWeeklyLimit } from "@/state/use-no-weekly-limit";
import { useLiveThreeColumns } from "@/state/use-arrangement";
import {
  AXIS_LABELS,
  GROUP_BY_AXES,
  offeredAxes,
  selectionLabel,
  type GroupByAxis,
} from "@/lib/group-by";
import { spansProviders } from "@/lib/provider-scope-view";
import { useCorpusEmpty } from "@/state/use-corpus-empty";
import { useBootPaintPublisher } from "@/lib/boot-paint";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { OptBox } from "@/components/ui/menu-marks";
import { TodayTile } from "@/components/today-tile";
import { LimitAreaView } from "@/components/limit-area";
import { LiveLists } from "@/components/live-lists";
import { CostChartCard } from "@/components/cost-chart-card";
import { UnpricedChip } from "@/components/unpriced-chip";
import { useLimitArea } from "@/state/use-limit-area";
import { useNowTick } from "@/state/use-now-tick";
import { useOrganizationLabels } from "@/state/use-organizations";
import { useScopeMemberships } from "@/state/use-scope-memberships";
import {
  machineDays,
  machineParts,
  membershipParts,
  modelParts,
  offeredHalves,
  providerParts,
  resolveHalf,
  tokenParts,
  type SplitPart,
} from "@/lib/today-split";
import { SETTINGS_ACCOUNTS_ANCHOR } from "@/lib/connect-flow";
import { SETTINGS_SECTIONS, settingsSectionId } from "@/lib/settings-sections";
import { weekEyebrowTag, weekSubLine } from "@/lib/week-copy";
import { figureText } from "@/lib/chart-readout";
import { capitalized, cn } from "@/lib/utils";

// The Span's five segments and the fixed title each gives the chart (ADR-0165
// §4). `today` is the local calendar day (ADR-0020); `week` follows the Week
// setting (ADR-0083).
const SPANS: ReadonlyArray<{ span: Span; short: string; title: string }> = [
  { span: "15m", short: "15m", title: "Last 15 minutes" },
  { span: "1h", short: "1h", title: "Last hour" },
  { span: "today", short: "Today", title: "Today" },
  { span: "week", short: "Week", title: "This week" },
  { span: "30d", short: "30d", title: "Last 30 days" },
];

const METRICS: ReadonlyArray<{ value: Metric; label: string }> = [
  { value: "cost", label: "Cost" },
  { value: "tokens", label: "Tokens" },
];

const CHART_STYLES: ReadonlyArray<{ value: ChartStyle; label: string }> = [
  { value: "cumulative", label: "Cumulative" },
  { value: "bars", label: "Bars" },
];

// Live (ADR-0165): the Today tile, Limits, the chart and the lists, each in a
// Container, in that order at every size. Its Arrangement follows the content
// column (§1): one column, Today beside Limits from 860px, and three columns,
// the lists beside the rest, from 1400px. Live has no title: the top bar's
// navigation names it (ADR-0162 §2).
export function LivePage(): React.ReactElement {
  const data = useLiveData();
  // First run (§6): the engine holds no usage at all. The page keeps its
  // shape: Today reads $0.00, Limits reads what it can, the chart's Container
  // holds three steps, and the lists are absent.
  const corpusEmpty = useCorpusEmpty();
  // The boot gate's body publisher (ADR-0066). The first run mounts no
  // CostChartCard, so it publishes ready EXPLICITLY — a chart publisher that
  // never registers would stall the gate to its ceiling.
  useBootPaintPublisher("live:body", corpusEmpty || !data.isPending);
  const wide = useLiveThreeColumns();
  return (
    <div className={cn("live", corpusEmpty && "first-run")}>
      <LiveToday data={data} />
      <LiveLimits />
      {corpusEmpty ? (
        // The chart's Container keeps its header, at $0.00, over the steps.
        <section className="panel live-chart" aria-label="Usage over time">
          <LiveChartHead total={0} models={[]} />
          <FirstRun />
        </section>
      ) : (
        <LiveChart />
      )}
      {corpusEmpty ? null : <LiveListsBlock data={data} wide={wide} />}
    </div>
  );
}

// The Today tile and the parts of its chosen lower half.
function LiveToday({ data }: { data: LiveData }): React.ReactElement {
  const chosen = useFilters((s) => s.todayHalf);
  const setHalf = useFilters((s) => s.setTodayHalf);
  const { accounts } = useScopeMemberships();
  const organizationLabels = useOrganizationLabels();
  const machineAxis = useMachineAxis();
  const row = data.todayRow;
  const total = row?.totalCost ?? 0;

  // The Accounts half: the day by Membership, cents apportioned to the tile.
  const accountsSplit = useMemo(
    () =>
      membershipParts(data.todaySplitRows, total, {
        rule: data.splitRule,
        accounts: accounts ?? [],
        organizationLabels,
      }),
    [data.splitRule, data.todaySplitRows, total, accounts, organizationLabels],
  );
  // The Machines half: the day per machine, folded through the directory.
  const machinesSplit = useMemo(
    () =>
      data.todayMachines === undefined
        ? []
        : machineParts(
            total,
            machineDays(data.todayMachines, machineAxis.directory, machineAxis.folded),
          ),
    [data.todayMachines, total, machineAxis.directory, machineAxis.folded],
  );

  // The Providers half: the day per Provider, while the Scope spans both
  // (ADR-0168 §6), cents apportioned to the tile.
  const providersSplit = useMemo(
    () => (data.spansProviders ? providerParts(total, data.todayByProvider) : []),
    [data.spansProviders, data.todayByProvider, total],
  );

  // A half with one part is not offered (ADR-0165 §2); Providers is offered
  // while the Scope spans both Providers, whatever today holds.
  const offered = offeredHalves({
    accounts: accountsSplit.length,
    machines: machinesSplit.length,
    providers: data.spansProviders,
  });
  const half = resolveHalf(chosen, offered);
  const parts: SplitPart[] =
    half === "accounts"
      ? accountsSplit
      : half === "machines"
        ? machinesSplit
        : half === "providers"
          ? providersSplit
          : half === "models"
            ? modelParts(row)
            : tokenParts(row);
  return <TodayTile row={row} offered={offered} half={half} onHalf={setHalf} parts={parts} />;
}

function LiveLimits(): React.ReactElement {
  const nowMs = useNowTick(60_000);
  const area = useLimitArea(nowMs);
  const display = useTimeDisplay();
  return <LimitAreaView area={area} nowMs={nowMs} display={display} />;
}

// The chart's Container (§4): its header, the plot, and the legend that reads
// it out.
function LiveChart(): React.ReactElement {
  const span = useFilters((s) => s.span);
  const metric = useFilters((s) => s.metric);
  const groupByAxes = useFilters((s) => s.groupByAxes);
  const chartStyle = useFilters((s) => s.chartStyle);
  const ghostOverlay = useFilters((s) => s.ghostOverlay);
  const setGhostOverlay = useFilters((s) => s.setGhostOverlay);
  const logScale = useFilters((s) => s.logScale);
  const setLogScale = useFilters((s) => s.setLogScale);
  // ADR-0041 (M6): the machine axis is gated behind "replica on AND hub
  // configured", and the provider axis (#801) on the Scope spanning both
  // Providers with the switch on All. `effAxes` drops a gated axis from the
  // drawn selection WITHOUT touching the persisted store value.
  const effAxes = useEffectiveAxes(groupByAxes).effAxes;
  return (
    <section className="panel live-chart" aria-label="Usage over time">
      <CostChartCard
        span={span}
        metric={metric}
        axes={effAxes}
        chartStyle={chartStyle}
        ghostOverlay={ghostOverlay}
        onToggleGhost={() => setGhostOverlay(!ghostOverlay)}
        logScale={logScale}
        onToggleLogScale={() => setLogScale(!logScale)}
        renderHead={({ total, models }) => <LiveChartHead total={total} models={models} />}
      />
    </section>
  );
}

// The chart's header (§4): the Span's name as a fixed title over its total,
// and every control in view beside them. The first run keeps it too (§6).
function LiveChartHead({
  total,
  models,
}: {
  total: number | null;
  models: readonly string[];
}): React.ReactElement {
  const span = useFilters((s) => s.span);
  const setSpan = useFilters((s) => s.setSpan);
  const metric = useFilters((s) => s.metric);
  const setMetric = useFilters((s) => s.setMetric);
  const groupByAxes = useFilters((s) => s.groupByAxes);
  const setGroupByAxes = useFilters((s) => s.setGroupByAxes);
  const chartStyle = useFilters((s) => s.chartStyle);
  const setChartStyle = useFilters((s) => s.setChartStyle);
  // The Group menu hides a gated-off `machine` (ADR-0041) or `provider`
  // (#801) item.
  const { effAxes, visibleAxes } = useEffectiveAxes(groupByAxes);
  const title = SPANS.find((s) => s.span === span)?.title ?? "";
  return (
    <div className="live-chd">
      <div className="live-lead">
        <h2>{title}</h2>
        <span className="live-fig num">
          {total === null ? "—" : figureText(total, metric)}
          {metric === "cost" ? <UnpricedChip models={models} /> : null}
        </span>
        {span === "week" ? <WeekLine /> : null}
      </div>
      <div className="live-ctl">
        <Segments
          label="Span"
          value={span}
          options={SPANS.map((s) => ({ value: s.span, label: s.short }))}
          onChange={setSpan}
        />
        <div className="live-segrow">
          <Segments label="Measure" value={metric} options={METRICS} onChange={setMetric} />
          <Segments
            label="Chart style"
            value={chartStyle}
            options={CHART_STYLES}
            onChange={setChartStyle}
          />
          <GroupMenu
            effAxes={effAxes}
            groupByAxes={groupByAxes}
            setGroupByAxes={setGroupByAxes}
            visibleAxes={visibleAxes}
          />
        </div>
      </div>
    </div>
  );
}

// The chart's drawn axes and the Group menu's items: `machine` while the
// machine axis is on (ADR-0041), `provider` while the Scope's Memberships span
// both Providers, which they do only with the Provider switch on All: the
// Today tile's Providers half's condition (#801, ADR-0168 §6).
function useEffectiveAxes(groupByAxes: GroupByAxis[]): {
  effAxes: GroupByAxis[];
  visibleAxes: GroupByAxis[];
} {
  const machineAxis = useMachineAxis();
  const { memberships } = useScopeMemberships();
  const offered = { providers: spansProviders(memberships) };
  return {
    effAxes: offeredAxes(machineAxis.effectiveAxes(groupByAxes), offered),
    visibleAxes: offeredAxes(
      GROUP_BY_AXES.filter((axis) => axis !== "machine" || machineAxis.enabled),
      offered,
    ),
  };
}

// The Week's window under the chart's figure while the Span is Week, and the
// warning a limit-reset Week carries when it fell back to seven days (the
// This-week tile's, ADR-0165 Consequences).
function WeekLine(): React.ReactElement {
  const week = useWeekWindow();
  const display = useTimeDisplay();
  const { data: settings } = useSettings();
  const noWeekly = useNoWeeklyLimit();
  // The rolling window's first local date: today − 6 days in the Timezone.
  const rollingStart = isoFromYmd(ymdShift(-6, settings?.timezone));
  const tag = weekEyebrowTag(week);
  const line = weekSubLine(week, rollingStart, display, noWeekly);
  return (
    <span className="live-week num">
      {tag !== null ? `${capitalized(tag)} · ` : ""}
      {line}
      {week.kind === "rolling" && week.fallback && !noWeekly ? (
        <span className="live-week-warn">
          <AlertTriangle aria-hidden />
          Weekly reset not read yet, so this is the last 7 days
        </span>
      ) : null}
    </span>
  );
}

// A segmented control: every value in view, the current one filled.
function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (v: T) => void;
}): React.ReactElement {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          className={cn(o.value === value && "active")}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// The Group button and its checklist (ADR-0033: the selection is a SET of
// axes; two groupings draw the first as colour and the second as shade, none
// checked is the total). Clicks keep the menu open for several at once. The
// trigger shows the EFFECTIVE selection while the checks show the persisted
// one (a gated-off machine axis stays checked but unlabeled).
function GroupMenu({
  effAxes,
  groupByAxes,
  setGroupByAxes,
  visibleAxes,
}: {
  effAxes: GroupByAxis[];
  groupByAxes: GroupByAxis[];
  setGroupByAxes: (axes: GroupByAxis[]) => void;
  visibleAxes: GroupByAxis[];
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="chip live-group" aria-haspopup="listbox">
        {selectionLabel(effAxes)}
        <ChevronDown className="caret" aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        className="menu w-auto min-w-[180px] gap-0 p-[5px] ring-0"
      >
        <ul
          role="listbox"
          aria-multiselectable="true"
          aria-label="Group by"
          className="flex flex-col"
        >
          {visibleAxes.map((axis) => {
            const active = groupByAxes.includes(axis);
            return (
              <li key={axis} role="option" aria-selected={active}>
                <button
                  type="button"
                  className={cn("opt w-full", active && "checked")}
                  // The setter normalizes (priority order, deduped — the
                  // store boundary, filters.ts), so both branches pass the
                  // raw next selection.
                  onClick={() =>
                    setGroupByAxes(
                      active ? groupByAxes.filter((a) => a !== axis) : [...groupByAxes, axis],
                    )
                  }
                >
                  <OptBox />
                  {AXIS_LABELS[axis]}
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

function LiveListsBlock({ data, wide }: { data: LiveData; wide: boolean }): React.ReactElement {
  const period = useLiveListPeriod();
  const identity = useProjectAxis().index;
  const { data: settings } = useSettings();
  const nowMs = useNowTick(60_000);
  return (
    <LiveLists
      sessions={data.topSessions}
      projects={data.topProjects}
      models={data.modelRows}
      identity={identity}
      phrase={period.phrase}
      wide={wide}
      tz={settings?.timezone}
      nowMs={nowMs}
      marks={data.spansProviders}
    />
  );
}

// First run (§6): three steps where the plot will be, the first already done.
// It names the Claude data paths as Settings holds them (`~/` and all), the
// words the user chose them by.
function FirstRun(): React.ReactElement {
  const { data: settings } = useSettings();
  const paths = (settings?.claudePaths ?? DEFAULT_CLAUDE_PATHS).join(" and ");
  return (
    <div className="live-first">
      <h3>No usage on this machine yet</h3>
      <ol>
        <li className="ok">
          <i aria-hidden>
            <Check strokeWidth={3} />
          </i>
          <span>
            <b>MaxPrice is watching</b>
            <small className="mono">{paths}</small>
          </span>
        </li>
        <li>
          <i aria-hidden>2</i>
          <span>
            <b>Run a Claude Code session</b>
            <small>It shows up here within a second or two.</small>
          </span>
        </li>
        <li>
          <i aria-hidden>3</i>
          <span>
            <b>Connect an Account to see its limits</b>
            <small>
              In{" "}
              <Link to={`/settings#${SETTINGS_ACCOUNTS_ANCHOR}`} className="live-link">
                Settings, under Accounts
              </Link>
              .
            </small>
          </span>
        </li>
      </ol>
      <p className="live-note">
        Your sessions are somewhere else?{" "}
        <Link
          to={`/settings#${settingsSectionId(SETTINGS_SECTIONS.claudePaths)}`}
          className="live-link"
        >
          Add a data path in Settings
        </Link>
      </p>
    </div>
  );
}
