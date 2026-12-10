import { useMemo } from "react";
import type { ScopeSetting } from "@maxprice/shared";
import {
  accountMenuModel,
  accountsListMode,
  clearScope,
  onlyOrganizations,
  onlyScope,
  toggleOrganizations,
  toggleScope,
  triggerSummary,
  type AccountMenuModel,
  type AccountsListMode,
} from "@/lib/account-menu";
import { useLiveStatus } from "./use-live-status";
import { useMachineAxis } from "./use-machine-axis";
import { useMembershipTotals } from "./use-membership-totals";
import { useNowTick } from "./use-now-tick";
import { useAccounts, useOrganizationLabels } from "./use-organizations";
import { useProjectAxis } from "./use-project-axis";
import { useScope } from "./use-scope";
import { useSettings, useUpdateSettings } from "./use-settings";
import { useModelFilter } from "./use-model-filter";

export interface AccountsFilter {
  model: AccountMenuModel;
  mode: AccountsListMode;
  // The Scope is not the default: the filter counts as set.
  set: boolean;
  // What the closed filter says: the bar's chip and the column's head.
  summary: string;
  // A saved Scope the list cannot show is read as the default (`hiddenSelection`).
  hiddenSelection: boolean;
  write: (scope: ScopeSetting | null | undefined) => void;
  toggle: (tokens: readonly string[]) => void;
  only: (tokens: readonly string[]) => void;
  clear: () => void;
  // Back to the default Scope, the Home membership: the chip's clear.
  reset: () => void;
}

// The Accounts list's model and writes, or null when there is nothing to
// choose (one Membership) or the roster has not answered. Its money is every
// Membership's in the page's period and the other filters, whatever the list
// selects (#620 item 4, ADR-0159 §5). `withMoney` is off for the bar's
// count and chips, which show none.
export function useAccountsFilter(
  period: { since?: string; until?: string },
  { withMoney }: { withMoney: boolean },
): AccountsFilter | null {
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  const { data: accountsData } = useAccounts();
  const { selection, hiddenSelection } = useScope();
  const organizationLabels = useOrganizationLabels();
  const projects = useProjectAxis().projectParams;
  const models = useModelFilter();
  const machines = useMachineAxis().machineParams;
  const nowMs = useNowTick(60_000);
  const chatgpt = useLiveStatus((s) => s.chatgpt);
  const listing = accountsData !== undefined;
  const totalsQ = useMembershipTotals(
    {
      since: period.since,
      until: period.until,
      mode: settings?.costMode ?? "auto",
      tz: settings?.timezone,
      projects,
      models,
      machines,
      account: ["all"],
      organization: ["all"],
    },
    { enabled: listing && withMoney },
  );
  const model = useMemo(
    () =>
      settings && accountsData
        ? accountMenuModel({
            accounts: accountsData.accounts,
            // The Scope the window reads, so a hidden selection is not drawn
            // as chosen (`visibleScopeView`).
            settings: { ...settings, scope: selection },
            totals: withMoney ? totalsQ.data?.memberships : undefined,
            organizationLabels,
            nowMs,
            chatgpt,
          })
        : null,
    [
      settings,
      selection,
      accountsData,
      totalsQ.data,
      withMoney,
      organizationLabels,
      nowMs,
      chatgpt,
    ],
  );
  const mode = model === null ? null : accountsListMode(model);
  if (model === null || mode === null) return null;
  const write = (scope: ScopeSetting | null | undefined): void => {
    if (scope !== undefined) void update({ scope });
  };
  return {
    model,
    mode,
    set: selection !== null,
    summary: mode === "organizations" ? organizationsSummary(model) : triggerSummary(model),
    hiddenSelection,
    write,
    toggle: (tokens) =>
      write(
        mode === "organizations" ? toggleOrganizations(model, tokens) : toggleScope(model, tokens),
      ),
    only: (tokens) =>
      write(mode === "organizations" ? onlyOrganizations(model, tokens) : onlyScope(model, tokens)),
    clear: () => write(mode === "organizations" ? { organization: ["all"] } : clearScope()),
    reset: () => write(null),
  };
}

// A one-Account list's summary: the chosen Organization, or how many.
function organizationsSummary(model: AccountMenuModel): string {
  const memberships = model.accounts[0]?.memberships ?? [];
  const on = memberships.filter((m) => m.selected);
  if (on.length === memberships.length) return "All organizations";
  if (on.length === 1) return on[0]?.label ?? "1 organization";
  return `${on.length} organizations`;
}
