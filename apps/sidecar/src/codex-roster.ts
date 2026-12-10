import {
  accountLabel,
  type AccountEntry,
  isOpenaiPendingAccountKey,
  type HomeMembership,
  OPENAI_PROVIDER,
  type OrganizationEntry,
  resolveWorkspaceLabel,
} from "@maxprice/shared";
import type { CodexKnowledge } from "./engine/codex/feed";
import type { LabelStore } from "./organization-labels";

// ChatGPT's half of the rosters (#827, ADR-0153 §5–§6): the Accounts and
// workspaces GET /api/accounts and GET /api/organizations list beside
// Claude's while ChatGPT is a Tracked provider, so the Headless client's
// `account`, `org` and `home` manage both. Pure: bootSidecar() reads the Codex
// feed, the store and the tracked sets, and gates the call on the Provider.
//
// What this machine knows of them is what the Codex homes' threads name
// (`CodexKnowledge`), every Membership counted whether tracked or not, plus
// ChatGPT's Home membership, the workspaces the Fleet replica and the Local
// archive carry, and what a Codex line's matched Gateway record names
// (#843): its workspace, and a Pending account, `openai-pending:<hash>` of
// the credential's email, which no pair joins to a ChatGPT user (ADR-0150
// §3), so it never folds into one. MaxPrice never opens `auth.json`
// (ADR-0152 §1): a workspace is named by the user's label, else the plan
// word of the newest plan this machine read for it (`planOf`), else
// `Workspace <first 8>` (`resolveWorkspaceLabel`, ADR-0169 §1–§2); an
// Account takes no label, and is named by the email Codex's app-server last
// read for it here (`emailOf`), else `Account <first 8>` of its id or,
// Pending, of its email's hash (ADR-0169 §4). The email and the plan are
// held in memory alone (`ChatgptLimits`). No session key reads a ChatGPT
// limit, so every Account is `disconnected` and every Membership's live
// state empty here: ChatGPT's limits and logins are the status's `chatgpt`
// entries (#829–#831).

export type CodexRosterInput = {
  knowledge: CodexKnowledge;
  // The store's Codex workspaces (`codexOrganizationsSeen`).
  seen: { machine: ReadonlySet<string>; fleet: ReadonlySet<string> };
  // The store's Pending accounts Gateway records named, with their
  // workspaces (`codexGatewayAccounts`, #843).
  gatewayAccounts: ReadonlyMap<string, ReadonlySet<string>>;
  // ChatGPT's Home membership in force, null before one is picked.
  home: HomeMembership | null;
  // OpenAI's resolved tracked sets (`codex.scopeSets()`): empty before a
  // Home is picked, when no Codex row is admitted.
  trackedOrganizations: ReadonlySet<string>;
  trackedAccounts: ReadonlySet<string>;
  organizationLabels: Pick<LabelStore, "get">;
  // #801: the newest plan read for a workspace, and the email a listed home
  // last read for an Account, each null with none (`ChatgptLimits`).
  planOf: (workspace: string) => string | null;
  emailOf: (account: string) => string | null;
};

const byLabelThenId = (a: { label: string; id: string }, b: { label: string; id: string }) => {
  if (a.label !== b.label) return a.label < b.label ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

// Every ChatGPT workspace this machine knows, Home first, then by label.
export function codexOrganizationEntries(input: CodexRosterInput): OrganizationEntry[] {
  const uuids = new Set<string>(input.knowledge.workspaces);
  for (const uuid of input.seen.machine) uuids.add(uuid);
  for (const uuid of input.seen.fleet) uuids.add(uuid);
  const home = input.home?.organizationUuid ?? null;
  if (home !== null) uuids.add(home);
  return [...uuids]
    .map((uuid): OrganizationEntry => {
      const { label, renamed, plan } = resolveWorkspaceLabel({
        uuid,
        rename: input.organizationLabels.get(uuid),
        plan: input.planOf(uuid),
      });
      return {
        uuid,
        provider: OPENAI_PROVIDER,
        label,
        renamed,
        plan,
        currentLogin: false,
        tracked: input.trackedOrganizations.has(uuid),
        limits: null,
        seenOn: {
          machine: input.knowledge.workspaces.has(uuid) || input.seen.machine.has(uuid),
          fleet: input.seen.fleet.has(uuid),
          account: false,
        },
        firstSeenAt: null,
        reingesting: false,
      };
    })
    .sort((a, b) => {
      if ((a.uuid === home) !== (b.uuid === home)) return a.uuid === home ? -1 : 1;
      return byLabelThenId({ label: a.label, id: a.uuid }, { label: b.label, id: b.uuid });
    });
}

// Every ChatGPT Account this machine knows, the Home membership's first, then
// by label, each with the workspaces it is known in. A Pending account (#843)
// has no id: its key is its email's hash, and it is never Home.
export function codexAccountEntries(input: CodexRosterInput): AccountEntry[] {
  const memberships = new Map<string, Set<string>>();
  for (const [key, workspaces] of input.knowledge.accounts)
    memberships.set(key, new Set(workspaces));
  for (const [key, workspaces] of input.gatewayAccounts) memberships.set(key, new Set(workspaces));
  const home = input.home;
  if (home !== null && home.accountUuid !== null) {
    const held = memberships.get(home.accountUuid) ?? new Set<string>();
    held.add(home.organizationUuid);
    memberships.set(home.accountUuid, held);
  }
  return [...memberships]
    .map(([key, workspaces]): AccountEntry => {
      const isHome = home !== null && home.accountUuid === key;
      const pending = isOpenaiPendingAccountKey(key);
      // A Pending account is no login a home signs in to.
      const email = pending ? null : input.emailOf(key);
      return {
        key,
        provider: OPENAI_PROVIDER,
        accountUuid: pending ? null : key,
        pending,
        tracked: input.trackedAccounts.has(key),
        home: isHome,
        email,
        label: accountLabel(key, email),
        connection: "disconnected",
        memberships: [...workspaces].sort().map((organizationUuid) => ({
          organizationUuid,
          home: isHome && organizationUuid === home.organizationUuid,
          limits: null,
          readability: null,
          stale: false,
          current: null,
          lastReadAt: null,
        })),
      };
    })
    .sort((a, b) => {
      if (a.home !== b.home) return a.home ? -1 : 1;
      return byLabelThenId({ label: a.label, id: a.key }, { label: b.label, id: b.key });
    });
}

// The ids a ChatGPT entry carries, workspaces and Accounts (#827). The
// tracked lists hold both Providers' ids, so Claude's rosters, which also
// list every id the lists name, leave these out: a ChatGPT workspace or
// Account the user tracked is never listed as a claude.ai one.
export function codexIds(input: CodexRosterInput): {
  workspaces: ReadonlySet<string>;
  accounts: ReadonlySet<string>;
} {
  const workspaces = new Set<string>(input.knowledge.workspaces);
  for (const uuid of input.seen.machine) workspaces.add(uuid);
  for (const uuid of input.seen.fleet) workspaces.add(uuid);
  const accounts = new Set<string>(input.knowledge.accounts.keys());
  if (input.home !== null) {
    workspaces.add(input.home.organizationUuid);
    if (input.home.accountUuid !== null) accounts.add(input.home.accountUuid);
  }
  return { workspaces, accounts };
}

// `set` without `ids`; null stays null (nothing excluded).
export function withoutIds(
  set: ReadonlySet<string> | null,
  ids: ReadonlySet<string>,
): ReadonlySet<string> | null {
  if (set === null || ids.size === 0) return set;
  return new Set([...set].filter((id) => !ids.has(id)));
}
