import {
  ACCOUNTS_PATH,
  type AccountsResponse,
  accountsResponseSchema,
  chatgptIdsOf,
  DEFAULT_TRACKED_PROVIDERS,
  excludeProviderPatch,
  OPENAI_PROVIDER,
  ORGANIZATIONS_PATH,
  type OrganizationsResponse,
  organizationsResponseSchema,
  type Provider,
  PROVIDER_NAMES,
  providerOf,
  PROVIDERS,
  providerToken,
  rosterHomeOf,
  type Settings,
  trackProviderPatch,
} from "@maxprice/shared";
import type { Daemon } from "../daemon-client";
import { CliError, EXIT, usageError } from "../exit";
import type { Io, Parsed } from "../main";
import { parseProvider } from "../names";
import type { Env } from "../paths";
import { membershipText } from "../render/accounts";
import { type Column, type Output, renderTable, terminalOutput } from "../render/table";
import type { Style } from "../render/style";
import {
  confirmExclude,
  type Decision,
  editAndWait,
  type EditDeps,
  read,
  readyDaemon,
  rosterRewalking,
  type Watch,
} from "../tracking-edit";

// `maxprice provider list|track|exclude` (ADR-0153 §6): the outermost
// tracking level on the command line. A Provider is Tracked or Excluded per
// machine (§1); Anthropic is tracked and ChatGPT is not until the user opts
// in (§2); either may be excluded, never both (§4). Every verb connects and
// waits out the initial scan, as `org` does, and an edit writes the Tracked
// providers under the settings lock (`trackProviderPatch`,
// `excludeProviderPatch`), decided again from the file as read under the
// lock, then waits until the daemon's roster shows it. The daemon applies it
// through its settings watch (ADR-0122 §1): tracking reads the Provider's
// logs again and picks ChatGPT's Home membership (§5), and excluding repairs
// this machine's history of it (§3).
//
// Excluding ChatGPT also clears its Home membership and its Accounts and
// workspaces from the tracked lists, which hold both Providers' ids (#826):
// tracking it again starts as the first tracking does, its Home picked anew
// and every other Account and workspace Excluded (§5). Claude's Home and
// lists stay, so tracking Claude again counts what it counted.

const HELP = "maxprice provider --help";

function usage(message: string): CliError {
  return usageError(message, HELP);
}

type Verb = "track" | "exclude";

type Shown = { roster: OrganizationsResponse; accounts: AccountsResponse };

async function readShown(daemon: Daemon): Promise<Shown> {
  const [roster, accounts] = await Promise.all([
    read(daemon, ORGANIZATIONS_PATH, organizationsResponseSchema),
    read(daemon, ACCOUNTS_PATH, accountsResponseSchema),
  ]);
  return { roster, accounts };
}

// The Tracked providers as the daemon applies them: the roster names them
// only where they differ from Anthropic alone.
function trackedOf(roster: OrganizationsResponse): readonly Provider[] {
  return roster.providers ?? DEFAULT_TRACKED_PROVIDERS;
}

// A Provider's Home membership as the roster and the listing name it, or
// null when it has none.
function homeOf(provider: Provider, { roster, accounts }: Shown): string | null {
  const home = rosterHomeOf(roster, provider);
  if (home === null) return null;
  const account =
    accounts.accounts.find((entry) => entry.home && providerOf(entry) === provider) ?? null;
  return membershipText(home, account, roster);
}

type Row = { name: string; token: string; tracking: string; home: string };

function paintTracking(text: string, s: Style): string {
  return text === "Excluded" ? s.dim(text) : text;
}

const COLUMNS: readonly Column<Row>[] = [
  { header: "Provider", text: (row) => row.name },
  { header: "Name", text: (row) => row.token },
  { header: "Tracking", text: (row) => row.tracking, paint: paintTracking },
  { header: "Home membership", text: (row) => row.home },
];

export function renderProviders(shown: Shown, out: Output): string {
  const tracked = trackedOf(shown.roster);
  const rows = PROVIDERS.map((provider): Row => {
    const on = tracked.includes(provider);
    return {
      name: PROVIDER_NAMES[provider],
      token: providerToken(provider),
      tracking: on ? "Tracked" : "Excluded",
      home: on ? (homeOf(provider, shown) ?? "none yet") : "—",
    };
  });
  return renderTable({ title: "Providers", columns: COLUMNS, rows }, out);
}

async function list(io: Io, env: Env): Promise<number> {
  const daemon = await readyDaemon(io, env);
  io.stdout.write(renderProviders(await readShown(daemon), terminalOutput(io.stdout, env)));
  return EXIT.OK;
}

type Tracking = Pick<
  Settings,
  "trackedProviders" | "homeMemberships" | "trackedOrganizations" | "trackedAccounts"
>;

type Patch = Partial<Tracking>;

// What an edit comes to against the file as read: a write, an answer (it is
// tracked or excluded already), or the refusal of the last Tracked provider.
function decide(
  verb: Verb,
  provider: Provider,
  settings: Tracking,
  chatgptIds: ReadonlySet<string>,
): Decision<Patch> {
  const name = PROVIDER_NAMES[provider];
  if (verb === "track") {
    const patch = trackProviderPatch(settings, provider);
    return patch === null
      ? { kind: "answer", line: `${name} is already tracked` }
      : { kind: "write", patch };
  }
  const patch = excludeProviderPatch(settings, provider, chatgptIds);
  if (patch === "excluded") return { kind: "answer", line: `${name} is already excluded` };
  if (patch === "last") {
    const other = PROVIDERS.find((p) => p !== provider)!;
    return {
      kind: "refuse",
      error: new CliError(
        EXIT.FAILURE,
        `${name} is the only Tracked provider, and this machine must count one`,
        [
          {
            label: `Track ${PROVIDER_NAMES[other]} first:`,
            command: `maxprice provider track ${providerToken(other)}`,
          },
        ],
      ),
    };
  }
  return { kind: "write", patch };
}

// ADR-0122 §6's wait: until the roster's Tracked providers show the change
// and nothing is re-walking, ChatGPT's homes being read again included. Once
// the file no longer holds the change, a later edit replaced it.
function providerWatch(verb: Verb, provider: Provider, daemon: Daemon): Watch<Shown> {
  return {
    read: () => readShown(daemon),
    rewalking: ({ roster }) => rosterRewalking(roster),
    shows: ({ roster }) => trackedOf(roster).includes(provider) === (verb === "track"),
    holds: (settings) => settings.trackedProviders.includes(provider) === (verb === "track"),
  };
}

async function edit(
  verb: Verb,
  provider: Provider,
  confirm: string | undefined,
  io: Io,
  env: Env,
  deps: EditDeps,
): Promise<number> {
  const daemon = await readyDaemon(io, env);
  const shown = await readShown(daemon);
  const chatgptIds = chatgptIdsOf(shown.roster, shown.accounts);
  const name = PROVIDER_NAMES[provider];
  const written = await editAndWait(
    {
      decide: (settings) => decide(verb, provider, settings, chatgptIds),
      ...(verb === "exclude"
        ? {
            confirm: () =>
              confirmExclude({
                title: `Exclude ${name}?`,
                bareLabel: name,
                confirm,
                help: HELP,
                daemon,
                io,
                deps,
                provider,
              }),
          }
        : {}),
      apply: (raw, patch) => Object.assign(raw, patch),
      watch: providerWatch(verb, provider, daemon),
    },
    io,
    env,
    deps,
  );
  if (written === null) return EXIT.OK;
  if (verb === "exclude") {
    io.stdout.write(`Excluded ${name}\n`);
    return EXIT.OK;
  }
  // §6: `track` names the Home membership it tracks the Provider with.
  const home = homeOf(provider, await readShown(daemon));
  io.stdout.write(`Tracked ${name}\n`);
  io.stdout.write(
    home !== null
      ? `Home membership: ${home}\n`
      : provider === OPENAI_PROVIDER
        ? "No Home membership yet: no Codex session on this machine names a workspace\n"
        : // Claude's Home is the boot walk's choice (ADR-0122 §3): a daemon that
          // had none reads the logs now and chooses it at its next start.
          "No Home membership yet: the daemon chooses Claude's from its logs at its next start\n",
  );
  return EXIT.OK;
}

const VERBS = ["list", "track", "exclude"] as const;

export async function provider(
  parsed: Parsed,
  io: Io,
  env: Env = process.env,
  deps: EditDeps = {},
): Promise<number> {
  const [verb, ...names] = parsed.positionals;
  const confirm = parsed.values.confirm as string | undefined;
  // Every check that needs no daemon comes first, so a bad command exits 2
  // without connecting.
  if (verb === undefined) throw usage("provider needs a command: list, track or exclude");
  if (!(VERBS as readonly string[]).includes(verb)) {
    throw usage(`unknown provider command '${verb}'`);
  }
  if (confirm !== undefined && verb !== "exclude") {
    throw usage("--confirm is for provider exclude only");
  }
  if (verb === "list") {
    if (names.length > 0) throw usage("provider list takes no Provider");
    return await list(io, env);
  }
  if (names.length === 0) throw usage(`provider ${verb} needs a Provider: claude or chatgpt`);
  if (names.length > 1) throw usage(`provider ${verb} takes one Provider`);
  return await edit(verb as Verb, parseProvider(names[0]!, HELP), confirm, io, env, deps);
}
