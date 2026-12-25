import { useMemo } from "react";
import {
  type DailyByMachineResponse,
  type DailyRow,
  type MembershipTotal,
  type ProjectRow,
  type SessionRow,
  type Provider,
  isoFromYmd,
  ymdShift,
  foldProjectRows,
} from "@maxprice/shared";
import { useFilters } from "./filters";
import { useSettings } from "./use-settings";
import { useScope } from "./use-scope";
import { useWeekWindow } from "./use-week";
import { useChartWindow } from "./use-chart-window";
import { useDaily } from "./use-daily";
import { useDailyByMachine } from "./use-daily-by-machine";
import { useSessions } from "./use-sessions";
import { useProjects } from "./use-projects";
import { useMachineAxis } from "./use-machine-axis";
import { useProjectAxis } from "./use-project-axis";
import { useMembershipTotals } from "./use-membership-totals";
import { useScopeMemberships } from "./use-scope-memberships";
import { spansProviders as spansBoth, withProviderChoice } from "@/lib/provider-scope-view";
import type { SplitRule } from "@/lib/money-split";
import { LIST_ROWS_WIDE, modelRows, type ModelRow } from "@/lib/live-lists";
import { livePeriod } from "@/lib/page-period";
import { useModelFilter } from "./use-model-filter";
import { useRoundHeld } from "./round-hold";

// Live's data (ADR-0165): the Today tile's day, its lower halves' splits, and
// the lists. The chart's span is a window of its own (`useChartSource`); the
// lists follow it by whole days (ADR-0159 §2).
export type LiveData = {
  todayRow: DailyRow | null;
  // The list's rows, the most a list shows (nine in the three-column
  // Arrangement), and the period's cost by Model family.
  topSessions: SessionRow[];
  topProjects: ProjectRow[];
  modelRows: ModelRow[];
  isPending: boolean;
  isError: boolean;
  // The Accounts half (#637 D6's split): how the day splits by Membership, and
  // the day split so (`/api/membership-totals`, the tile's own window and
  // filters), undefined while loading or with no split. Never in `isPending`:
  // the tile's number does not wait for its split.
  splitRule: SplitRule;
  todaySplitRows: MembershipTotal[] | undefined;
  // The Machines half: the day per machine (`/api/daily-by-machine`), only
  // while the machine axis is on, undefined otherwise or while loading.
  todayMachines: DailyByMachineResponse["machines"] | undefined;
  // The Providers half (#801, ADR-0168 §6): whether the Scope spans both
  // Providers, and the day's cost under each Provider's share of the Scope
  // (`/api/daily` with that Provider's params, `withProviderChoice`), each
  // undefined while loading or with no span.
  spansProviders: boolean;
  todayByProvider: Record<Provider, number | undefined>;
};

const TODAY = (tz?: string) => ymdShift(0, tz);

export function useLiveData(): LiveData {
  const span = useFilters((s) => s.span);
  const { data: settings } = useSettings();
  const costMode = settings?.costMode ?? "auto";
  const tz = settings?.timezone;
  // ADR-0106: the Organization scope rides every Live query beside `mode` and
  // `tz` — absent under Home, so a single-Organization machine's keys stay put.
  const { params: scope } = useScope();
  // ADR-0062: the project filter reaches the wire closure-expanded across Repo
  // identity — selecting one checkout of a repo queries every checkout of it —
  // and `index` folds the Projects list the same way the Projects table folds
  // its rows.
  const projectAxis = useProjectAxis();
  const projects = projectAxis.projectParams;
  const models = useModelFilter();
  // ADR-0041 (M6): the machine filter narrows every Live query.
  // Alias-closure-expanded, empty when gated off — so a hub-less client stays
  // byte-identical to pre-M6.
  const machineAxis = useMachineAxis();
  const machines = machineAxis.machineParams;

  const today = TODAY(tz);
  const week = useWeekWindow();
  // The lists follow the chart's Span by whole days (ADR-0159 §2).
  const { since: listSince, until: listUntil } = livePeriod(span, tz, week);
  const filters = { mode: costMode, tz, ...scope, projects, models, machines };

  // The Today tile's day: the local calendar day's row, whose total the
  // chart's `today` Span reconciles with to the penny (ADR-0020).
  // Each query's params, named once: the queries take them and the hold key
  // below is built from them, so the two cannot drift.
  const dayParams = { since: today, until: today, ...filters };
  const listParams = { since: listSince, until: listUntil, ...filters };
  const todayQ = useDaily(dayParams);
  // The chart window is mounted here too, so the boot gate's body publisher
  // waits for it; `useChartSource` reads the same query, deduped.
  const chart = useChartWindow();
  // The Accounts half: the day by Membership, while the Scope's Memberships
  // split (`useScopeMemberships`).
  const { rule: splitRule, memberships: scopeMemberships, accounts } = useScopeMemberships();
  const splitOn = splitRule !== "none";
  // The Providers half: each Provider's share of the day, while the Scope
  // spans both. The tile's figure stays the day row's (ADR-0020).
  const providersOn = spansBoth(scopeMemberships);
  const providerDay = (provider: Provider) => ({
    ...dayParams,
    ...withProviderChoice(scope, provider, accounts ?? []),
  });
  const claudeDayParams = providerDay("anthropic");
  const chatgptDayParams = providerDay("openai");
  const claudeDayQ = useDaily(claudeDayParams, { enabled: providersOn });
  const chatgptDayQ = useDaily(chatgptDayParams, { enabled: providersOn });
  const todaySplitQ = useMembershipTotals(dayParams, { enabled: splitOn });
  // The Machines half: the day per machine, while the machine axis is on.
  const todayMachinesQ = useDailyByMachine(dayParams, { enabled: machineAxis.enabled });
  const sessionsQ = useSessions(listParams);
  const projectsQ = useProjects(listParams);

  const data = useMemo<LiveData>(() => {
    const todayIso = isoFromYmd(today);
    const todayRow = (todayQ.data?.daily ?? []).find((r) => r.date === todayIso) ?? null;
    const topSessions = (sessionsQ.data?.sessions ?? [])
      .slice()
      .sort((a, b) => b.totalCost - a.totalCost)
      .slice(0, LIST_ROWS_WIDE);
    // Fold worktrees into their repository (ADR-0061) and checkouts onto
    // their Repo identity (ADR-0062) BEFORE ranking. Ranking first would let
    // one repo's directories occupy several of the slots while each looked
    // too small to be worth one.
    const folded = foldProjectRows(projectsQ.data?.projects ?? [], projectAxis.index).map(
      (g) => g.row,
    );
    const topProjects = folded
      .slice()
      .sort((a, b) => b.costRange - a.costRange)
      .slice(0, LIST_ROWS_WIDE);

    return {
      todayRow,
      topSessions,
      topProjects,
      modelRows: modelRows(folded),
      isPending:
        todayQ.isPending || chart.chartIsPending || sessionsQ.isPending || projectsQ.isPending,
      isError: todayQ.isError || chart.chartIsError || sessionsQ.isError || projectsQ.isError,
      splitRule,
      todaySplitRows: splitOn ? todaySplitQ.data?.memberships : undefined,
      todayMachines: machineAxis.enabled ? todayMachinesQ.data?.machines : undefined,
      spansProviders: providersOn,
      todayByProvider: {
        anthropic: providersOn ? dayCost(claudeDayQ.data?.daily, todayIso) : undefined,
        openai: providersOn ? dayCost(chatgptDayQ.data?.daily, todayIso) : undefined,
      },
    };
  }, [
    todayQ.data,
    todayQ.isPending,
    todayQ.isError,
    chart.chartIsPending,
    chart.chartIsError,
    sessionsQ.data,
    sessionsQ.isPending,
    sessionsQ.isError,
    projectsQ.data,
    projectsQ.isPending,
    projectsQ.isError,
    projectAxis.index,
    today,
    splitRule,
    splitOn,
    todaySplitQ.data,
    machineAxis.enabled,
    todayMachinesQ.data,
    providersOn,
    claudeDayQ.data,
    chatgptDayQ.data,
  ]);
  // A round's answers land one by one; the tile and the lists change once it
  // settles, with the chart (ADR-0176). The key is every query's params and
  // which of them run.
  const holdKey = JSON.stringify({
    day: dayParams,
    list: listParams,
    providers: providersOn ? [claudeDayParams, chatgptDayParams] : null,
    split: splitOn,
    machines: machineAxis.enabled,
  });
  return useRoundHeld(data, holdKey, !data.isPending);
}

// One day's cost from a `/api/daily` answer, undefined while it loads; a day
// with no row cost nothing.
function dayCost(rows: readonly DailyRow[] | undefined, dateIso: string): number | undefined {
  if (rows === undefined) return undefined;
  return rows.find((r) => r.date === dateIso)?.totalCost ?? 0;
}
