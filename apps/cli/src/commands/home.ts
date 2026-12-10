import {
  type AccountEntry,
  accountLabel,
  ACCOUNTS_PATH,
  type AccountsResponse,
  accountsResponseSchema,
  DEFAULT_TRACKED_PROVIDERS,
  type HomeMembership,
  homeMembershipOf,
  homeMembershipPatch,
  OPENAI_PROVIDER,
  ORGANIZATIONS_PATH,
  type OrganizationsResponse,
  organizationsResponseSchema,
  type Provider,
  PROVIDER_NAMES,
  providerOf,
  rosterHomeOf,
  SCOPE_ALL,
  SCOPE_HOME,
  type Settings,
  trackedAccountListFor,
  trackedOrganizationSet,
} from "@maxprice/shared";
import { terminalText } from "@maxprice/usage-core/terminal-text";
import type { Daemon } from "../daemon-client";
import { CliError, EXIT, usageError } from "../exit";
import type { Io, Parsed } from "../main";
import {
  accountArgument,
  accountShortId,
  parseProvider,
  resolveAccount,
  resolveOrganization,
  shortId,
} from "../names";
import type { Env } from "../paths";
import { accountText, membershipText } from "../render/accounts";
import { organizationText } from "../render/organizations";
import { scopeFlagsText } from "../report-request";
import { readSettingsObject } from "../settings";
import {
  type Decision as EditDecision,
  editAndWait,
  type EditDeps,
  read,
  readyDaemon,
  rosterRewalking,
  trackingSettings,
  type Watch,
} from "../tracking-edit";

// `maxprice home` and `maxprice home set --account <a> --org <o>` (ADR-0140
// §5): Settings › Accounts' Home select on the command line. `home` prints the
// Home membership, one line per Provider; `set` chooses one by §1's flags and
// writes the Desktop's patch (`homeMembershipPatch`) under the settings lock,
// then waits as `org track` does. The old Home's Account and Organization
// join the tracked lists, so moving Home excludes nothing; choosing a
// Membership whose Organization is Excluded tracks it in the same write.
// Each Provider has its own Home membership (ADR-0136 §5): `home` prints one
// line per Tracked provider, and `set` moves the Home of the Provider its
// names resolve under, or `--provider` names (#827).

const HELP = "maxprice home --help";

function usage(message: string): CliError {
  return usageError(message, HELP);
}

type Tracking = Pick<
  Settings,
  "homeMemberships" | "trackedOrganizations" | "trackedAccounts" | "claudeAccountsPending"
>;

type Target = { provider: Provider; account: AccountEntry; organizationUuid: string };

type Decision = EditDecision<Partial<Tracking>>;

type Daemons = { roster: OrganizationsResponse; accounts: AccountsResponse };

async function readBoth(daemon: Daemon): Promise<Daemons> {
  const [roster, accounts] = await Promise.all([
    read(daemon, ORGANIZATIONS_PATH, organizationsResponseSchema),
    read(daemon, ACCOUNTS_PATH, accountsResponseSchema),
  ]);
  return { roster, accounts };
}

// Whether the Account is tracked: the file's set, the list unioned with its
// Provider's Home membership's Account, or the daemon's while the file names
// none yet, as a report's Scope reads it.
function accountTracked(entry: AccountEntry, settings: Tracking): boolean {
  const list = trackedAccountListFor(settings, providerOf(entry));
  if (list === null) return entry.tracked;
  if (homeMembershipOf(settings, providerOf(entry))?.accountUuid === entry.key) return true;
  return list.includes(entry.key);
}

// As in Settings, a Home membership's Account is tracked and is no Pending
// account: a Pending key never leaves this machine, and a Home membership is
// published (ADR-0136 §5).
function accountRefusal(
  entry: AccountEntry,
  settings: Tracking,
  accounts: readonly AccountEntry[],
): CliError | null {
  if (entry.accountUuid === null) {
    // A ChatGPT Pending account is a Gateway credential's email, which
    // nothing on this machine ever joins to a ChatGPT user (#843).
    if (entry.provider === OPENAI_PROVIDER) {
      return new CliError(
        EXIT.FAILURE,
        `${accountText(entry)} is a ChatGPT Pending account, seen only through a Gateway, ` +
          "which cannot be Home: no Codex session on this machine names its Account",
      );
    }
    return new CliError(
      EXIT.FAILURE,
      `${accountText(entry)} is a Pending account, which cannot be Home until a key or a ` +
        "login names its Account",
      [{ label: "Connect its key:", command: "maxprice key set" }],
    );
  }
  if (!accountTracked(entry, settings)) {
    return new CliError(EXIT.FAILURE, `${accountText(entry)} is excluded; track it first`, [
      {
        label: "Track it:",
        command: `maxprice account track ${accountArgument(entry, accounts)}`,
      },
    ]);
  }
  return null;
}

// §1's flags, one value each: a name, `home` (that side of the Home
// membership) or `all` (any, as a flag left out). Both named choose one
// Membership the Account holds, its Organization Excluded or not; one left
// out must leave exactly one tracked Membership. A name matching nothing or
// several, and any other match, exits 2; an Account that is excluded or
// Pending exits 1.
function resolveTarget(
  flags: { account: string | undefined; org: string | undefined },
  provider: Provider,
  settings: Tracking,
  daemons: Daemons,
): Target {
  // Only the Provider's own Accounts and Organizations: a Home membership is
  // one Provider's (ADR-0136 §5).
  const roster = {
    ...daemons.roster,
    organizations: daemons.roster.organizations.filter((e) => providerOf(e) === provider),
  };
  const home = homeMembershipOf(settings, provider);
  const all = daemons.accounts.accounts.filter((e) => providerOf(e) === provider);
  let account: AccountEntry | null = null;
  if (flags.account === SCOPE_HOME) {
    account = all.find((entry) => entry.key === home?.accountUuid) ?? null;
    if (account === null) {
      throw new CliError(
        EXIT.USAGE,
        "the Home membership's Account is not known; name the Account",
      );
    }
  } else if (flags.account !== undefined && flags.account !== SCOPE_ALL) {
    account = resolveAccount(flags.account, all);
  }
  let organization: string | null = null;
  if (flags.org === SCOPE_HOME) organization = home?.organizationUuid ?? null;
  else if (flags.org !== undefined && flags.org !== SCOPE_ALL) {
    organization = resolveOrganization(flags.org, roster.organizations).uuid;
  }
  if (account !== null) {
    const refusal = accountRefusal(account, settings, all);
    if (refusal !== null) throw refusal;
  }
  if (account !== null && organization !== null) {
    if (!account.memberships.some((m) => m.organizationUuid === organization)) {
      const row = roster.organizations.find((entry) => entry.uuid === organization);
      const org = row === undefined ? shortId(organization) : organizationText(row);
      throw new CliError(EXIT.USAGE, `${accountText(account)} has no Membership in ${org}`);
    }
    return { provider, account, organizationUuid: organization };
  }

  const trackedOrganizations = trackedOrganizationSet(settings, home);
  const candidates: Target[] = [];
  for (const entry of account === null ? all : [account]) {
    if (!accountTracked(entry, settings)) continue;
    for (const { organizationUuid } of entry.memberships) {
      if (organization !== null && organizationUuid !== organization) continue;
      if (trackedOrganizations !== null && !trackedOrganizations.has(organizationUuid)) continue;
      candidates.push({ provider, account: entry, organizationUuid });
    }
  }
  const named = scopeFlagsText({
    accounts: flags.account === undefined ? [] : [flags.account],
    orgs: flags.org === undefined ? [] : [flags.org],
  });
  if (candidates.length === 0) {
    throw new CliError(EXIT.USAGE, `no tracked Membership matches ${named}`, [
      "Name both --account and --org to choose a Membership in an Excluded organization.",
    ]);
  }
  if (candidates.length > 1) {
    throw new CliError(
      EXIT.USAGE,
      `${named} names ${candidates.length} tracked Memberships; name one with --account and --org`,
      candidates.map(
        (c) =>
          `${membershipText(c.organizationUuid, c.account, daemons.roster)}  ` +
          `${shortId(c.organizationUuid)} · ${accountShortId(c.account)}`,
      ),
    );
  }
  const only = candidates[0]!;
  const refusal = accountRefusal(only.account, settings, all);
  if (refusal !== null) throw refusal;
  return only;
}

// The Provider whose Home `set` moves: `--provider`'s; else the one its named
// Account or Organization resolves under (a name is matched among both,
// ADR-0156 §4); else, with only `home` and `all`, the one Tracked provider,
// or Claude's on a machine that tracks Claude alone. With both tracked and no
// name, it is asked for.
function targetProvider(
  flags: { account: string | undefined; org: string | undefined },
  provider: Provider | null,
  { roster, accounts }: Daemons,
): Provider {
  if (provider !== null) return provider;
  const named = (value: string | undefined): value is string =>
    value !== undefined && value !== SCOPE_HOME && value !== SCOPE_ALL;
  const account = named(flags.account)
    ? providerOf(resolveAccount(flags.account, accounts.accounts))
    : null;
  const org = named(flags.org)
    ? providerOf(resolveOrganization(flags.org, roster.organizations))
    : null;
  // A Membership is one Provider's: names under two Providers hold none.
  if (account !== null && org !== null && account !== org) {
    throw new CliError(
      EXIT.USAGE,
      `--account names a ${PROVIDER_NAMES[account]} Account and --org a ` +
        `${PROVIDER_NAMES[org]} Organization; a Membership is one Provider's`,
    );
  }
  if (account !== null) return account;
  if (org !== null) return org;
  const tracked = roster.providers ?? DEFAULT_TRACKED_PROVIDERS;
  if (tracked.length === 1) return tracked[0]!;
  throw usage("both Providers are tracked; name the Home's with --provider claude or chatgpt");
}

function sameMembership(home: HomeMembership | null, target: Target): boolean {
  return (
    home !== null &&
    home.organizationUuid === target.organizationUuid &&
    home.accountUuid === target.account.accountUuid
  );
}

// With no Home the daemon resolves no tracked set and excludes nothing; the
// daemon saves the Home it chooses at its first scan (ADR-0122 §3). ChatGPT's
// is picked once a Codex session names a workspace (ADR-0153 §5).
function noHome(provider: Provider): CliError {
  return new CliError(
    EXIT.FAILURE,
    provider === OPENAI_PROVIDER
      ? "ChatGPT has no Home membership yet; one is picked once a Codex session on this " +
          "machine names a workspace"
      : "there is no Home membership yet, so every Account and Organization is counted; " +
          "an edit needs a Home",
  );
}

// ChatGPT's tracked Accounts are its Home's unioned with the list, which a
// file that predates Accounts does not name yet: moving its Home then would
// leave the old Home's Account excluded, and writing a list for it would
// narrow Claude's, so it waits for the daemon's seed (ADR-0136 §8).
function noAccountList(): CliError {
  return new CliError(
    EXIT.FAILURE,
    "settings.json names no tracked Accounts yet; the daemon saves them after its first scan",
  );
}

// The guards against the file as read, the first time and under the lock:
// no Home yet, the Account excluded meanwhile, and the target already Home.
function decide(settings: Tracking, target: Target, daemons: Daemons): Decision {
  if (homeMembershipOf(settings, target.provider) === null) {
    return { kind: "refuse", error: noHome(target.provider) };
  }
  // ChatGPT's Home needs a list to keep its old Account tracked in; Claude's
  // waits while its seed is still to come over a list ChatGPT's edits
  // started, which a Claude move would otherwise write over (#827).
  if (
    trackedAccountListFor(settings, target.provider) === null &&
    (target.provider === OPENAI_PROVIDER || settings.claudeAccountsPending === true)
  ) {
    return { kind: "refuse", error: noAccountList() };
  }
  const refusal = accountRefusal(target.account, settings, daemons.accounts.accounts);
  if (refusal !== null) return { kind: "refuse", error: refusal };
  const patch = homeMembershipPatch(
    settings,
    target.organizationUuid,
    target.account.accountUuid!,
    target.provider,
  );
  if (patch !== null) return { kind: "write", patch };
  return {
    kind: "answer",
    line: `${membershipText(target.organizationUuid, target.account, daemons.roster)} is already Home`,
  };
}

// The wait, as `org track`'s: until the daemon shows the change (its
// roster's Home is the Organization, and its Account listing's Home Account
// the Account) and nothing is re-walking. Once the file's Home membership is
// another, a later edit replaced it.
function homeWatch(target: Target, daemon: Daemon): Watch<Daemons> {
  return {
    read: () => readBoth(daemon),
    rewalking: ({ roster }) => rosterRewalking(roster),
    shows: ({ roster, accounts }) => {
      const account = accounts.accounts.find(
        (entry) => entry.key === target.account.key && providerOf(entry) === target.provider,
      );
      return (
        rosterHomeOf(roster, target.provider) === target.organizationUuid && account?.home === true
      );
    },
    holds: (settings) => sameMembership(homeMembershipOf(settings, target.provider), target),
  };
}

// The old Home as the outcome names it: its Membership, or its Organization
// alone while its Account is not known.
function oldHomeText(old: HomeMembership, daemons: Daemons): string {
  if (old.accountUuid === null) {
    const row = daemons.roster.organizations.find((e) => e.uuid === old.organizationUuid);
    return row === undefined ? shortId(old.organizationUuid) : terminalText(row.label);
  }
  const entry = daemons.accounts.accounts.find((e) => e.key === old.accountUuid);
  return membershipText(
    old.organizationUuid,
    entry ?? { label: accountLabel(old.accountUuid, null) },
    daemons.roster,
  );
}

async function set(
  flags: { account: string | undefined; org: string | undefined },
  flagProvider: Provider | null,
  io: Io,
  env: Env,
  deps: EditDeps,
): Promise<number> {
  const daemon = await readyDaemon(io, env);
  const daemons = await readBoth(daemon);
  const first = trackingSettings(readSettingsObject(env), env);
  const provider = targetProvider(flags, flagProvider, daemons);
  if (homeMembershipOf(first, provider) === null) throw noHome(provider);
  const target = resolveTarget(flags, provider, first, daemons);
  const before = await editAndWait(
    {
      first,
      decide: (settings) => decide(settings, target, daemons),
      apply: (raw, patch) => {
        const { trackedAccounts, ...rest } = patch;
        Object.assign(raw, rest);
        // A file that names no tracked Accounts yet keeps naming none: the
        // daemon's seed fills it (ADR-0136 §8), and an absent list is not
        // written as a null one.
        if (trackedAccounts !== null) raw.trackedAccounts = trackedAccounts;
      },
      watch: homeWatch(target, daemon),
    },
    io,
    env,
    deps,
  );
  if (before === null) return EXIT.OK;
  const tracked = trackedOrganizationSet(before, homeMembershipOf(before, provider));
  const row = daemons.roster.organizations.find(
    (e) => e.uuid === target.organizationUuid && providerOf(e) === provider,
  );
  if (tracked !== null && !tracked.has(target.organizationUuid)) {
    io.stdout.write(
      `Tracked ${row === undefined ? shortId(target.organizationUuid) : organizationText(row)}\n`,
    );
  }
  const old = homeMembershipOf(before, provider)!;
  io.stdout.write(
    `${membershipText(target.organizationUuid, target.account, daemons.roster)} is Home; ` +
      `${oldHomeText(old, daemons)} stays tracked\n`,
  );
  return EXIT.OK;
}

// The Home membership's line for one Provider: its Organization and the
// Account the listing marks Home, or that there is none yet.
function homeText(provider: Provider, roster: OrganizationsResponse, accounts: AccountsResponse) {
  const home = rosterHomeOf(roster, provider);
  const account =
    accounts.accounts.find((entry) => entry.home && providerOf(entry) === provider) ?? null;
  return home === null ? "no Home membership yet" : membershipText(home, account, roster);
}

// `home`: the Home membership, one line per Tracked provider, as the daemon
// reads it: the Organization its roster names Home (the persisted one, else
// its seed), and the Account its listing marks Home.
async function show(json: boolean, io: Io, env: Env): Promise<number> {
  const daemon = await readyDaemon(io, env);
  const [roster, accounts] = await Promise.all([
    daemon.request(ORGANIZATIONS_PATH, organizationsResponseSchema),
    daemon.request(ACCOUNTS_PATH, accountsResponseSchema),
  ]);
  if (json) {
    // No one route holds the Home membership: the roster names its
    // Organization, and the Account listing its Account while it is known.
    io.stdout.write(`{"organizations":${roster.text},"accounts":${accounts.text}}`);
    return EXIT.OK;
  }
  const providers = roster.data.providers ?? DEFAULT_TRACKED_PROVIDERS;
  const width = Math.max(...providers.map((p) => PROVIDER_NAMES[p].length));
  for (const provider of providers) {
    const name = PROVIDER_NAMES[provider].padEnd(width);
    io.stdout.write(`${name}  ${homeText(provider, roster.data, accounts.data)}\n`);
  }
  return EXIT.OK;
}

// One value for a flag `home set` takes once.
function single(values: unknown, flag: string): string | undefined {
  const list = (values as string[] | undefined) ?? [];
  if (list.length > 1) throw usage(`home set takes one ${flag}`);
  return list[0];
}

export async function home(
  parsed: Parsed,
  io: Io,
  env: Env = process.env,
  deps: EditDeps = {},
): Promise<number> {
  const [verb, ...rest] = parsed.positionals;
  const json = parsed.values.json === true;
  const given = (parsed.values.account ?? parsed.values.org) !== undefined;
  const token = parsed.values.provider as string | undefined;
  if (verb === undefined) {
    if (given) throw usage("--account and --org are for home set only");
    if (token !== undefined) throw usage("--provider is for home set only");
    return await show(json, io, env);
  }
  if (verb !== "set") throw usage(`unknown home command '${verb}'`);
  if (json) throw usage("--json is for home only, not home set");
  if (rest.length > 0) {
    throw usage("home set takes no argument; name the Membership with --account and --org");
  }
  const account = single(parsed.values.account, "--account");
  const org = single(parsed.values.org, "--org");
  if (account === undefined && org === undefined) {
    throw usage("home set needs --account, --org or both");
  }
  const provider = token === undefined ? null : parseProvider(token, HELP);
  return await set({ account, org }, provider, io, env, deps);
}
