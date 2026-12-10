import { useMemo } from "react";
import { create } from "zustand";
import {
  buildProjectOptions,
  foldProjectRows,
  ANTHROPIC_PROVIDER,
  familyProvider,
  MODEL_COLORS,
  MODEL_LEGEND_ORDER,
  shortMachineId,
  type Provider,
} from "@maxprice/shared";
import { selectionSummary } from "@/lib/multi-select";
import { useAccountsFilter } from "./use-accounts-filter";
import { useFilters } from "./filters";
import { useMachineAxis } from "./use-machine-axis";
import { useModelFilter } from "./use-model-filter";
import { usePagePeriod } from "./use-page-period";
import { useProjectAxis } from "./use-project-axis";
import { useProjects } from "./use-projects";
import { useScope } from "./use-scope";
import { useSettings } from "./use-settings";

// Filters' open state, its options and its set filters (ADR-0162 §4), read
// by the top bar's button, its chips and the panel.

// Open from the button, or from a set filter's chip beside it.
export const useFiltersPanel = create<{ open: boolean; setOpen: (o: boolean) => void }>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));

export type FilterKind = "accounts" | "projects" | "models" | "machines";

// Each filter's name: its column's head in the panel and its chip's label.
export const FILTER_LABEL: Record<FilterKind, string> = {
  accounts: "Accounts",
  projects: "Projects",
  models: "Models",
  machines: "Machines",
};

// One row of a filter's list. `searchText` lets an option match the search
// box on more than it renders — the project options label by name but stay
// searchable by full path. `members` lets one option stand for several stored
// values (a Repo identity group, ADR-0062); absent, the option stands for its
// own value alone.
export type FilterOption = {
  value: string;
  label: string;
  note?: string;
  searchText?: string;
  members?: string[];
  costUSD?: number;
  swatch?: string;
  // The Provider mark a row leads with (a model option while both Providers
  // are tracked).
  provider?: Provider;
};

export interface FilterOptions {
  projects: FilterOption[];
  projectsPending: boolean;
  models: FilterOption[];
  machines: FilterOption[];
}

// The filterable families (#801): each Tracked provider's, in the shared
// legend order (Unknown excluded), so a new family lands here without a local
// edit. While both Providers are tracked each option leads with its
// Provider's mark (ADR-0168 §6).
export function modelOptions(providers: readonly Provider[]): FilterOption[] {
  const both = providers.length > 1;
  return MODEL_LEGEND_ORDER.flatMap((family) => {
    const provider = familyProvider(family);
    if (provider === null || !providers.includes(provider)) return [];
    return [
      {
        value: family,
        label: family,
        swatch: MODEL_COLORS[family],
        ...(both ? { provider } : {}),
      },
    ];
  });
}

// The lists' rows. The project options come from the rows the page's period
// has data for under the Scope (ADR-0106), never from the Identity directory
// alone (ADR-0062: a replica-off client mirrors foreign rows with no data
// behind them); the option *value* stays a slug (the group representative,
// the server-side filter key), the label the project's name, path-
// disambiguated only where names still collide; most spent first, each with
// its folded row's cost. The projects are fetched only while `withProjects`.
// The machine options are the alias-folded directory TARGETS, "this machine"
// marking the local one (ADR-0041).
export function useFilterOptions(withProjects: boolean): FilterOptions {
  const period = usePagePeriod();
  const projectAxis = useProjectAxis();
  const machineAxis = useMachineAxis();
  const { data: settings } = useSettings();
  const { params: scope } = useScope();
  const projectsQ = useProjects(
    {
      since: period.since,
      until: period.until,
      mode: settings?.costMode ?? "auto",
      tz: settings?.timezone,
      ...scope,
    },
    { enabled: withProjects },
  );
  const projects = useMemo((): FilterOption[] => {
    const rows = projectsQ.data?.projects ?? [];
    const cost = new Map(
      foldProjectRows(rows, projectAxis.index).map((g) => [g.row.slug, g.row.costRange]),
    );
    return buildProjectOptions(rows, projectAxis.index)
      .map((o) => ({ ...o, costUSD: cost.get(o.value) ?? 0 }))
      .sort((a, b) => b.costUSD - a.costUSD || (a.value < b.value ? -1 : 1));
  }, [projectsQ.data, projectAxis.index]);
  const machines = useMemo(
    (): FilterOption[] =>
      machineAxis.folded.map((m) => ({
        value: m.machineId,
        label: m.name ?? shortMachineId(m.machineId),
        note: m.isSelf ? "this machine" : undefined,
      })),
    [machineAxis.folded],
  );
  const trackedProviders = settings?.trackedProviders;
  const models = useMemo(
    () => modelOptions(trackedProviders ?? [ANTHROPIC_PROVIDER]),
    [trackedProviders],
  );
  return { projects, projectsPending: projectsQ.isPending, models, machines };
}

export interface SetFilter {
  kind: FilterKind;
  summary: string;
  clear: () => void;
}

// The set filters, in the panel's order, for the button's count and the
// chips beside the Provider switch (ADR-0162 §4). A list's summary is the
// panel's own (`selectionSummary`), so a chip and its column head agree.
export function useSetFilters(): SetFilter[] {
  const period = usePagePeriod();
  const accounts = useAccountsFilter(period, { withMoney: false });
  const projectAxis = useProjectAxis();
  const machineAxis = useMachineAxis();
  // The project rows only while a project is chosen: its name.
  const options = useFilterOptions(projectAxis.selected.length > 0);
  const setProjects = useFilters((s) => s.setProjects);
  // What is sent: a family of a Provider not tracked is no set filter (#801).
  const models = useModelFilter();
  const setModels = useFilters((s) => s.setModels);
  const machines = useFilters((s) => s.machines);
  const setMachines = useFilters((s) => s.setMachines);
  const out: SetFilter[] = [];
  if (accounts?.set) {
    out.push({ kind: "accounts", summary: accounts.summary, clear: accounts.reset });
  }
  const lists: [FilterKind, FilterOption[], string[], () => void][] = [
    ["projects", options.projects, projectAxis.selected, () => setProjects([])],
    ["models", options.models, models, () => setModels([])],
  ];
  if (machineAxis.enabled) {
    lists.push(["machines", options.machines, machines, () => setMachines([])]);
  }
  for (const [kind, opts, selected, clear] of lists) {
    const summary = selectionSummary(opts, selected);
    if (summary !== null) out.push({ kind, summary, clear });
  }
  return out;
}
