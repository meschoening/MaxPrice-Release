import { posix } from "node:path";
import {
  type AccountEntry,
  accountFilterSummary,
  accountFilterVisible,
  ACCOUNTS_PATH,
  type AccountsResponse,
  accountsResponseSchema,
  buildIdentityIndex,
  buildReportUrl,
  buildScopeHeadUrl,
  buildUsageCurrentUrl,
  deriveProjectName,
  expandMachineFilter,
  expandProjectFilter,
  foldMachines,
  foldProjectRows,
  type HomeMembership,
  homeMembershipOf,
  type IdentityIndex,
  isMultiOrganization,
  isoFromYmd,
  machineUiEnabled,
  normalize,
  organizationLabel,
  organizationLabelMap,
  ORGANIZATIONS_PATH,
  organizationsResponseSchema,
  parentProjectSlug,
  PROJECT_IDENTITY_PATH,
  type ProjectGroup,
  projectsResponseSchema,
  RANGE_LABEL,
  type ReportQueryInput,
  type ResolvedScope,
  resolveDateRange,
  resolveScope,
  resolveWeekWindow,
  SCOPE_ALL,
  SCOPE_HOME,
  scopeHasMembership,
  scopeHeadResponseSchema,
  scopeMembershipSet,
  type ScopeQueryParams,
  scopeStateOf,
  type ScopeState,
  type Settings,
  settledHeadOrganization,
  shortMachineId,
  type SidecarMachinesResponse,
  sidecarMachinesResponseSchema,
  sidecarProjectIdentityResponseSchema,
  slugFromPath,
  type OrganizationEntry,
  type TrackedMembership,
  trackedAccountSet,
  trackedScopeMemberships,
  usageCurrentSchema,
  dailyResponseSchema,
  ANTHROPIC_PROVIDER,
  canonicalProviders,
  type EventProvider,
  modelFamilyNamed,
  OPENAI_PROVIDER,
  type OpenaiScopeState,
  type Provider,
  PROVIDER_MODEL_FAMILIES,
  PROVIDER_NAMES,
  providerNamed,
  providerOf,
  providerOfToken,
  PROVIDERS,
  type ProviderScopeAxes,
  type ProviderScopeState,
  providerScopeSummary,
  providerToken,
  requestScope,
  resolveTrackedProviders,
  rosterHomeOf,
} from "@maxprice/shared";
import { type Daemon, type Stderr, waitForStatus } from "./daemon-client";
import { CliError, EXIT, usageError } from "./exit";
import {
  accountArgument,
  organizationArgument,
  resolveAccount,
  resolveName,
  resolveOrganization,
  shellWord,
} from "./names";
import { type Env, home as homeDir } from "./paths";
import type { ReportContext } from "./render/table";

// The flags every report shares (`--since`, `--until`, `--model`,
// `--project`, `--machine`, `--account`, `--org`, `--json`), turned into the
// filter state the Desktop's shared URL builders take (ADR-0118 §7): the same
// since/until, `mode`, `tz`, project, model, machine, `account` and
// `organization` values the renderer would send for the same selection, so a
// report's route answers exactly what it answers the Desktop.
//
// - The range defaults to this week, following the Week setting.
// - The Scope defaults to all accounts, as the Desktop client's does
//   (ADR-0172 §3): no `--account` and no `--org` reads as `--account all
//   --org all`. The Desktop's persisted `scope` is never read (ADR-0122 §4);
//   `--account` and `--org` name one invocation's (ADR-0140 §1), and `home`
//   on either names the Home membership.
// - The time zone is the `timezone` setting, or the invoking shell's when it
//   is unset (ADR-0122 §2; `parseSettings` resolves it in this process).
//
// The request also carries what the reports render with: the resolved Scope
// and its Memberships, the header's scope label, the Organization and
// Account labels, and, when the report asks for them, the Machine directory
// and the Identity directory's index. Each is read at most once, and
// `--machine` and `--project` resolve against the same reading.

export type ReportFlags = {
  // YYYYMMDD local dates; null when neither flag is given, which is this week.
  range: { since?: string; until?: string } | null;
  // Model families, as the Desktop's model filter holds them.
  models: string[];
  projects: string[];
  machines: string[];
  // The Scope's two axes as named (ADR-0140 §1): `all`, `home` or a name,
  // each list in the order given, repeats dropped; empty when unnamed.
  accounts: string[];
  orgs: string[];
  // Its third, the Provider axis (ADR-0156 §3): `claude`, `chatgpt` or
  // `all`, in the order given, repeats dropped; empty when unnamed.
  providers: string[];
  json: boolean;
};

// The Scope half of a report's request (ADR-0140 §1): the params the routes
// take for it, what it resolves to, and what the reports render it with.
export type ScopeRequest = {
  // The daemon's Organization roster, or empty when nothing needed it.
  roster: readonly OrganizationEntry[];
  // Whether more than one Organization is tracked.
  multi: boolean;
  // GET /api/accounts, read when `--account` names an Account or settings
  // track two or more Accounts; null otherwise. Its tracked entries decide
  // the multi-Membership world (`multiAccount`).
  accounts: AccountsResponse | null;
  // That answer's body as the daemon sent it, for a `--json` that prints
  // what it read (`live`'s); null when it was not read.
  accountsText: string | null;
  // Two or more Accounts are tracked (`accountFilterVisible`): the Desktop
  // shows its Account filter, and the per-Membership views switch on.
  multiAccount: boolean;
  // The routes' Scope params: the Account keys and Organization uuids the
  // flags name, `all` and `home` as given, sent only when they name another
  // Scope than the default, so no flag and every spelling of the Home
  // membership send none; and the Providers `--provider` and `--model`
  // narrow it to (ADR-0156 §3, ADR-0157 §5), sent only when they leave a
  // Tracked provider out.
  params: Pick<ScopeQueryParams, "account" | "organization" | "provider">;
  // The Providers the Scope spans (ADR-0156 §2, §5), in the canonical order:
  // those it holds a tracked Membership of, or usage whose Account is not
  // known. Both show the Provider columns and the header's Provider labels.
  providers: readonly Provider[];
  // The Providers the flags select whose share of the Scope its names leave
  // standing: those whose limits `live` prints. A Provider with no Home
  // membership yet is among them, as its share narrows nothing.
  shares: readonly Provider[];
  // The Memberships the Account(s) column reads (`account-column.ts`): while
  // the Scope spans both Providers, every tracked one it holds; otherwise
  // its one Provider's multi-Membership set, `memberships` for Claude's.
  accountMemberships: TrackedMembership[];
  // The Provider of each Account by key, while the Scope spans both
  // Providers; empty otherwise.
  accountProviders: ReadonlyMap<string, Provider>;
  // While the Scope spans both Providers, the Organizations whose usage of
  // an Account not known it holds, each Provider's; null otherwise, where
  // the Account(s) column reads them off `scope` as it always did.
  unknownOrganizations: readonly string[] | null;
  // What the Scope resolves against, and to, by the daemon's own rule
  // (`resolveScope`).
  state: ScopeState;
  scope: ResolvedScope;
  // The Scope's tracked Claude Memberships while two or more Claude Accounts
  // are tracked (`scopeMembershipSet`), most-used ordering's input; empty
  // otherwise, as on the Desktop.
  memberships: TrackedMembership[];
  // The Account labels by key; empty when /api/accounts was not read.
  accountLabels: ReadonlyMap<string, string>;
  // The Scope's head Organization (`scope-head.ts`): whose usage current a
  // one-Membership surface reads. Undefined with no Home.
  quotaOrganization: string | undefined;
  // The Scope holds every tracked Membership, and more than one.
  isAll: boolean;
  // The Scope spans two or more Organizations (`spansOrganizations`): the
  // Organization(s) column of `projects` and `sessions` shows.
  spansOrganizations: boolean;
  // The header's scope label, or null while one Organization and one
  // Account are tracked.
  scopeLabel: string | null;
};

export type ReportRequest = {
  input: ReportQueryInput;
  // The header's range label.
  rangeLabel: string;
  // The header's scope label, or null while one Organization and one
  // Account are tracked.
  scopeLabel: string | null;
  // The Scope holds every tracked Membership; over a one-member tracked set,
  // All is Home.
  isAll: boolean;
  // The Scope spans two or more Organizations: the Organization(s) column
  // shows (ADR-0140 §3).
  spansOrganizations: boolean;
  // The roster's Organization labels by uuid; empty when no roster was read.
  labels: ReadonlyMap<string, string>;
  // The daemon's Organization roster (plans and Window states), or empty
  // when nothing needed it.
  roster: readonly OrganizationEntry[];
  // The Scope as `ScopeRequest` holds it: the resolved Scope, what it
  // resolved against, its tracked Memberships (empty unless two or more
  // Accounts are tracked), the Account labels by key and /api/accounts'
  // answer when it was read, and its head Organization.
  scope: ResolvedScope;
  scopeState: ScopeState;
  memberships: TrackedMembership[];
  multiAccount: boolean;
  accountLabels: ReadonlyMap<string, string>;
  accounts: AccountsResponse | null;
  quotaOrganization: string | undefined;
  // The Providers the Scope spans, the Account(s) column's Memberships and
  // each one's Account's Provider, as `ScopeRequest` holds them.
  providers: readonly Provider[];
  accountMemberships: TrackedMembership[];
  accountProviders: ReadonlyMap<string, Provider>;
  unknownOrganizations: readonly string[] | null;
  // The Machine directory while the machine axis is on and the report or
  // `--machine` needed it; null otherwise.
  machines: SidecarMachinesResponse | null;
  // The Identity directory's index once the probes have settled, when the
  // report or `--project` needed it; null otherwise.
  identity: IdentityIndex | null;
  // The Provider of a model a row names (ADR-0157 §3): while the Scope spans
  // both Providers and the report asked, ChatGPT's for every model its
  // ChatGPT share used in the range, else Claude's; otherwise the one
  // Provider the Scope spans.
  modelProvider: (model: string) => Provider;
};

// What a report reads beyond its filter state.
export type ReportRequestOptions = {
  // The Machine directory, for a Machine column while the machine axis is on.
  machineDirectory?: boolean;
  // The Identity directory's index, to fold projects.
  identity?: boolean;
  // Which Provider each model is, for rows that name no Provider per model
  // (a day; a project both Providers worked on), while the Scope spans both.
  modelProviders?: boolean;
};

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function strings(value: unknown): string[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? (value as string[]) : [value as string];
}

const DATE = /^(\d{4})(\d{2})(\d{2})$|^(\d{4})-(\d{2})-(\d{2})$/;

// `YYYYMMDD` or `YYYY-MM-DD`, a real calendar date, as the YYYYMMDD local
// date the routes take.
function parseDate(flag: string, value: string, help: string): string {
  const m = DATE.exec(value);
  const [y, mo, d] = m === null ? [] : m[1] ? [m[1], m[2], m[3]] : [m[4], m[5], m[6]];
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (
    m === null ||
    date.getUTCFullYear() !== Number(y) ||
    date.getUTCMonth() !== Number(mo) - 1 ||
    date.getUTCDate() !== Number(d)
  ) {
    throw usageError(`${flag} takes a date, YYYYMMDD or YYYY-MM-DD: '${value}'`, help);
  }
  return `${y}${mo}${d}`;
}

// Each Provider's Model families as the help and the usage error list them
// (ADR-0157 §4): `Fable, Opus, Sonnet or Haiku (Claude); Astra, Sol, Terra
// or Luna (ChatGPT)`.
const MODEL_FAMILIES_TEXT = PROVIDERS.map((provider) => {
  const families = PROVIDER_MODEL_FAMILIES[provider];
  const listed = `${families.slice(0, -1).join(", ")} or ${families[families.length - 1]}`;
  return `${listed} (${PROVIDER_NAMES[provider]})`;
}).join("; ");

function parseModel(value: string, help: string): string {
  const named = modelFamilyNamed(value);
  if (named === null) {
    throw usageError(
      `--model takes a model family, one of ${MODEL_FAMILIES_TEXT}: '${value}'`,
      help,
    );
  }
  return named.family;
}

// One `--provider`: `claude`, `chatgpt` or `all`, exact.
function parseProviderToken(value: string, help: string): string {
  if (value === SCOPE_ALL || providerOfToken(value) !== null) return value;
  throw usageError(`--provider takes claude, chatgpt or all: '${value}'`, help);
}

// Every Provider `--provider` names, `all` aside.
function explicitProviders(tokens: readonly string[]): Provider[] {
  return canonicalProviders(tokens.flatMap((token) => providerOfToken(token) ?? []));
}

// The Providers `--provider` selects, or null while it names none or `all`.
function namedProviders(tokens: readonly string[]): Provider[] | null {
  if (tokens.length === 0 || tokens.includes(SCOPE_ALL)) return null;
  return explicitProviders(tokens);
}

// A family `--model` names belongs to one Provider, which `--provider` must
// select (ADR-0157 §5): `--provider claude --model sol` names nothing.
function checkModelProviders(
  models: readonly string[],
  providers: readonly string[],
  help: string,
) {
  const named = namedProviders(providers);
  if (named === null) return;
  for (const family of models) {
    const provider = modelFamilyNamed(family)!.provider;
    if (!named.includes(provider)) {
      throw usageError(
        `${family.toLowerCase()} is a ${PROVIDER_NAMES[provider]} model family, and --provider ` +
          `names only ${named.map(providerToken).join(" and ")}`,
        help,
      );
    }
  }
}

function nonEmpty(flag: string, values: string[], help: string): string[] {
  if (values.some((v) => v === "")) throw usageError(`${flag} takes a name`, help);
  return values;
}

// Every check that needs no daemon, so a bad flag exits 2 before connecting.
// `help` is the command's help, which a usage error names.
export function parseReportFlags(values: Record<string, unknown>, help: string): ReportFlags {
  const since =
    values.since === undefined ? undefined : parseDate("--since", values.since as string, help);
  const until =
    values.until === undefined ? undefined : parseDate("--until", values.until as string, help);
  if (since !== undefined && until !== undefined && until < since) {
    throw usageError(`--until ${isoFromYmd(until)} is before --since ${isoFromYmd(since)}`, help);
  }
  const models = unique(strings(values.model).map((m) => parseModel(m, help)));
  const providers = unique(strings(values.provider).map((p) => parseProviderToken(p, help)));
  checkModelProviders(models, providers, help);
  return {
    range:
      since === undefined && until === undefined
        ? null
        : { ...(since === undefined ? {} : { since }), ...(until === undefined ? {} : { until }) },
    models,
    projects: unique(nonEmpty("--project", strings(values.project), help)),
    machines: unique(nonEmpty("--machine", strings(values.machine), help)),
    accounts: unique(nonEmpty("--account", strings(values.account), help)),
    orgs: unique(nonEmpty("--org", strings(values.org), help)),
    providers,
    json: values.json === true,
  };
}

// The header's range label: the Desktop's `RANGE_LABEL` for this week, else
// the flags' own dates.
export function rangeLabel(range: ReportFlags["range"]): string {
  if (range === null) return RANGE_LABEL.week;
  const { since, until } = range;
  if (since !== undefined && until !== undefined) {
    return since === until ? isoFromYmd(since) : `${isoFromYmd(since)} – ${isoFromYmd(until)}`;
  }
  return since !== undefined ? `since ${isoFromYmd(since)}` : `through ${isoFromYmd(until!)}`;
}

// This week as the Desktop resolves it (`useWeekWindow`): the Week setting,
// anchored on the Quota organization's weekly reset in limit-reset mode.
async function thisWeek(
  daemon: Daemon,
  settings: Settings,
  quotaOrganization: string | undefined,
  now: number,
  stderr: Stderr,
): Promise<{ since?: string; until?: string }> {
  const tz = settings.timezone;
  if (settings.week.mode === "limitReset") await waitForUsageHistory(daemon, stderr);
  const resetAt =
    settings.week.mode === "limitReset"
      ? (await daemon.request(buildUsageCurrentUrl("", quotaOrganization), usageCurrentSchema)).data
          .weeklyResetAt
      : null;
  return resolveDateRange("week", tz, resolveWeekWindow(settings.week, resetAt, now, tz));
}

function isPath(value: string): boolean {
  // Neither a folder name nor a Claude Code slug can contain a POSIX separator.
  return (
    value.includes("/") || value === "~" || value === "." || value === ".." || isWindows(value)
  );
}

// Another machine's absolute path, as the Path column and the hints below show it.
function isWindows(value: string): boolean {
  return /^[A-Za-z]:\\/.test(value);
}

// A project's directory as the parent slug the Desktop's project filter holds
// (ADR-0061): a worktree's path names its project. The Headless client runs
// on Linux, so the path is a POSIX one, wherever its pure tests run.
function projectSlugOfPath(path: string, env: Env): string {
  if (isWindows(path)) return parentProjectSlug(slugFromPath(path.replace(/\\+$/, "")));
  const expanded = path === "~" || path.startsWith("~/") ? homeDir(env) + path.slice(1) : path;
  return parentProjectSlug(slugFromPath(posix.resolve(expanded)));
}

// A project by its path (`/…`, `~/…`, `./…`, `repos/foo`), its slug, or its folder name
// among the projects with usage in this range, which are the Desktop's
// project filter options (`buildProjectOptions` folds the same rows).
function resolveProject(
  value: string,
  groups: readonly ProjectGroup[],
  index: IdentityIndex,
  env: Env,
): string {
  if (isPath(value)) return projectSlugOfPath(value, env);
  const bySlug = groups.find((g) => g.row.slug === value);
  if (bySlug !== undefined) return bySlug.row.slug;
  const named = groups.filter((g) => deriveProjectName(g.row.path) === value);
  if (named.length === 1) return named[0]!.row.slug;
  if (named.length > 1) {
    throw new CliError(
      EXIT.USAGE,
      `'${value}' names ${named.length} projects; give its path`,
      // A path that names this project and no other. Its own can fail to: Projects
      // of T3 Code worktrees alone can share the repo folder they are named after
      // (ADR-0178), and then one of its worktrees does.
      named.map(({ row, members }) => {
        const key = index.keyOf(row.slug);
        const names = (path: string) => index.keyOf(projectSlugOfPath(path, env)) === key;
        return [row, ...members].map((r) => r.path).find(names) ?? row.path;
      }),
    );
  }
  throw new CliError(EXIT.USAGE, `no project named '${value}' has usage in this range`, [
    "A project's path names it whether or not it has usage in the range.",
  ]);
}

// First history load only, including failure/absence. Unlike identity probes,
// this flag is never cleared, so connect's settled snapshot is sufficient.
export async function waitForUsageHistory(daemon: Daemon, stderr: Stderr): Promise<void> {
  if (!daemon.status.usageHistoryReady) {
    await waitForStatus(daemon, "usageHistoryReady", "loading usage history…", stderr);
  }
}

// The Identity directory's index, once this machine's identity probes have
// settled (#464).
async function settledIdentity(daemon: Daemon, stderr: Stderr): Promise<IdentityIndex> {
  // Always refresh: a watcher/rescan probe can start after connect's snapshot.
  // Each path has the prober's 30s deadline; whole rounds scale with path count.
  await waitForStatus(daemon, "identityReady", "probing project identity…", stderr);
  const identity = (
    await daemon.request(PROJECT_IDENTITY_PATH, sidecarProjectIdentityResponseSchema)
  ).data;
  return buildIdentityIndex(
    identity.rows,
    identity.self,
    identity.assertions,
    identity.directories,
  );
}

async function projectParams(
  values: readonly string[],
  index: IdentityIndex,
  daemon: Daemon,
  range: { since?: string; until?: string },
  scope: Pick<ReportQueryInput, "mode" | "tz" | "account" | "organization">,
  env: Env,
): Promise<string[]> {
  if (values.length === 0) return [];
  const groups = values.every(isPath)
    ? []
    : foldProjectRows(
        (
          await daemon.request(
            buildReportUrl("/api/projects", normalize({ ...range, ...scope })),
            projectsResponseSchema,
          )
        ).data.projects,
        index,
      );
  // ADR-0062: the selection widened across Repo identity, as `useProjectAxis` does.
  return expandProjectFilter(
    unique(values.map((value) => resolveProject(value, groups, index, env))),
    index,
  );
}

// The Machine directory, read only while the machine axis is on, as
// `useMachineAxis` reads it, and only when the report or `--machine` needs
// it. `--machine` with the axis off is refused.
async function machineDirectory(
  values: readonly string[],
  needed: boolean,
  daemon: Daemon,
  settings: Settings,
): Promise<SidecarMachinesResponse | null> {
  const on = machineUiEnabled({
    hubFleetReplica: settings.hubFleetReplica,
    hubUrl: settings.hubUrl,
    hubConnection: daemon.status.hubConnection,
  });
  if (!on && values.length > 0) {
    throw new CliError(
      EXIT.USAGE,
      "--machine needs the Fleet replica, which is off here: no Hub is joined, or fleet-replica is off",
    );
  }
  if (!on || (!needed && values.length === 0)) return null;
  return (await daemon.request("/api/machines", sidecarMachinesResponseSchema)).data;
}

// The machine filter, as `useMachineAxis` builds it: widened across merge
// aliases (ADR-0041).
function machineParams(values: readonly string[], directory: SidecarMachinesResponse): string[] {
  if (values.length === 0) return [];
  const folded = foldMachines(directory.machines, directory.self);
  const ids = values.map(
    (value) =>
      resolveName(value, folded, {
        noun: "machine",
        id: (m) => m.machineId,
        label: (m) => m.name,
        describe: (m) => `${m.name}  ${shortMachineId(m.machineId)}`,
      }).machineId,
  );
  return expandMachineFilter(unique(ids), directory.machines);
}

// --- The Scope (ADR-0140 §1, §2) ---------------------------------------------

const isToken = (name: string): boolean => name === SCOPE_ALL || name === SCOPE_HOME;

// What a Scope resolves against, as the daemon resolves it against the same
// file (`scopeStateOf`, the Desktop's rule): the Home membership, the daemon's
// while the file names none yet, and the tracked sets. Before the file names
// `trackedAccounts`, the daemon's own tracked Accounts, when read.
function scopeStateFor(
  settings: Settings,
  home: HomeMembership | null,
  accounts: AccountsResponse | null,
): ScopeState {
  const state = scopeStateOf(settings, home);
  const reported =
    accounts === null
      ? null
      : new Set(accounts.accounts.filter((a) => a.tracked).map((a) => a.key));
  return { ...state, trackedAccounts: state.trackedAccounts ?? reported };
}

// `<label> is excluded`, with the command that tracks it (ADR-0140 §1).
function excluded(label: string, command: string): CliError {
  return new CliError(EXIT.USAGE, `${label} is excluded`, [{ label: "Track it:", command }]);
}

// One `--org` as the routes' token: `all`, `home`, or a Tracked
// organization's uuid. An Organization that is not tracked here exits 2
// rather than read as Home the way the route's own resolution would; with
// no Home nothing is tracked to narrow to. `within` is the one Provider a
// name is matched among (ADR-0156 §4), null for each; `trackedOf` the
// tracked Organizations of the Provider whose Organization it names.
function organizationToken(
  name: string,
  roster: readonly OrganizationEntry[],
  trackedOf: (provider: Provider) => ReadonlySet<string> | null,
  within: Provider | null = null,
): string {
  if (isToken(name)) return name;
  const entry = resolveOrganization(name, roster, within);
  const label = organizationLabel(organizationLabelMap(roster), entry.uuid);
  const tracked = trackedOf(providerOf(entry));
  if (tracked === null) {
    throw new CliError(EXIT.USAGE, `${label} is not a Tracked organization on this machine`);
  }
  if (!tracked.has(entry.uuid)) {
    throw excluded(label, `maxprice org track ${organizationArgument(entry, roster)}`);
  }
  return entry.uuid;
}

// One `--account` as the routes' token: `all`, `home`, or a tracked
// Account's key (its uuid, or a Pending account's key, `pending:<hash>` or
// ChatGPT's `openai-pending:<hash>`). `within` as `organizationToken`'s.
function accountToken(
  name: string,
  accounts: readonly AccountEntry[],
  within: Provider | null = null,
): string {
  if (isToken(name)) return name;
  const entry = resolveAccount(name, accounts, within);
  if (!entry.tracked) {
    throw excluded(entry.label, `maxprice account track ${accountArgument(entry, accounts)}`);
  }
  return entry.key;
}

// An axis's tokens as sent: `all` alone when it is among them, since it
// already holds every other; otherwise each once, in order.
function axisTokens(tokens: readonly string[]): string[] {
  return tokens.includes(SCOPE_ALL) ? [SCOPE_ALL] : unique(tokens);
}

function sameScope(a: ProviderScopeAxes, b: ProviderScopeAxes): boolean {
  return (
    a.unknownAccount === b.unknownAccount &&
    a.organizations.join() === b.organizations.join() &&
    a.accounts.join() === b.accounts.join()
  );
}

// The flags as typed, for an error that names them.
export function scopeFlagsText(
  flags: Pick<ReportFlags, "accounts" | "orgs"> & Partial<Pick<ReportFlags, "providers">>,
): string {
  return [
    ...(flags.providers ?? []).map((p) => `--provider ${p}`),
    ...flags.accounts.map((a) => `--account ${shellWord(a)}`),
    ...flags.orgs.map((o) => `--org ${shellWord(o)}`),
  ].join(" ");
}

// Every tracked Organization is on the Scope's Organization axis.
function everyOrganization(scope: ResolvedScope, state: ScopeState): boolean {
  if (scope.organizations.length === 0) return true;
  const tracked = state.trackedOrganizations;
  return tracked !== null && [...tracked].every((uuid) => scope.organizations.includes(uuid));
}

// Whether the Scope spans two or more Organizations (ADR-0140 §3): while two
// or more Accounts are tracked, its Memberships do; otherwise, with no
// Membership set to read, its Organization axis covers two or more tracked
// Organizations, every one when it is left any or names `all`. So a
// one-Account install shows the column under `--org all` exactly as it did,
// and never under no flag, `--org home` or one `--org`.
function spansOrganizationsOf(
  scope: ResolvedScope,
  state: ScopeState,
  multi: boolean,
  multiAccount: boolean,
  memberships: readonly TrackedMembership[],
): boolean {
  if (multiAccount) return new Set(memberships.map((m) => m.organizationUuid)).size >= 2;
  return everyOrganization(scope, state) ? multi : scope.organizations.length >= 2;
}

// The header's label for a Scope's Memberships while two or more Accounts
// are tracked: the Desktop's Account filter trigger (`accountFilterSummary`)
// over the same selection, every tracked Account (in /api/accounts' order, as
// the menu lists them) with its tracked Memberships (`universe`).
function membershipsLabel(
  set: readonly TrackedMembership[],
  universe: readonly TrackedMembership[],
  accounts: readonly AccountEntry[],
  organizationLabels: ReadonlyMap<string, string>,
  isAll: boolean,
  unknown: boolean,
): string {
  const tokens = new Set(set.map((m) => m.token));
  return accountFilterSummary(
    accounts
      .filter((a) => a.tracked)
      .map((a) => ({
        label: a.label,
        memberships: universe
          .filter((m) => m.accountKey === a.key)
          .map((m) => ({
            label: organizationLabel(organizationLabels, m.organizationUuid),
            selected: tokens.has(m.token),
          })),
      })),
    isAll,
    unknown,
  );
}

// The header's label for a one-Account install's Scope, by its Organization
// axis alone, as the topbar's Organization chip names it: null while
// one Organization is tracked, All organizations, or the Organizations named.
function organizationsLabel(
  scope: ResolvedScope,
  state: ScopeState,
  multi: boolean,
  isAll: boolean,
  labels: ReadonlyMap<string, string>,
): string | null {
  if (!multi) return null;
  if (isAll || everyOrganization(scope, state)) return "All organizations";
  const named = scope.organizations.map((uuid) => organizationLabel(labels, uuid));
  if (named.length <= 2) return named.join(", ");
  return `${named.length} organizations`;
}

// The Scope `--provider`, `--account` and `--org` name (ADR-0140 §1,
// ADR-0156 §3), narrowed to the Providers `--model`'s families belong to
// (ADR-0157 §5), as the routes take it, checked before anything is asked: an
// Excluded provider (named, or owning a family named) exits 2 first; then a
// name that matches no Account or Organization, or several, an excluded one,
// and a Scope that holds no tracked Membership each exit 2.
//
// While ChatGPT is not tracked, the Scope is Claude's alone and resolves as
// it always did (`claudeScopeRequest`), asking what it always asked. While
// it is, the Scope spans the Providers it selects (`providerScopeRequest`).
export async function resolveScopeRequest(
  flags: Pick<ReportFlags, "accounts" | "orgs"> &
    Partial<Pick<ReportFlags, "providers" | "models">>,
  daemon: Daemon,
  settings: Settings,
): Promise<ScopeRequest> {
  // `typed` is what the user typed, for an error that names the flags;
  // `axes` has the default applied.
  const typed = { ...flags, providers: flags.providers ?? [], models: flags.models ?? [] };
  const axes = { ...typed, ...defaultScopeNames(flags) };
  const tracked = resolveTrackedProviders(settings.trackedProviders, PROVIDERS);
  const selected = selectProviders(axes, tracked);
  if (!tracked.includes(OPENAI_PROVIDER)) {
    return await claudeScopeRequest(axes, typed, daemon, settings);
  }
  return await providerScopeRequest(axes, typed, selected, tracked, daemon, settings);
}

// The Scope's Account and Organization names with the default applied
// (ADR-0172 §3): neither flag given is all accounts, both axes `all`, the
// Desktop client's `DEFAULT_SCOPE`, so a report opens on everything, as the
// app does. Either flag given is taken as named, `home` included.
function defaultScopeNames(
  flags: Pick<ReportFlags, "accounts" | "orgs">,
): Pick<ReportFlags, "accounts" | "orgs"> {
  if (flags.accounts.length > 0 || flags.orgs.length > 0) {
    return { accounts: flags.accounts, orgs: flags.orgs };
  }
  return { accounts: [SCOPE_ALL], orgs: [SCOPE_ALL] };
}

// The Providers the flags select among the Tracked ones: those `--provider`
// names (every Tracked one while it names none or `all`) that own a family
// `--model` names, when it names any. A Provider either names that is
// excluded here exits 2, `chatgpt is excluded`, with the line that tracks it.
function selectProviders(
  flags: Pick<ReportFlags, "providers" | "models">,
  tracked: readonly Provider[],
): Provider[] {
  const named = namedProviders(flags.providers);
  const families = flags.models.map((family) => modelFamilyNamed(family)!.provider);
  // Each Provider named is checked, one named beside `all` included.
  for (const provider of [...explicitProviders(flags.providers), ...families]) {
    if (!tracked.includes(provider)) {
      const token = providerToken(provider);
      throw excluded(token, `maxprice provider track ${token}`);
    }
  }
  const selected = (named ?? tracked).filter((provider) => tracked.includes(provider));
  return families.length === 0
    ? [...selected]
    : selected.filter((provider) => families.includes(provider));
}

// The Scope while Claude is the one Tracked provider: what the Headless
// client resolved before Map 10. The Organization roster is read only when
// something needs it, and /api/accounts only for an `--account` name or
// where settings track two or more Accounts, so a one-Account install asks
// what it always asked.
async function claudeScopeRequest(
  flags: Pick<ReportFlags, "accounts" | "orgs" | "providers">,
  typed: Pick<ReportFlags, "accounts" | "orgs" | "providers">,
  daemon: Daemon,
  settings: Settings,
): Promise<ScopeRequest> {
  const fileHome = homeMembershipOf(settings);
  const readAccounts =
    flags.accounts.some((name) => !isToken(name)) || (trackedAccountSet(settings)?.size ?? 0) >= 2;
  // The roster supplies an unpersisted Home, and names Organizations for an
  // `--org` name or the header's labels. The daemon tracks Home plus the
  // persisted list, even before the seed has been saved.
  const reported =
    fileHome === null ||
    readAccounts ||
    flags.orgs.some((name) => !isToken(name)) ||
    isMultiOrganization(fileHome.organizationUuid, settings.trackedOrganizations)
      ? (await daemon.request(ORGANIZATIONS_PATH, organizationsResponseSchema)).data
      : null;
  const accountsAnswer = readAccounts
    ? await daemon.request(ACCOUNTS_PATH, accountsResponseSchema)
    : null;
  const accounts = accountsAnswer?.data ?? null;
  const home: HomeMembership | null =
    fileHome ??
    (reported?.home == null ? null : { organizationUuid: reported.home, accountUuid: null });
  const roster = reported?.organizations ?? [];
  const labels = organizationLabelMap(roster);
  const multi = isMultiOrganization(home?.organizationUuid, settings.trackedOrganizations);
  const multiAccount = accounts !== null && accountFilterVisible(accounts.accounts);
  const state = scopeStateFor(settings, home, accounts);

  const account = axisTokens(
    flags.accounts.map((name) => accountToken(name, accounts?.accounts ?? [])),
  );
  const organization = axisTokens(
    flags.orgs.map((name) => organizationToken(name, roster, () => state.trackedOrganizations)),
  );
  const scope = resolveScope(account, organization, state);
  // Every spelling of the default Scope sends what no flag sends.
  const named = !sameScope(scope, resolveScope([], [], state));
  const params: ScopeRequest["params"] = !named
    ? {}
    : {
        ...(account.length === 0 ? {} : { account }),
        ...(organization.length === 0 ? {} : { organization }),
      };

  // A Scope of Account keys alone holds no usage whose Account is not known,
  // so it must hold a tracked Membership (ADR-0140 §1); any other holds that
  // usage, as the default does.
  const universe = accounts === null ? [] : trackedScopeMemberships(accounts.accounts, state);
  if (
    !scope.unknownAccount &&
    !universe.some((m) => scopeHasMembership(scope, m.organizationUuid, m.accountKey))
  ) {
    throw new CliError(EXIT.USAGE, `no tracked Membership matches ${scopeFlagsText(typed)}`);
  }

  const memberships = accounts === null ? [] : scopeMembershipSet(accounts.accounts, state, scope);
  const accountLabels = new Map(accounts?.accounts.map((a) => [a.key, a.label]) ?? []);
  // The head (`scope-head.ts`): settled by settings for the common Scopes,
  // else the daemon's answer for the same params, as the Desktop asks it.
  const settled = settledHeadOrganization(scope, home);
  const quotaOrganization =
    settled !== undefined
      ? (settled ?? undefined)
      : ((await daemon.request(buildScopeHeadUrl("", params), scopeHeadResponseSchema)).data
          .organizationUuid ?? undefined);
  const isAll =
    named &&
    everyOrganization(scope, state) &&
    (scope.accounts.length === 0 || !multiAccount) &&
    (multi || multiAccount);
  return {
    roster,
    multi,
    accounts,
    accountsText: accountsAnswer?.text ?? null,
    multiAccount,
    params,
    state,
    scope,
    memberships,
    accountLabels,
    quotaOrganization,
    isAll,
    providers: [ANTHROPIC_PROVIDER],
    shares: [ANTHROPIC_PROVIDER],
    accountMemberships: memberships,
    accountProviders: new Map(),
    unknownOrganizations: null,
    spansOrganizations: spansOrganizationsOf(scope, state, multi, multiAccount, memberships),
    scopeLabel: multiAccount
      ? membershipsLabel(
          memberships,
          universe,
          accounts?.accounts ?? [],
          labels,
          isAll,
          scope.unknownAccount,
        )
      : organizationsLabel(scope, state, multi, isAll, labels),
  };
}

// --- The Scope over two Providers (ADR-0156 §3–§5, ADR-0157 §5) --------------

// One Provider's part of a Scope, as the one-Provider rules above read it:
// its Accounts, what its share resolved against, and the share itself.
type ProviderPart = {
  provider: Provider;
  // This Provider has usage here: the roster knows an Organization of its,
  // or, with no Home and no roster evidence, the daemon holds rows of its
  // (`claudeUsageHeld`). Read only where a part has no Home.
  known: boolean;
  accounts: AccountEntry[];
  // Its Home, and its tracked Organizations, its own alone (the shared
  // tracked list holds both Providers' ids), as a one-Provider Scope state.
  state: ScopeState;
  scope: ResolvedScope;
};

// A one-Provider part's Memberships and labels, by the rules a Claude-only
// install's Scope follows, so a Scope of one Provider prints what that
// Provider's install prints alone.
function partView(part: ProviderPart, named: boolean, labels: ReadonlyMap<string, string>) {
  const { accounts, state, scope } = part;
  const multi = (state.trackedOrganizations?.size ?? 0) >= 2;
  const multiAccount = accountFilterVisible(accounts);
  const universe = trackedScopeMemberships(accounts, state);
  const held = universe.filter((m) => scopeHasMembership(scope, m.organizationUuid, m.accountKey));
  const memberships = multiAccount ? held : [];
  const isAll =
    named &&
    everyOrganization(scope, state) &&
    (scope.accounts.length === 0 || !multiAccount) &&
    (multi || multiAccount);
  return {
    universe,
    held,
    memberships,
    multi,
    multiAccount,
    isAll,
    // A part holds usage when it holds a tracked Membership, or the usage
    // whose Account is not known, as the Claude-only rule reads a Scope; a
    // Provider with no Home membership yet holds neither.
    spans: held.length > 0 || holdsUnknown(part),
    spansOrganizations: spansOrganizationsOf(scope, state, multi, multiAccount, memberships),
    label: multiAccount
      ? membershipsLabel(memberships, universe, accounts, labels, isAll, scope.unknownAccount)
      : organizationsLabel(scope, state, multi, isAll, labels),
  };
}

// Whether a part holds the usage whose Account is not known (the Claude-only
// rule): its Account axis holds it, and its Organization axis reaches one of
// its own Organizations, any while it narrows none. The shared tracked list
// holds both Providers' ids, so a ChatGPT workspace named alone also lands
// on Claude's axis (`requestScope`), where it reaches no Claude
// Organization. A Provider with no Home membership yet narrows nothing
// (ADR-0098's null set), so it holds usage while it has any (`known`).
function holdsUnknown(part: ProviderPart): boolean {
  const { scope, state } = part;
  if (!scope.unknownAccount || scope.memberships !== undefined) return false;
  if (state.home === null) return part.known;
  const own = state.trackedOrganizations;
  return (
    scope.organizations.length === 0 ||
    own === null ||
    scope.organizations.some((uuid) => own.has(uuid))
  );
}

// Whether the daemon holds any Claude usage, asked only while Claude has no
// Home membership and neither roster names anything of Claude's: usage with
// no Organization or Account evidence still counts under the null set, and
// only its rows say it is there. One request, over every day.
async function claudeUsageHeld(daemon: Daemon, settings: Settings): Promise<boolean> {
  const url = buildReportUrl(
    "/api/daily",
    normalize({ mode: settings.costMode, tz: settings.timezone, provider: [ANTHROPIC_PROVIDER] }),
  );
  return (await daemon.request(url, dailyResponseSchema)).data.daily.length > 0;
}

// Two resolved Scopes name the same Memberships, both Providers' shares
// included: OpenAI's share matched by the same axes, or absent (any) or
// null (none) in both.
function sameProviderScope(a: ResolvedScope, b: ResolvedScope): boolean {
  const same = (
    x: ProviderScopeAxes | null | undefined,
    y: ProviderScopeAxes | null | undefined,
  ) => (x === undefined || x === null || y === undefined || y === null ? x === y : sameScope(x, y));
  return (
    sameScope(a, b) &&
    (a.memberships ?? null)?.join() === (b.memberships ?? null)?.join() &&
    same(a.openai, b.openai)
  );
}

// The Scope while ChatGPT is tracked (#828): both rosters are read, every
// name is matched within the Providers the flags select (ADR-0156 §4), and
// the tokens resolve by the daemon's own two-Provider rule (`requestScope`),
// over Claude's state as `claudeScopeRequest` builds it and ChatGPT's as the
// rosters report it. The Scope spans a Provider whose share holds a tracked
// Membership or the usage whose Account is not known; a Scope spanning none
// exits 2. Spanning one, it reads as that Provider's install would; spanning
// both, its header reads All accounts while it holds every tracked
// Membership of both, as the default does, else names every Account with
// its Provider.
async function providerScopeRequest(
  flags: Pick<ReportFlags, "accounts" | "orgs" | "providers" | "models">,
  typed: Pick<ReportFlags, "accounts" | "orgs" | "providers" | "models">,
  selected: readonly Provider[],
  tracked: readonly Provider[],
  daemon: Daemon,
  settings: Settings,
): Promise<ScopeRequest> {
  const reported = (await daemon.request(ORGANIZATIONS_PATH, organizationsResponseSchema)).data;
  const accountsAnswer = await daemon.request(ACCOUNTS_PATH, accountsResponseSchema);
  const accounts = accountsAnswer.data;
  const roster = reported.organizations;
  const labels = organizationLabelMap(roster);
  const ofProvider = <T extends { provider?: EventProvider | undefined }>(
    entries: readonly T[],
    provider: Provider,
  ) => entries.filter((entry) => providerOf(entry) === provider);

  const claudeHome: HomeMembership | null =
    homeMembershipOf(settings) ??
    (reported.home === null ? null : { organizationUuid: reported.home, accountUuid: null });
  const state = scopeStateFor(settings, claudeHome, accounts);
  const openaiHomeOrganization =
    homeMembershipOf(settings, OPENAI_PROVIDER)?.organizationUuid ??
    rosterHomeOf(reported, OPENAI_PROVIDER);
  const openaiHomeAccount =
    homeMembershipOf(settings, OPENAI_PROVIDER)?.accountUuid ??
    ofProvider(accounts.accounts, OPENAI_PROVIDER).find((a) => a.home)?.key ??
    null;
  const openai: OpenaiScopeState | null =
    openaiHomeOrganization === null
      ? null
      : {
          home: { organizationUuid: openaiHomeOrganization, accountUuid: openaiHomeAccount },
          trackedOrganizations: new Set([
            openaiHomeOrganization,
            ...ofProvider(roster, OPENAI_PROVIDER)
              .filter((o) => o.tracked)
              .map((o) => o.uuid),
          ]),
          trackedAccounts: new Set([
            ...(openaiHomeAccount === null ? [] : [openaiHomeAccount]),
            ...ofProvider(accounts.accounts, OPENAI_PROVIDER)
              .filter((a) => a.tracked)
              .map((a) => a.key),
          ]),
        };
  const twoProviderState: ProviderScopeState = { ...state, openai };

  // Names resolve within the one Provider the flags select, else among both.
  const within = selected.length === 1 ? selected[0]! : null;
  const trackedOrganizationsOf = (provider: Provider) =>
    provider === OPENAI_PROVIDER
      ? (openai?.trackedOrganizations ?? new Set<string>())
      : state.trackedOrganizations;
  const organization = axisTokens(
    flags.orgs.map((name) => organizationToken(name, roster, trackedOrganizationsOf, within)),
  );
  const account = axisTokens(
    flags.accounts.map((name) => accountToken(name, accounts.accounts, within)),
  );
  const provider = selected.length < tracked.length ? [...selected] : [];
  const resolved = requestScope({ account, organization, provider }, twoProviderState);
  const named = !sameProviderScope(
    resolved,
    requestScope({ account: [], organization: [] }, twoProviderState),
  );

  // Each selected Provider's part, by the one-Provider rules.
  const { openai: openaiAxes, ...claudeScope } = resolved;
  const parts: ProviderPart[] = [];
  if (selected.includes(ANTHROPIC_PROVIDER)) {
    const claudeOrganizations = new Set(
      ofProvider(roster, ANTHROPIC_PROVIDER)
        .map((o) => o.uuid)
        .filter((uuid) => state.trackedOrganizations?.has(uuid) !== false),
    );
    if (claudeHome !== null) claudeOrganizations.add(claudeHome.organizationUuid);
    parts.push({
      provider: ANTHROPIC_PROVIDER,
      known:
        ofProvider(roster, ANTHROPIC_PROVIDER).length > 0 ||
        (claudeHome === null && (await claudeUsageHeld(daemon, settings))),
      accounts: ofProvider(accounts.accounts, ANTHROPIC_PROVIDER),
      state: {
        ...state,
        trackedOrganizations: state.trackedOrganizations === null ? null : claudeOrganizations,
      },
      scope: claudeScope,
    });
  }
  if (selected.includes(OPENAI_PROVIDER) && openai !== null && openaiAxes != null) {
    parts.push({
      provider: OPENAI_PROVIDER,
      known: true,
      accounts: ofProvider(accounts.accounts, OPENAI_PROVIDER),
      state: {
        home: openai.home,
        trackedOrganizations: openai.trackedOrganizations,
        trackedAccounts: openai.trackedAccounts,
      },
      scope: openaiAxes,
    });
  }
  const views = parts.map((part) => ({ part, view: partView(part, named, labels) }));
  const held = views.filter(({ view }) => view.spans);
  // A `--model` family narrows the Providers as `--provider` does, so it
  // names the Scope as much (ADR-0157 §5).
  const flagsText = [
    scopeFlagsText(typed),
    ...typed.models.map((family) => `--model ${family.toLowerCase()}`),
  ]
    .filter((text) => text !== "")
    .join(" ");
  if (held.length === 0 && flagsText !== "") {
    throw new CliError(EXIT.USAGE, `no tracked Membership matches ${flagsText}`);
  }
  // Before any Provider has a Home membership, no flag narrows nothing, as
  // the daemon resolves it (ADR-0098's null set): every selected part.
  const spanning = held.length > 0 ? held : views;
  // No part at all (ChatGPT alone selected, with no Home yet) is read as
  // the selected Providers', holding no Membership to label.
  const providers = spanning.length > 0 ? spanning.map(({ part }) => part.provider) : [...selected];
  const claude = views.find(({ part }) => part.provider === ANTHROPIC_PROVIDER)?.view;
  const params: ScopeRequest["params"] = {
    ...(named && account.length > 0 ? { account } : {}),
    ...(named && organization.length > 0 ? { organization } : {}),
    ...(provider.length > 0 ? { provider } : {}),
  };

  // The head (`scope-head.ts`) of Claude's share: whose usage current and
  // weekly reset a one-Membership surface reads. A Scope with no Claude share
  // reads Claude's Home's, which only the Week's limit-reset anchor asks.
  const claudeShare = providers.includes(ANTHROPIC_PROVIDER)
    ? claudeScope
    : resolveScope([], [], state);
  const settled = settledHeadOrganization(claudeShare, claudeHome);
  const quotaOrganization =
    settled !== undefined
      ? (settled ?? undefined)
      : ((await daemon.request(buildScopeHeadUrl("", params), scopeHeadResponseSchema)).data
          .organizationUuid ?? undefined);

  const memberships = claude?.memberships ?? [];
  const accountLabels = new Map(accounts.accounts.map((a) => [a.key, a.label]));
  const single = spanning.length === 1 ? spanning[0]!.view : null;
  const base = {
    roster,
    multi: claude?.multi ?? false,
    accounts,
    accountsText: accountsAnswer.text,
    multiAccount: claude?.multiAccount ?? false,
    params,
    state,
    scope: claudeScope,
    memberships,
    accountLabels,
    quotaOrganization,
    providers,
    // A Provider's limits show while the Scope holds its usage, or while it
    // has no Home yet and the names leave its share standing.
    shares: selected.filter((p) => {
      const view = views.find(({ part }) => part.provider === p)?.view;
      if (view?.spans === true) return true;
      return p === ANTHROPIC_PROVIDER
        ? claudeHome === null && claudeScope.memberships?.length !== 0
        : openai === null && openaiAxes !== null;
    }),
  };
  if (spanning.length === 0) {
    return {
      ...base,
      isAll: false,
      accountMemberships: [],
      accountProviders: new Map(),
      unknownOrganizations: null,
      spansOrganizations: false,
      scopeLabel: null,
    };
  }
  if (single !== null) {
    return {
      ...base,
      isAll: single.isAll,
      accountMemberships: single.memberships,
      accountProviders: new Map(),
      unknownOrganizations: null,
      spansOrganizations: single.spansOrganizations,
      scopeLabel: single.label,
    };
  }

  // Both Providers: every Account carries its Provider in the header and the
  // Account(s) column, and the Scope is All while it holds every tracked
  // Membership of both.
  const inScope = spanning.flatMap(({ view }) => view.held);
  const universe = spanning.flatMap(({ view }) => view.universe);
  const isAll = named && universe.every((m) => inScope.includes(m));
  const tokens = new Set(inScope.map((m) => m.token));
  const scopeLabel = providerScopeSummary(
    spanning.flatMap(({ part, view }) =>
      part.accounts
        .filter((a) => a.tracked)
        .map((a) => ({
          label: providerNamed(a.label, part.provider),
          memberships: view.universe
            .filter((m) => m.accountKey === a.key)
            .map((m) => ({
              label: organizationLabel(labels, m.organizationUuid),
              selected: tokens.has(m.token),
            })),
        })),
    ),
    isAll,
    // A Provider whose share holds none of the Scope's Memberships holds only
    // its usage whose Account is not known, and the label names it so (#853).
    spanning.filter(({ view }) => view.held.length === 0).map(({ part }) => part.provider),
  );
  return {
    ...base,
    isAll,
    accountMemberships: inScope,
    accountProviders: new Map(
      spanning.flatMap(({ part }) => part.accounts.map((a) => [a.key, part.provider] as const)),
    ),
    unknownOrganizations: [
      ...new Set(
        spanning
          .filter(({ part }) => part.scope.unknownAccount)
          .flatMap(({ part }) =>
            part.scope.organizations.length > 0
              ? part.scope.organizations
              : [...(part.state.trackedOrganizations ?? [])],
          ),
      ),
    ].sort(),
    spansOrganizations: new Set(inScope.map((m) => m.organizationUuid)).size >= 2,
    scopeLabel,
  };
}

export async function resolveReportRequest(
  flags: ReportFlags,
  daemon: Daemon,
  settings: Settings,
  env: Env,
  now: number = Date.now(),
  stderr: Stderr = process.stderr,
  options: ReportRequestOptions = {},
): Promise<ReportRequest> {
  const scope = await resolveScopeRequest(flags, daemon, settings);
  const { quotaOrganization, isAll } = scope;
  const labels = organizationLabelMap(scope.roster);

  const range = flags.range ?? (await thisWeek(daemon, settings, quotaOrganization, now, stderr));
  const filter = { mode: settings.costMode, tz: settings.timezone, ...scope.params };
  const identity =
    options.identity === true || flags.projects.length > 0
      ? await settledIdentity(daemon, stderr)
      : null;
  const projects =
    identity === null
      ? []
      : await projectParams(flags.projects, identity, daemon, range, filter, env);
  const machines = await machineDirectory(
    flags.machines,
    options.machineDirectory === true,
    daemon,
    settings,
  );
  const input: ReportQueryInput = {
    ...range,
    ...filter,
    projects,
    models: flags.models,
    machines: machines === null ? [] : machineParams(flags.machines, machines),
  };
  const modelProvider =
    scope.providers.length < 2 || options.modelProviders !== true
      ? oneProvider(scope.providers)
      : await openaiModelsOf(daemon, input);
  return {
    input,
    rangeLabel: rangeLabel(flags.range),
    scopeLabel: scope.scopeLabel,
    isAll,
    spansOrganizations: scope.spansOrganizations,
    labels,
    roster: scope.roster,
    scope: scope.scope,
    scopeState: scope.state,
    memberships: scope.memberships,
    multiAccount: scope.multiAccount,
    accountLabels: scope.accountLabels,
    accounts: scope.accounts,
    quotaOrganization,
    providers: scope.providers,
    accountMemberships: scope.accountMemberships,
    accountProviders: scope.accountProviders,
    unknownOrganizations: scope.unknownOrganizations,
    machines,
    identity,
    modelProvider,
  };
}

// Every model the Scope's one Provider used is that Provider's.
function oneProvider(providers: readonly Provider[]): (model: string) => Provider {
  const only = providers.length === 1 ? providers[0]! : ANTHROPIC_PROVIDER;
  return () => only;
}

// A Scope spanning both Providers: the models its ChatGPT share used in the
// range, read from the same days narrowed to ChatGPT, are ChatGPT's, and the
// rest Claude's. One request more, and no Provider on any row's wire shape
// (ADR-0156 §6).
async function openaiModelsOf(
  daemon: Daemon,
  input: ReportQueryInput,
): Promise<(model: string) => Provider> {
  const url = buildReportUrl("/api/daily", normalize({ ...input, provider: [OPENAI_PROVIDER] }));
  const { daily } = (await daemon.request(url, dailyResponseSchema)).data;
  const openai = new Set(daily.flatMap((day) => day.modelsUsed));
  return (model) => (openai.has(model) ? OPENAI_PROVIDER : ANTHROPIC_PROVIDER);
}

// What a table report renders with besides its rows, from the resolved
// request: `now` is the instant that decides today for Last activity.
export function reportContext(request: ReportRequest, now: number): ReportContext {
  return {
    rangeLabel: request.rangeLabel,
    scopeLabel: request.scopeLabel,
    tz: request.input.tz,
    now,
    spansOrganizations: request.spansOrganizations,
    labels: request.labels,
    machines: request.machines?.machines ?? null,
    providers: request.providers,
    modelProvider: request.modelProvider,
  };
}
