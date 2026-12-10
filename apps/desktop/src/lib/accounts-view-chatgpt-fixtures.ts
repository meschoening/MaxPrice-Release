import type {
  AccountEntry,
  AccountMembership,
  ChatgptMembershipStatus,
  OrganizationEntry,
} from "@maxprice/shared";
import type { AccountsViewInput, ChatgptViewInput } from "./accounts-view";

// Made-up ChatGPT data for Settings › Accounts' tests (#801): a Claude
// Account, a ChatGPT Account with two workspaces, the rosters and the status
// as the sidecar answers them.

export const NOW = Date.parse("2026-12-05T12:00:00.000Z");
export const ALEX = "a1e00000-0000-4000-8000-0000000000a1";
export const PERSONAL = "0a000000-0000-4000-8000-0000000000a1";
export const USER = "user-AbCdEfGhIjKlMnOpQrStUvWx";
export const OTHER = "user-ZyXwVuTsRqPoNmLkJiHgFeDc";
export const NORTHWIND = "4f1c2a9e-0000-4000-8000-0000000000a1";
export const UNI = "5e2d3b8f-0000-4000-8000-0000000000a2";

export function mem(org: string, more: Partial<AccountMembership> = {}): AccountMembership {
  return {
    organizationUuid: org,
    home: false,
    limits: null,
    readability: null,
    stale: false,
    current: null,
    lastReadAt: null,
    ...more,
  };
}

export const claude: AccountEntry = {
  key: ALEX,
  accountUuid: ALEX,
  pending: false,
  tracked: true,
  home: true,
  email: "alex@example.invalid",
  label: "alex@example.invalid",
  connection: "connected",
  memberships: [mem(PERSONAL, { home: true, limits: "windows", readability: "readable" })],
};

// As GET /api/accounts lists a ChatGPT Account (codex-roster.ts): no key, so
// `disconnected`, and its email where a home read it.
export function chatgptAccount(key: string, more: Partial<AccountEntry> = {}): AccountEntry {
  return {
    key,
    provider: "openai",
    accountUuid: key,
    pending: false,
    tracked: true,
    home: false,
    email: null,
    label: `Account ${key.slice(0, 8)}`,
    connection: "disconnected",
    memberships: [],
    ...more,
  };
}

export function workspace(uuid: string, label: string, plan: string | null): OrganizationEntry {
  return {
    uuid,
    provider: "openai",
    label,
    renamed: false,
    plan,
    currentLogin: false,
    tracked: true,
    limits: null,
    seenOn: { machine: true, fleet: false, account: false },
    firstSeenAt: null,
    reingesting: false,
  };
}

export function status(
  accountUuid: string,
  organizationUuid: string,
  more: Partial<ChatgptMembershipStatus> = {},
): ChatgptMembershipStatus {
  return {
    accountUuid,
    organizationUuid,
    home: false,
    limits: null,
    connection: "connected",
    readability: "readable",
    reading: null,
    ...more,
  };
}

export const ALEX_GPT = chatgptAccount(USER, {
  home: true,
  email: "alex@example.invalid",
  label: "alex@example.invalid",
  memberships: [mem(NORTHWIND, { home: true }), mem(UNI)],
});

export const BOTH = {
  homeMemberships: {
    anthropic: { organizationUuid: PERSONAL, accountUuid: ALEX },
    openai: { organizationUuid: NORTHWIND, accountUuid: USER },
  },
  trackedOrganizations: [UNI],
  trackedAccounts: [] as string[],
};

export function input(
  more: Partial<AccountsViewInput> = {},
  chatgpt: Partial<ChatgptViewInput> = {},
): AccountsViewInput {
  return {
    accounts: {
      accounts: [claude, ALEX_GPT],
      seed: null,
      folds: [],
      staleOrganizations: [],
      expiredReaderOrganizations: [],
    },
    keys: { keys: [{ accountUuid: ALEX, connection: "connected" }], legacy: null },
    roster: {
      home: PERSONAL,
      remoteControlAtStartup: true,
      organizations: [
        {
          ...workspace(PERSONAL, "Personal", "Max plan"),
          provider: undefined,
        },
        workspace(NORTHWIND, "Business plan", "Business plan"),
        workspace(UNI, "Workspace 5e2d3b8f", null),
      ],
    },
    settings: BOTH,
    trackedProviders: ["anthropic", "openai"],
    chatgpt: {
      memberships: [status(USER, NORTHWIND, { home: true }), status(USER, UNI)],
      codexBinary: { kind: "found", path: "/usr/local/bin/codex", version: "0.172.0" },
      codexHomes: ["/srv/codex-a/.codex"],
      codexPaths: undefined,
      ...chatgpt,
    },
    sources: { accounts: [] },
    gateways: { gateways: [] },
    hub: { hubSourced: false, hubHost: null, autoHeal: true },
    lastOpenedAt: null,
    display: { tz: "UTC", timeFormat: "24h" },
    nowMs: NOW,
    ...more,
  };
}
