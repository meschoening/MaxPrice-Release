import {
  type AccountEntry,
  displayOrganizationLabels,
  emailHash,
  type EventProvider,
  type OrganizationEntry,
  pendingAccountKeyAt,
  type Provider,
  PROVIDER_NAMES,
  providerOf,
  PROVIDERS,
  providerOfToken,
  providerToken,
} from "@maxprice/shared";
import { CliError, EXIT, type Hint, usageError } from "./exit";

// Naming a thing on the command line: an Organization (ADR-0122 §6), and by
// the same rule a machine and an Account (ADR-0140 §2). A name is matched as
// a full id, then as a unique id prefix of at least 8 characters (the short
// id the CLI prints), then as the exact label, case-sensitive, or another
// exact name the thing answers to (an Account's email). An ambiguous name
// exits 2 and lists the candidates; a name that matches nothing exits 2.

const MIN_ID_PREFIX = 8;

// The short id the CLI prints for an Organization: the shortest prefix a
// name may give.
export function shortId(uuid: string): string {
  return uuid.slice(0, MIN_ID_PREFIX);
}

export type Nameable<T> = {
  // What the thing is called in a message: "Organization", "machine".
  noun: string;
  id: (entry: T) => string;
  label: (entry: T) => string;
  // Another exact name the entry answers to beside its label, or null: an
  // Account's email as read here.
  alias?: (entry: T) => string | null;
  // How a candidate is listed under an ambiguous name.
  describe: (entry: T) => string;
};

function ambiguous<T>(name: string, matches: readonly T[], how: Nameable<T>): CliError {
  const hints: Hint[] = matches.map((entry) => how.describe(entry));
  return new CliError(
    EXIT.USAGE,
    `'${name}' names ${matches.length} ${how.noun}s; give its id or a longer prefix`,
    hints,
  );
}

// What `name` matches, by the rule above: the tier that matched (0 an exact
// id, 1 an id prefix, 2 a label or alias, 3 none) and its matches, several
// when that tier is ambiguous.
function matchName<T>(
  name: string,
  entries: readonly T[],
  how: Nameable<T>,
): { tier: number; matches: readonly T[] } {
  const exact = entries.find((entry) => how.id(entry) === name);
  if (exact !== undefined) return { tier: 0, matches: [exact] };
  if (name.length >= MIN_ID_PREFIX) {
    const prefixed = entries.filter((entry) => how.id(entry).startsWith(name));
    if (prefixed.length > 0) return { tier: 1, matches: prefixed };
  }
  const labelled = entries.filter(
    (entry) => how.label(entry) === name || (how.alias?.(entry) ?? null) === name,
  );
  return { tier: labelled.length > 0 ? 2 : 3, matches: labelled };
}

export function resolveName<T>(name: string, entries: readonly T[], how: Nameable<T>): T {
  const { matches } = matchName(name, entries, how);
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) throw ambiguous(name, matches, how);
  throw new CliError(EXIT.USAGE, `no ${how.noun} is named '${name}'`);
}

// ADR-0156 §4: a name is matched only among the entries of the Provider
// `provider` names, or of each Provider when it names none. An id or id
// prefix outranks a label across Providers as within one, since an id never
// names things under both; a label (or an email) that both Providers answer
// to exits 2, as one matching several things does, and says which
// `--provider` resolves it. With one Provider's entries alone this is
// `resolveName`.
export function resolveInProvider<T extends { provider?: EventProvider | undefined }>(
  name: string,
  entries: readonly T[],
  provider: Provider | null,
  how: Nameable<T>,
): T {
  const of = (p: Provider) => entries.filter((entry) => providerOf(entry) === p);
  if (provider !== null) return resolveName(name, of(provider), how);
  const tiers = PROVIDERS.map((p) => ({ provider: p, tier: matchName(name, of(p), how).tier }));
  const best = Math.min(...tiers.map((t) => t.tier));
  const under = tiers.filter((t) => t.tier === best && best < 3).map((t) => t.provider);
  if (under.length > 1) {
    const names = under.map((p) => `a ${PROVIDER_NAMES[p]} ${how.noun}`).join(" and ");
    const flags = under.map((p) => `--provider ${providerToken(p)}`).join(" or ");
    throw new CliError(EXIT.USAGE, `'${name}' names ${names}; name one with ${flags}`);
  }
  const only = under[0];
  return resolveName(name, only === undefined ? entries : of(only), how);
}

// An Organization in the daemon's roster (`/api/organizations`), named by
// its uuid, a uuid prefix or its bare label. Candidates are listed as every
// surface shows them: the collision-suffixed label, then the short id.
// `provider` (ADR-0156 §4) narrows the match to one Provider's workspaces or
// organizations; null matches among both.
export function resolveOrganization(
  name: string,
  roster: readonly OrganizationEntry[],
  provider: Provider | null = null,
): OrganizationEntry {
  const shown = displayOrganizationLabels(roster);
  return resolveInProvider(name, roster, provider, {
    noun: "Organization",
    id: (entry) => entry.uuid,
    label: (entry) => entry.label,
    describe: (entry) => `${shown.get(entry.uuid) ?? entry.label}  ${shortId(entry.uuid)}`,
  });
}

// An Account's Id as the CLI prints it: its uuid's short id, or `pending` for
// a Pending account, which has none (ADR-0140 §5).
export function accountShortId(entry: Pick<AccountEntry, "accountUuid">): string {
  return entry.accountUuid === null ? "pending" : shortId(entry.accountUuid);
}

// An Account in the daemon's roster (`/api/accounts`), named by its uuid, an
// 8-character uuid prefix, its label, or its email as this machine reads it,
// the only name a Pending account has (ADR-0140 §2). A Pending account's
// `pending:<hash>` key never leaves this machine's daemon, so it is no name.
// The daemon holds no address for a Pending account (`email: null`, ADR-0137
// §1's note), so its email names it through its key: the hash of the name
// typed (`emailHash`, trimmed and lower-cased as the parser hashes it).
// `provider` as `resolveOrganization`'s.
export function resolveAccount(
  name: string,
  accounts: readonly AccountEntry[],
  provider: Provider | null = null,
): AccountEntry {
  const hash = name.includes("@") ? emailHash(name) : null;
  return resolveInProvider(name, accounts, provider, {
    noun: "Account",
    // A Pending account has no uuid, so no id or prefix names it.
    id: (entry) => entry.accountUuid ?? "",
    label: (entry) => entry.label,
    // Each Provider keys an address's Pending account its own way (#843).
    alias: (entry) =>
      entry.pending && hash !== null && entry.key === pendingAccountKeyAt(providerOf(entry), hash)
        ? name
        : entry.email,
    describe: (entry) => `${entry.label}  ${accountShortId(entry)}`,
  });
}

// A name as a shell word in a command the CLI prints: as it is when it holds
// nothing a shell reads, else single-quoted.
export function shellWord(name: string): string {
  return /^[\w.@:+=/-]+$/.test(name) ? name : `'${name.replaceAll("'", "'\\''")}'`;
}

// The first of `names` that names the thing alone, as a shell word: a name
// another thing also answers to, or one that resolves to another thing
// (a label that is another's uuid prefix), is passed over.
function argumentOf(names: readonly (string | null)[], namesIt: (name: string) => boolean): string {
  const usable = names.filter((name): name is string => name !== null);
  // The last is the full id, which names the thing whenever it has one.
  return firstNaming(usable, namesIt) ?? shellWord(usable[usable.length - 1]!);
}

// `argumentOf`'s pick, or null when no name names the thing alone.
function firstNaming(
  names: readonly (string | null)[],
  namesIt: (name: string) => boolean,
): string | null {
  const found = names.find((name) => {
    if (name === null) return false;
    try {
      return namesIt(name);
    } catch (error) {
      if (error instanceof CliError) return false;
      throw error;
    }
  });
  return found === undefined || found === null ? null : shellWord(found);
}

// How a command the CLI prints names an Organization (`maxprice org track
// …`): its bare label while that names it alone, else its short id, or its
// uuid while another shares the short id. Raw, as `shellWord` leaves it: a
// line on a terminal passes through `terminalText` (an error's hints do in
// `renderError`).
export function organizationArgument(
  entry: Pick<OrganizationEntry, "uuid" | "label">,
  roster: readonly OrganizationEntry[],
): string {
  return argumentOf(
    [entry.label, shortId(entry.uuid), entry.uuid],
    (name) => resolveOrganization(name, roster).uuid === entry.uuid,
  );
}

// How a command the CLI prints names an Account (`maxprice account track
// …`), by the same rule: its label while that names it alone, else its short
// id, or its uuid. A Pending account has no id, and the daemon holds no
// address for it, so it is printed by its label (`Account <first 8>` of its
// email's hash); a user names it by typing that email (`resolveAccount`).
// A name that names it only within its own Provider carries that
// `--provider` (#843): a ChatGPT and a claude.ai Pending account of one email
// share their label.
export function accountArgument(entry: AccountEntry, accounts: readonly AccountEntry[]): string {
  const ids = entry.accountUuid === null ? [] : [shortId(entry.accountUuid), entry.accountUuid];
  const names = [entry.label, ...ids, ...(ids.length === 0 ? [entry.email] : [])];
  const provider = providerOf(entry);
  const namesIt = (within: Provider | null) => (name: string) => {
    const found = resolveAccount(name, accounts, within);
    return found.key === entry.key && providerOf(found) === provider;
  };
  const alone = firstNaming(names, namesIt(null));
  if (alone !== null) return alone;
  const inProvider = firstNaming(names, namesIt(provider));
  if (inProvider !== null) return `${inProvider} --provider ${providerToken(provider)}`;
  return argumentOf(names, namesIt(null));
}

// `account` and `org`'s `--provider` (ADR-0156 §4): the Provider a name is
// matched within, or null for both. It names one thing, so `list`, which
// names none, refuses it.
export function providerFlag(
  token: string | undefined,
  verb: string,
  command: string,
  help: string,
): Provider | null {
  if (token === undefined) return null;
  if (verb === "list")
    throw usageError(`--provider is for ${command} track, exclude and label`, help);
  return parseProvider(token, help);
}

// A Provider as a command names it (ADR-0153 §6): `claude` or `chatgpt`,
// exact. Any other word exits 2, naming the two.
export function parseProvider(token: string, help: string): Provider {
  const provider = providerOfToken(token);
  if (provider === null) {
    throw usageError(`unknown Provider '${token}'; the Providers are claude and chatgpt`, help);
  }
  return provider;
}
