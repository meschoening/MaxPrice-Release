import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { ListFilter, Search, X } from "lucide-react";
import { formatCost } from "@maxprice/shared";
import { isOptionSelected, selectionSummary, toggleOption } from "@/lib/multi-select";
import { HIDDEN_SELECTION_NOTE } from "@/lib/organization-scope-view";
import { pagePeriodKind, periodNote } from "@/lib/page-period";
import { cn } from "@/lib/utils";
import { useFilters } from "@/state/filters";
import { useAccountsFilter } from "@/state/use-accounts-filter";
import { useMachineAxis } from "@/state/use-machine-axis";
import { usePagePeriod } from "@/state/use-page-period";
import { useProjectAxis } from "@/state/use-project-axis";
import { useScope } from "@/state/use-scope";
import {
  FILTER_LABEL,
  useFilterOptions,
  useFiltersPanel,
  useSetFilters,
  type FilterOption,
} from "@/state/use-set-filters";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AccountsColumn } from "@/components/account-filter";
import { OptBox } from "@/components/ui/menu-marks";
import { ProviderMark } from "@/components/provider-mark";
import { useModelFilter } from "@/state/use-model-filter";

// Filters (ADR-0162 §4): one button in the top bar opening one panel that
// shows every filter at once, Accounts, Projects, Models and Machines, side by
// side. Every filter narrows exactly what it narrowed in the rail (ADR-0017,
// ADR-0106): the same store, the same Scope, the same Repo identity rules.
// There is no Date range here (ADR-0159); the panel's figures follow the page
// behind it (ADR-0159 §5, `usePagePeriod`).

// The bar's Filters button and the panel it opens, hung from the bar's
// trailing edge rather than the button: `alignOffset` carries the panel's
// end from the button's right edge to the bar's (its 20px gutter).
export function FiltersButton(): React.ReactElement {
  const open = useFiltersPanel((s) => s.open);
  const setOpen = useFiltersPanel((s) => s.setOpen);
  const count = useSetFilters().length;
  const trigger = useRef<HTMLButtonElement>(null);
  const [toEdge, setToEdge] = useState(0);
  // Measured as it opens, from the button or a set filter's chip.
  useLayoutEffect(() => {
    if (open) setToEdge(barEdgeOffset(trigger.current));
  }, [open]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        ref={trigger}
        className={cn("chip tb-ctl tb-filters", count > 0 && "set")}
        aria-label={count > 0 ? `Filters, ${count} set` : "Filters"}
      >
        <ListFilter aria-hidden />
        <span className="tb-lbl">Filters</span>
        {count > 0 ? (
          <span className="tb-count num" aria-hidden>
            {count}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        alignOffset={toEdge}
        sideOffset={6}
        collisionPadding={12}
        aria-label="Filters"
        tabIndex={-1}
        // Focus the panel, not its first control ("Clear all"), so a pointer
        // open draws no ring; Tab moves into the columns from there.
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).focus({ preventScroll: true });
        }}
        className="menu filters-panel gap-0 p-2 ring-0 outline-none"
      >
        <FiltersPanel />
      </PopoverContent>
    </Popover>
  );
}

// How far the panel's end moves from the button's right edge to the bar's
// trailing gutter: negative, since an `end`-aligned offset moves it toward
// the start. The bar's gutter is its own padding.
function barEdgeOffset(button: HTMLElement | null): number {
  const bar = button?.closest<HTMLElement>(".top-bar");
  if (!button || !bar) return 0;
  const gutter = parseFloat(getComputedStyle(bar).paddingRight) || 0;
  return -(bar.getBoundingClientRect().right - gutter - button.getBoundingClientRect().right);
}

// A set filter as a chip beside the Provider switch, wide windows only (CSS),
// naming its value, with its own clear.
export function SetFilterChips(): React.ReactElement | null {
  const set = useSetFilters();
  const setOpen = useFiltersPanel((s) => s.setOpen);
  if (set.length === 0) return null;
  return (
    <span className="tb-setchips">
      {set.map((f) => (
        <span key={f.kind} className="chip tb-ctl tb-setchip">
          <button type="button" onClick={() => setOpen(true)}>
            {FILTER_LABEL[f.kind]} <b>{f.summary}</b>
          </button>
          <button type="button" aria-label={`Clear ${FILTER_LABEL[f.kind]}`} onClick={f.clear}>
            <X aria-hidden />
          </button>
        </span>
      ))}
    </span>
  );
}

function FiltersPanel(): React.ReactElement {
  const period = usePagePeriod();
  const { pathname } = useLocation();
  const accounts = useAccountsFilter(period, { withMoney: true });
  const { hiddenSelection } = useScope();
  const set = useSetFilters();
  const options = useFilterOptions(true);
  const projectAxis = useProjectAxis();
  const setProjects = useFilters((s) => s.setProjects);
  // The list ticks the selection as kept; its head names what is sent, less
  // a family of a Provider not tracked (#801).
  const models = useFilters((s) => s.models);
  const sentModels = useModelFilter();
  const setModels = useFilters((s) => s.setModels);
  const machines = useFilters((s) => s.machines);
  const setMachines = useFilters((s) => s.setMachines);
  const machineAxis = useMachineAxis();
  const columns = (accounts ? 1 : 0) + 2 + (machineAxis.enabled ? 1 : 0);

  return (
    <>
      <div className="fp-head">
        <b>Filters</b>
        <span className="fp-note">{periodNote(pagePeriodKind(pathname), period)}</span>
        {set.length > 0 ? (
          <button
            type="button"
            className="fp-link"
            onClick={() => {
              for (const f of set) f.clear();
            }}
          >
            Clear all
          </button>
        ) : null}
      </div>
      {hiddenSelection && accounts === null ? (
        <p className="am-note" role="note">
          {HIDDEN_SELECTION_NOTE}
        </p>
      ) : null}
      <div className="fp-cols" data-n={columns}>
        {accounts ? (
          <FilterColumn title={FILTER_LABEL.accounts} summary={accounts.summary} set={accounts.set}>
            <AccountsColumn filter={accounts} />
          </FilterColumn>
        ) : null}
        <FilterColumn
          title={FILTER_LABEL.projects}
          summary={selectionSummary(options.projects, projectAxis.selected)}
        >
          {/* Checked-state matches on group MEMBERSHIP (ADR-0062 §5): a Repo
              identity group's option carries every member checkout's parent
              slug, so a selection persisted under any member checks the box —
              and unchecking removes them all. */}
          <FilterList
            label="Projects"
            options={options.projects}
            selected={projectAxis.selected}
            onChange={setProjects}
            searchPlaceholder="Search projects"
            thing="project"
            empty={options.projectsPending ? "Loading…" : `No projects ${period.phrase}`}
          />
        </FilterColumn>
        <FilterColumn
          title={FILTER_LABEL.models}
          summary={selectionSummary(options.models, sentModels)}
        >
          <FilterList
            label="Models"
            options={options.models}
            selected={models}
            onChange={setModels}
          />
        </FilterColumn>
        {machineAxis.enabled ? (
          <FilterColumn
            title={FILTER_LABEL.machines}
            summary={selectionSummary(options.machines, machines)}
          >
            <FilterList
              label="Machines"
              options={options.machines}
              selected={machines}
              onChange={setMachines}
              searchPlaceholder={options.machines.length > 6 ? "Search machines" : undefined}
              thing="machine"
            />
          </FilterColumn>
        ) : null}
      </div>
    </>
  );
}

// A column with its head: the filter's name and what it holds, "All" for a
// list with nothing ticked. `set` marks a value that narrows; the Accounts
// column names what the Scope holds whether or not it is the default.
function FilterColumn({
  title,
  summary,
  set = summary !== null,
  children,
}: {
  title: string;
  summary: string | null;
  set?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <section className="fp-col" aria-label={title}>
      <h3>
        {title}
        <span className={cn("fp-val", set && "on")}>{summary ?? "All"}</span>
      </h3>
      {children}
    </section>
  );
}

// One filter's list: a search past its length, then a checkbox row per
// option with its cost where the column has one; a search that finds nothing
// says `No <thing> matches “<text>”` (ADR-0166 §4). The focus pattern: empty =
// All, picking from All narrows to that one, toggling members after,
// selecting everything resets to All (`toggleOption`).
function FilterList({
  label,
  options,
  selected,
  onChange,
  searchPlaceholder,
  thing = "option",
  empty = "No options",
}: {
  label: string;
  options: FilterOption[];
  selected: string[];
  onChange: (v: string[]) => void;
  searchPlaceholder?: string;
  // What one option is, for the line a search that finds nothing shows.
  thing?: string;
  empty?: string;
}): React.ReactElement {
  const [query, setQuery] = useState("");
  const visible = useMemo(() => {
    if (query === "") return options;
    const q = query.toLowerCase();
    return options.filter((o) => (o.searchText ?? o.label).toLowerCase().includes(q));
  }, [options, query]);
  // A stored value no option covers (a project with no rows in the period)
  // still shows, raw, so a selection never hides behind the list.
  const orphans = selected.filter((v) => !options.some((o) => isOptionSelected(o, [v])));
  return (
    <div className="fp-list">
      {searchPlaceholder ? (
        <label className="search-field fp-search">
          <Search aria-hidden />
          <input
            className="input"
            type="search"
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      ) : null}
      <ul
        role="listbox"
        aria-multiselectable="true"
        aria-label={label}
        className="fp-rows thin-scroll"
      >
        {orphans.map((v) => (
          <li key={`orphan:${v}`} role="option" aria-selected>
            <button
              type="button"
              className="opt checked w-full"
              onClick={() => onChange(selected.filter((s) => s !== v))}
            >
              <OptBox />
              <span className="fp-name truncate">{v}</span>
            </button>
          </li>
        ))}
        {visible.length === 0 && orphans.length === 0 ? (
          query.trim() !== "" ? (
            <li className="menu-none">{`No ${thing} matches “${query.trim()}”`}</li>
          ) : (
            <li className="fp-empty">{empty}</li>
          )
        ) : (
          visible.map((o) => {
            // Membership overlap, never value equality (ADR-0062 §5) — and
            // toggling routes through lib/multi-select, where the deselect-
            // removes-all-members and all-boxes-reset rules pin under test.
            const isSel = isOptionSelected(o, selected);
            return (
              <li key={o.value} role="option" aria-selected={isSel}>
                <button
                  type="button"
                  className={cn("opt w-full", isSel && "checked")}
                  onClick={() => onChange(toggleOption(options, selected, o))}
                >
                  <OptBox />
                  {o.provider !== undefined ? <ProviderMark provider={o.provider} /> : null}
                  {o.swatch ? (
                    <span className="fp-swatch" style={{ background: o.swatch }} aria-hidden />
                  ) : null}
                  <span className="fp-name">
                    <span className="truncate">{o.label}</span>
                    {o.note ? <em>{o.note}</em> : null}
                  </span>
                  {o.costUSD !== undefined ? (
                    <span className="fp-num num">{formatCost(o.costUSD)}</span>
                  ) : null}
                </button>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
