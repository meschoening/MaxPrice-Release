import { accountLabel, type LabelEntry } from "./accounts";
import { chatgptWorkspaceFallback } from "./chatgpt-phrase";
import { formatRelativeTime } from "./relative-time";
import { isLoopbackHost } from "./tailnet";
import {
  hubAnthropicAccounts,
  hubKeyCounts,
  hubOpenaiAccounts,
  hubOpenaiAccountShown,
  type HubChatgptLogins,
  hubKeyHeld,
  type HubAccount,
  type HubMembership,
  type HubClient,
  type HubKeyCounts,
  type HubKeyProvider,
  type HubKeys,
  type HubOpenaiAccount,
  type HubRowStatus,
  type HubStatus,
} from "./hub";
import { mostUsedWindow, usageTone, windowTag } from "./membership-rank";
import type { UsageConnection } from "./usage-limits";
import { usageConnectionDot } from "./usage-status";

// The Hub rows (ADR-0124 §4/§7, route #458 Q9): the pure derivation from a Hub
// status to the Hub's state, a key row per Provider, Access and the clients
// line, so the hub tray app's Popout, the Hub page
// (apps/hub-desktop/src/page/) and `maxprice-hub status` (apps/hub/src/
// status.ts, #498) derive them once and say them in the same words. The
// console's cards read the same helpers, and the console's Key row
// (`hubKeyProvenance`) is `status`'s too. The dot helpers keep their
// load-bearing `bg-*` class names (see usage-status.ts's header); `status`
// reads them as its glyphs. No React here: since ADR-0163 each surface has
// its own markup, the Popout's Headline (§2) and the page's Facts (§4).

// The status as the hub tray app reads it (ADR-0155 §7, ADR-0168 §8): its
// Accounts split by Provider, Claude's in `accounts` and ChatGPT's in
// `chatgpt`, so every key and limit surface that reads Claude reads exactly
// what it read before Map 11, and the surfaces that show ChatGPT (the
// console's Accounts and Needs attention, the hub Popout) read its entries
// beside them. No Account is dropped (#801); each ChatGPT one is as the
// surfaces show it, no extra bucket's window or Credit limit in its readings
// (`hubOpenaiAccountShown`, ADR-0173).
export type HubAppStatus = Omit<HubStatus, "accounts"> & {
  accounts: HubAccount[];
  chatgpt: HubOpenaiAccount[];
};
export function hubAppStatus(status: HubStatus): HubAppStatus {
  return {
    ...status,
    accounts: hubAnthropicAccounts(status.accounts),
    chatgpt: hubOpenaiAccounts(status.accounts).map(hubOpenaiAccountShown),
  };
}

// ── ChatGPT on a Hub (ADR-0168 §8, #801) ─────────────────────────────────────

// The ChatGPT word every Hub surface names the Provider by.
export const HUB_CHATGPT_NAME = "ChatGPT";

// How many ChatGPT Accounts every machine using them reports signed out of
// Codex (signed out, an expired login or an API-key login, one state,
// ADR-0152 §6). The Hub cannot name the machine (ADR-0155's residual).
export function hubChatgptSignedOut(
  accounts: ReadonlyArray<Pick<HubOpenaiAccount, "connection">>,
): number {
  return accounts.filter((account) => account.connection === "signed-out").length;
}

// The Hub page's ChatGPT fact (ADR-0168 §8): logins counted, never keys.
// Any signed out leads, `1 signed out`; then any with no Codex to read limits
// with, `No Codex` when every login has none, else `1 no Codex`; then those
// signed in, `1 signed in`; and an Account no connected machine reports
// reads `Logs only`. Each counts only its own logins, never `of` the total,
// so the fact holds one line in a fifth of a 1280-wide page (#873). `dot` is
// a load-bearing `bg-*` class name, null for the soft dot.
export function hubChatgptFact(logins: HubChatgptLogins): { words: string; dot: string | null } {
  const total = logins.connected + logins.signedOut + logins.noCodex + logins.logsOnly;
  if (logins.signedOut > 0) return { words: `${logins.signedOut} signed out`, dot: "bg-warn" };
  if (logins.noCodex > 0) {
    return {
      words: logins.noCodex === total ? "No Codex" : `${logins.noCodex} no Codex`,
      dot: "bg-warn",
    };
  }
  if (logins.connected > 0) return { words: `${logins.connected} signed in`, dot: "bg-good" };
  return { words: "Logs only", dot: null };
}

// The three firewall verdicts the check_firewall Tauri command can return
// (ADR-0038). Shared here so hubDaemonState, the console's firewall-warning
// gate and the use-firewall query narrow to the same union.
export type FirewallVerdict = "allowed" | "blocked" | "unsupported";

// The address clients reach the daemon at: the first bound host that is not
// loopback, in the daemon's order, or undefined when it bound none or does
// not say (a pre-0038 daemon). One rule for the hub console's Address row
// (ADR-0038) and the Headless Hub setup's join address (ADR-0128 §5). The
// loopback rule is tailnet.ts's `isLoopbackHost`, the same one the daemon's
// bind warning uses — a hand-edited `bind: "localhost"` must not read as
// reachable here.
export function clientFacingHost(bindHosts: string[] | undefined): string | undefined {
  return (bindHosts ?? []).find((host) => !isLoopbackHost(host));
}

// True when the daemon reports a bound address remote clients can actually
// target (ADR-0038): a client-facing host. Absent bindHosts (a pre-0038
// daemon) reads as false — no firewall warning on a hub that can't tell us
// what it bound.
export function hasNonLoopbackBind(bindHosts: string[] | undefined): boolean {
  return clientFacingHost(bindHosts) !== undefined;
}

// ── Hub status chip (ADR-0049) ───────────────────────────────────────────────
//
// The Hub's state answers ONE question: can the fleet reach this daemon,
// and is it serving both its jobs. It used to render the hub's claude.ai
// connection instead — the same value the Claude account card carries a few
// pixels below — so the two chips said the same thing and neither said whether
// the daemon was actually reachable. claude.ai health now lives only on the
// Claude account card (ADR-0039 split the analogous overload client-side).
//
// Derived here rather than reported by the daemon: `isError` (the webview
// can't reach its own daemon) and the firewall verdict are console-local facts
// the daemon cannot know — ADR-0038 made the firewall check a Tauri host read
// precisely because a blocked daemon couldn't serve the answer anyway.
export type HubDaemonState =
  | "starting" // no answer yet — the LISTENING handshake can lag window creation
  | "not-responding" // the console can't reach its own daemon
  | "stopped" // ...because it exited: the shell's record (ADR-0112 §6)
  | "local-only" // alive, but nothing off this machine can reach it
  | "events-down" // reachable, but the fleet-event archive failed to load
  | "online"; // serving both jobs to the fleet

// The events-down rule, stated ONCE: the archive failed to load, so the daemon
// never patched `events` onto its status. Two call sites read it — the chip's
// precedence ladder below and the card's warning inset — and ADR-0049 lets
// those two DISAGREE on the outcome (insets stack independently of the chip, so
// a `local-only` chip can coexist with an events-down inset). They must not
// disagree on the RULE, hence one predicate. A status that hasn't arrived is
// not events-down — that's `starting`.
//
// NOTE `events === undefined` means "this daemon doesn't speak event sync",
// which for a REMOTE client could mean a pre-M4 hub. Reading it as a fault is
// sound only because the tray app ships the console and the daemon in one
// installer, so version skew is impossible here. Same reasoning licenses
// `bindHosts === undefined` (a pre-0038 daemon) falling into local-only. The
// Hub page is served by the Hub it describes, which reloads it on a
// version change (ADR-0124 §6), so the reasoning carries to it; a reader that
// can meet a Hub of another version cannot lean on it. `maxprice-hub status`
// can (#498): a binary updated under a daemon not yet restarted. It leans on
// it anyway, and soundly: it reads only a Headless Hub, on Linux, whose
// protocol version its probe has matched, and every Headless Hub speaks event
// sync, so there too a missing `events` is an archive that failed to load.
export function eventsDown(status: HubRowStatus | undefined): boolean {
  return status !== undefined && status.events === undefined;
}

// Precedence is transport-before-capability: if nothing can reach the hub,
// event-sync health is moot (clients couldn't push either way). Concurrent
// faults stay visible — the card's insets stack independently of the chip.
//
// `exited` is the shell's own record that the daemon process exited
// (`hubDaemonExited`, ADR-0112 §6). It explains why the console can't reach
// its daemon and never stands alone: an unreachable daemon the shell still
// holds as running stays "not-responding", as it always was. And it is a stop
// only once the daemon has answered this webview (a status was fetched, which
// the failing query keeps): one that never came up — a port conflict, a spawn
// failure — failed to start, and Restart hub is no answer to that.
export function hubDaemonState(
  isError: boolean,
  status: HubRowStatus | undefined,
  firewall: FirewallVerdict | undefined,
  exited: boolean,
): HubDaemonState {
  if (isError) return exited && status !== undefined ? "stopped" : "not-responding";
  // Pending, not broken: treating the first load as a fault would flash red on
  // every window open, which is how an operator learns to ignore the chip.
  if (status === undefined) return "starting";
  if (!hasNonLoopbackBind(status.bindHosts) || firewall === "blocked") return "local-only";
  if (eventsDown(status)) return "events-down";
  return "online";
}

// True when a loopback-only bind is what the operator ASKED for — `bind:
// "loopback"` resolves cleanly, while a `bind: "tailnet"` that found no
// interface carries a warning (ADR-0049). Both bind ["127.0.0.1"], so the
// warning is the only thing that tells them apart. A chosen state must not
// wear a fault color it can never clear.
export function isDeliberateLoopback(status: HubRowStatus | undefined): boolean {
  return (
    status !== undefined &&
    !hasNonLoopbackBind(status.bindHosts) &&
    (status.bindWarning ?? null) === null
  );
}

export function hubDaemonLabel(state: HubDaemonState): string {
  switch (state) {
    case "starting":
      return "Starting…";
    case "not-responding":
      return "Not responding";
    case "stopped":
      return "Stopped";
    case "local-only":
      return "Local only";
    case "events-down":
      return "Event sync down";
    case "online":
      return "Online";
  }
}

// Same load-bearing `bg-*` class names as usage-status.ts — see its header.
export function hubDaemonDot(state: HubDaemonState, deliberateLoopback: boolean): string {
  switch (state) {
    case "starting":
      return "bg-soft";
    case "not-responding":
    case "stopped":
      return "bg-bad";
    case "local-only":
      return deliberateLoopback ? "bg-soft" : "bg-warn";
    case "events-down":
      return "bg-warn";
    case "online":
      return "bg-good";
  }
}

// An unhealthy key's clause in the tray tooltip's lowercase words. The popout
// row capitalizes it (usageConnectionShortLabel below) and the hub tray app's
// trayTooltip lowercases that label again, so the row and the tooltip share one
// vocabulary.
const KEY_CLAUSE: Record<Exclude<UsageConnection, "connected">, string> = {
  expired: "key expired",
  error: "poll failing",
  disconnected: "no key",
};

// No FRESH reading of anything beyond the daemon itself exists while it isn't
// answering. Stated once because THREE surfaces apply it: the tooltip drops
// its key clause, and the popout dims its Claude account / Access / clients
// rows to a soft dot + em-dash (ADR-0050) — a stale claim beside a dead-daemon
// row would read as a second, unrelated fault.
export function noFreshReading(state: HubDaemonState): boolean {
  return state === "starting" || state === "not-responding" || state === "stopped";
}

// ── Tray popout rows (ADR-0050, map #89) ─────────────────────────────────────

// The popout's Hub dot breathes only while the state is expected to change on
// its own — starting resolves, online samples tick; fault states hold still
// (T1: a pulsing fault reads as "working on it", which a fault is not).
export function hubDotPulse(state: HubDaemonState): boolean {
  return state === "starting" || state === "online";
}

// The popout's compressed Claude-account vocabulary: KEY_CLAUSE capitalized,
// so the row and the tooltip clause can never drift apart. The console card
// keeps the shared usageConnectionLabel ("Session expired" …) — the popout is
// a glance surface and wears the tooltip's shorter words.
export function usageConnectionShortLabel(conn: UsageConnection): string {
  if (conn === "connected") return "Connected";
  const clause = KEY_CLAUSE[conn];
  return clause.charAt(0).toUpperCase() + clause.slice(1);
}

// The Access chip's vocabulary, extracted from AccessCard's JSX so the popout
// consumes the same source (the map's single-sourcing constraint). Same
// load-bearing `bg-*` names as every other dot helper.
export function accessDot(passwordProtected: boolean): string {
  return passwordProtected ? "bg-good" : "bg-warn";
}
export function accessLabel(passwordProtected: boolean): string {
  return passwordProtected ? "Password set" : "No password — open on the tailnet";
}
// The T1 compression for the popout row's right-aligned state. The unset arm
// says "No password" rather than the card's reachability clause: it mirrors
// "Password set" — one subject, two states — so the amber dot explains itself
// at a glance. A scope word ("Open on tailnet", "Tailnet only") reads as
// reassurance beside that dot, and is true of BOTH arms anyway.
export function accessShortLabel(passwordProtected: boolean): string {
  return passwordProtected ? "Password set" : "No password";
}

// The popout's clients count is LIVE-ONLY — deliberately not the roster card's
// since-start length: a bare count in a glance surface must mean "connected
// now" or it reads as a lie (T3, ADR-0050).
export function liveClientCount(clients: HubClient[]): number {
  return clients.filter((c) => c.live).length;
}

// The clients line's noun, by the live count: "1 connected client",
// "3 connected clients", and "— connected clients" while there is no count to
// show (null: the roster has not been fetched, or the daemon gave no fresh
// reading). The Popout read "1 connected clients" until ADR-0124 §7.
export function connectedClientsNoun(count: number | null): string {
  return count === 1 ? "connected client" : "connected clients";
}

// The Hub page's Machines fact's noun (#873): `1 client`, `3 clients`, `—
// clients`. Its title says Machines and connected is what it counts, so the
// value drops `connected` and holds one line beside four other facts at 1280
// wide. The hub Popout and `maxprice-hub status` keep `connectedClientsNoun`.
export function hubPageClientsNoun(count: number | null): string {
  return count === 1 ? "client" : "clients";
}

// The clients line, or null where it gives way: a stopped daemon has no
// clients to count (ADR-0112 §6). `count` is the figure the line leads with,
// null for the dimmed em dash: while the daemon gives no fresh reading the
// count would be stale, and an unfetched roster has none. Read as text it is
// `${count ?? "—"} ${noun}`.
export function hubClientsLine(
  daemon: HubDaemonState,
  liveClients: number | null,
): { count: number | null; noun: string } | null {
  if (daemon === "stopped") return null;
  const count = noFreshReading(daemon) ? null : liveClients;
  return { count, noun: connectedClientsNoun(count) };
}

// ── The key rows (ADR-0139 §10, #614 §8–§12) ────────────────────────────────

// The host a Provider's key row is named by: `claude.ai` (#614 §8). A Hub
// holds keys for Anthropic alone (ADR-0155 §9), so one row, whatever ChatGPT
// Accounts the status lists: a ChatGPT Account is shown by its login, never a
// key (ADR-0168 §8, `hubChatgptFact`).
export const HUB_PROVIDER_HOST: Readonly<Record<HubKeyProvider, string>> = {
  anthropic: "claude.ai",
};

// One Provider's keys, as its row reads them (#614 §8): how many Accounts are
// in each connection, and what the row says of them. It counts and never
// names an Account, because the Hub page shows the same row from a view that
// holds no Account (ADR-0124 §4, ADR-0139 §9).
//
// - `state`: `hubAccountsConnection`'s summary (any connected, else any
//   expired, else any failing, else none), for one key that key's own.
// - `words` and `dot` (a load-bearing `bg-*` class name, or null for the
//   soft dot): the Popout's and the page's state. One key, or none, reads
//   today's words and dot (`usageConnectionShortLabel`). Several: `N connected`
//   while every one works; `No key works` (red) when the Hub is `keyless`
//   (ADR-0138 §7) as far as counts tell it: none connected and none failing,
//   since a failing key keeps the clients on the Hub (`hubKeyless`); else the
//   one problem by name (`1 key expired`, `1 poll failing`, `1 needs a key`),
//   or `N need a key` (amber). Counts cannot tell a held key pending its first
//   read from a missing one, so it counts as needing a key here.
// - `healthy`: whether the row is good, so the tray tooltip carries it not.
export type HubKeyRow = {
  provider: HubKeyProvider;
  counts: HubKeyCounts;
  state: UsageConnection;
  words: string;
  dot: string | null;
  healthy: boolean;
};

// How many Accounts a Provider's counts hold.
export function hubKeyTotal(counts: HubKeyCounts): number {
  return counts.connected + counts.expired + counts.error + counts.disconnected;
}

const STATE_ORDER = ["connected", "expired", "error"] as const;

// One problem among several keys, by name.
const ONE_PROBLEM: Record<Exclude<UsageConnection, "connected">, string> = {
  expired: "1 key expired",
  error: "1 poll failing",
  disconnected: "1 needs a key",
};

function keyRowWords(
  counts: HubKeyCounts,
  state: UsageConnection,
): Pick<HubKeyRow, "words" | "dot" | "healthy"> {
  const total = hubKeyTotal(counts);
  if (total <= 1) {
    return {
      words: usageConnectionShortLabel(state),
      dot: usageConnectionDot(state),
      healthy: state === "connected",
    };
  }
  if (counts.connected === total) {
    return { words: `${total} connected`, dot: usageConnectionDot("connected"), healthy: true };
  }
  if (counts.connected === 0 && counts.error === 0) {
    return { words: "No key works", dot: "bg-bad", healthy: false };
  }
  const bad = total - counts.connected;
  const [only] = (["expired", "error", "disconnected"] as const).filter((c) => counts[c] > 0);
  return {
    words: bad === 1 ? ONE_PROBLEM[only!] : `${bad} need a key`,
    dot: "bg-warn",
    healthy: false,
  };
}

// From the status's Accounts (the console, the Popout, `status`'s report
// keys), or from the Hub page view's counts, which carry no Account
// (ADR-0139 §9): one row per Provider that holds keys, every one present, so a
// Hub that knows no Account still shows `claude.ai` as `No key`. An `openai`
// entry holds no key and adds no row (`hubKeyCounts`).
type KeyRowAccount =
  | Pick<HubAccount, "provider" | "connection">
  | Pick<HubOpenaiAccount, "provider">;
export function hubKeyRow(input: ReadonlyArray<KeyRowAccount> | HubKeys): HubKeyRow[] {
  const keys: HubKeys = Array.isArray(input)
    ? hubKeyCounts(input as ReadonlyArray<KeyRowAccount>)
    : (input as HubKeys);
  return (Object.keys(keys) as HubKeyProvider[]).map((provider) => {
    const counts = keys[provider];
    const state = STATE_ORDER.find((s) => counts[s] > 0) ?? "disconnected";
    return { provider, counts: { ...counts }, state, ...keyRowWords(counts, state) };
  });
}

// A key row's clause in the tray tooltip (#614 §11), null for a good row.
// One key, or none, keeps today's clause (`key expired`); several are named by
// host, `claude.ai: 1 key expired`.
export function hubKeyClause(row: HubKeyRow): string | null {
  if (row.healthy) return null;
  const words = row.words.toLowerCase();
  return hubKeyTotal(row.counts) <= 1 ? words : `${HUB_PROVIDER_HOST[row.provider]}: ${words}`;
}

// ── The Accounts card's Membership lines (#614 §3) ───────────────────────────

// What one Membership's line says, its dot (a `bg-*` class, null for soft)
// and whether it is a dead key's last reading, greyed (ADR-0138 §8). A
// Readable membership keeps today's Limits answers apart: its most used live
// window (`91%`, `82% wk`), `Idle` when none is in flight (an idle 5-hour
// window is no reading, #610), `No limits`, `Error` when its last read failed,
// `Not read yet` before any answer. An expired key's Membership shows its last
// reading, `64% wk · stale`, `Stale` with none; a forbidden one `Can't read
// limits`; a Membership of an Account with no key `Not connected`.
export type HubMembershipState = { text: string; dot: string | null; stale: boolean };

// The words a line says with no percent to show, shared by a Claude line and
// a ChatGPT workspace's one figure on the console (#873).
export const HUB_LINE_WORDS = {
  notRead: "Not read yet",
  idle: "Idle",
  noLimits: "No limits",
} as const;

export function hubMembershipState(
  connection: UsageConnection,
  membership: Pick<HubMembership, "limits" | "current">,
  nowMs: number,
): HubMembershipState {
  if (connection === "disconnected") return { text: "Not connected", dot: null, stale: false };
  const used = mostUsedWindow(membership.current ?? null, nowMs);
  const percent =
    used === null
      ? null
      : `${Math.round(used.utilizationPct)}%${windowTag(used.kind) === null ? "" : " wk"}`;
  if (connection === "expired") {
    return { text: percent === null ? "Stale" : `${percent} · stale`, dot: null, stale: true };
  }
  switch (membership.limits) {
    case null:
      return { text: HUB_LINE_WORDS.notRead, dot: null, stale: false };
    case "forbidden":
      return { text: "Can't read limits", dot: null, stale: false };
    case "error":
      return { text: "Error", dot: "bg-warn", stale: false };
    case "none":
      return { text: HUB_LINE_WORDS.noLimits, dot: "bg-good", stale: false };
    case "windows": {
      if (used === null || percent === null) {
        return { text: HUB_LINE_WORDS.idle, dot: "bg-good", stale: false };
      }
      const tone = usageTone(used.utilizationPct);
      return { text: percent, dot: tone === null ? "bg-good" : `bg-${tone}`, stale: false };
    }
  }
}

// ── The Key row (ADR-0036, ADR-0126 §3) ──────────────────────────────────────

// The console's Key row and `maxprice-hub status`'s (ADR-0127 §8), for one
// Account: what a Hub reveals about its key, set or not, when and by whom
// (ADR-0126 §3), never any part of the value. `source` "local" is the
// console's or the terminal's own write; any other value is the machine that
// auto-healed the key. An entry with no key, or none at all (a status that has
// not arrived), reads as no key, as the console's card always read it.
export function hubKeyProvenance(
  account: Pick<HubAccount, "accountUuid" | "setAt" | "source"> | undefined,
  now: number,
): string {
  if (account === undefined || !hubKeyHeld(account)) return "No key set";
  if (account.setAt === null) return "Key set (time unknown)";
  const rel = formatRelativeTime(account.setAt, now);
  if (account.source === "local" || account.source === null) return `Key set ${rel} locally`;
  return `Key set ${rel}, healed by ${account.source}`;
}

// The label a Hub surface gives one of its Accounts (ADR-0138 §9, ADR-0139
// §9): `accountLabel` of the Label directory's account entry, so a user's
// label where one is set, else `Account <first 8>`, and "Session key" for the
// unmoved legacy key, which has no Account to name (ADR-0138 §12). Never an
// email: the Hub keeps none. `labels` is the directory's `accounts` map; a
// surface that has not read it resolves as though it held nothing.
export const HUB_LEGACY_KEY_LABEL = "Session key";
export function hubAccountLabel(
  accountUuid: string | null,
  labels: Readonly<Record<string, LabelEntry>> = {},
): string {
  if (accountUuid === null) return HUB_LEGACY_KEY_LABEL;
  const entry = Object.hasOwn(labels, accountUuid) ? labels[accountUuid] : undefined;
  return accountLabel(accountUuid, null, entry?.label ?? null);
}

// The name a Hub surface gives a ChatGPT workspace (ADR-0169 §1, §2): its
// Label directory label where a user set one, else `Workspace <first 8>`,
// since a Hub is told no plan. `labels` is the directory's `organizations`
// map, which holds workspaces beside Claude's Organizations.
export function hubWorkspaceLabel(
  organizationUuid: string,
  labels: Readonly<Record<string, LabelEntry>> = {},
): string {
  const entry = Object.hasOwn(labels, organizationUuid) ? labels[organizationUuid] : undefined;
  return entry?.label ?? chatgptWorkspaceFallback(organizationUuid);
}
