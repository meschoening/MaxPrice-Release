import {
  accessDot,
  accessShortLabel,
  HUB_PROVIDER_HOST,
  hubClientsLine,
  hubKeyRow,
  type HubKeys,
  GATEWAY_STATE_TONE,
  GATEWAY_STATE_WORDS,
  type GatewayStateTone,
  byCodeUnit,
  clientFacingHost,
  displayOrganizationLabels,
  formatRelativeTime,
  eventsDown,
  hasNonLoopbackBind,
  hubAccountLabel,
  hubDaemonDot,
  hubDaemonLabel,
  hubKeyClause,
  hubKeyHeld,
  hubKeyPending,
  hubMembershipState,
  isDeliberateLoopback,
  mostUsedWindow,
  noFreshReading,
  rankMemberships,
  resolveMergeTarget,
  resolveOrganizationLabel,
  usageConnectionDot,
  usageConnectionShortLabel,
  type FirewallVerdict,
  type GatewayState,
  type HubAccount,
  type HubClient,
  type HubDaemonState,
  type HubKeyRow,
  type HubMachine,
  type HubMembershipState,
  type HubOrganization,
  type HubRowStatus,
  type LabelEntry,
  chatgptCreditsText,
  chatgptLimitsAnswerOf,
  chatgptLimitsItems,
  chatgptMostUsedPct,
  chatgptTopWindow,
  hostTimeFormat,
  HUB_CHATGPT_NAME,
  HUB_LINE_WORDS,
  hubChatgptSignedOut,
  hubOpenaiReadability,
  hubWorkspaceLabel,
  orderChatgptMemberships,
  trayWindowTag,
  usageTone,
  type ChatgptLiveReading,
  type HubOpenaiAccount,
  type TimeDisplay,
} from "@maxprice/shared";
import { dotVariant } from "./dot-variant";

// An IPv6 host (the Tailscale ULA, fd7a:…) must be bracketed so a `host:port`
// render is unambiguous AND paste-able back into Settings (`new URL` rejects an
// unbracketed v6 authority). A v4 host or a hostname passes through untouched.
function bracketHost(host: string): string {
  return host.includes(":") ? `[${host}]` : host;
}

export function formatListenAddr(hubUrl: string): string {
  try {
    const u = new URL(hubUrl);
    const host = bracketHost(u.hostname);
    return u.port ? `${host}:${u.port}` : host;
  } catch {
    return "—";
  }
}

// The address clients join (ADR-0038), the Access card's Address row and the
// console header's address (ADR-0163 §3): the CLIENT-FACING address — what other
// machines type into Settings — not the console's own loopback URL. Its host
// is clientFacingHost's, the rule the Headless Hub setup's join address
// shares (ADR-0128 §5), and a loopback-only bind shows its first host. Every
// bind shares one port (the daemon serves all hosts on config.port), so the
// port comes from the loopback hub URL. Falls back to the old URL-only render
// for a pre-0038 daemon.
export function formatListening(
  bindHosts: string[] | undefined,
  hubUrl: string | undefined,
): string {
  const hosts = bindHosts ?? [];
  const [first] = hosts;
  if (first === undefined) return hubUrl !== undefined ? formatListenAddr(hubUrl) : "—";
  const host = clientFacingHost(hosts) ?? first;
  let port = "";
  if (hubUrl !== undefined) {
    try {
      port = new URL(hubUrl).port;
    } catch {
      // fall through — host alone
    }
  }
  const shown = bracketHost(host);
  return port !== "" ? `${shown}:${port}` : shown;
}

// The Windows-firewall warning gate (ADR-0038): only a hub that WANTS inbound
// (non-loopback bind) with a positively-blocked verdict warns. "unsupported"
// (non-Windows) and an unavailable check (pending/errored) stay silent — the
// warning must never train the operator to ignore it.
export function showFirewallWarning(
  bindHosts: string[] | undefined,
  check: FirewallVerdict | undefined,
): boolean {
  return hasNonLoopbackBind(bindHosts) && check === "blocked";
}

// ── Starts at login (ADR-0051) ───────────────────────────────────────────────
//
// The five states the `autostart_status` Tauri command can report. Like the
// firewall verdict (`FirewallVerdict`, @maxprice/shared), the union is declared
// once so the query and the presentation narrow to the same one.
export type AutostartState =
  | "on" // a Run value naming THIS exe
  | "disabled-by-user" // switched off in Task Manager's Startup tab
  | "not-registered" // no entry, or one naming some other exe
  | "dev-build" // running out of the build tree, which owns no entry by design
  | "unsupported"; // not Windows / no Tauri host

// The row's text, and whether it reads as a warning. `null` ⇒ render no row at
// all: on a platform where we don't manage the login entry, and in the
// standalone-Vite debug renderer, an autostart row would be inventing a fact.
//
// The hub is an ALWAYS-ON daemon whose whole job assumes it survives a reboot,
// so "no" is worth a colour — but only where it contradicts intent. A Task
// Manager opt-out is the operator's own decision (ADR-0051 honours it rather
// than silently overriding it, as every launch used to), and a dev build owns
// no entry on purpose; neither is a problem, so neither is tinted.
export function autostartRow(state: AutostartState): { value: string; warn: boolean } | null {
  switch (state) {
    case "on":
      return { value: "Yes", warn: false };
    case "disabled-by-user":
      return { value: "No — disabled in Task Manager", warn: false };
    case "not-registered":
      return { value: "No — not registered", warn: true };
    case "dev-build":
      return { value: "No — dev build", warn: false };
    case "unsupported":
      return null;
  }
}

// ── Tray tooltip (ADR-0049) ──────────────────────────────────────────────────

// The tray tooltip, composed whole and passed verbatim to the Rust
// `set_tray_tooltip` (ADR-0049) — which takes a finished string and sets it, no
// longer interpreting a status token through a four-arm match that held a
// second copy of this vocabulary in another language. The words now live in one
// language, covered by this module's tests. The tray is the only hub UI while
// the window is hidden — and the tray app autostarts — so it must carry BOTH
// facts, not just one.
//
// Its key clauses are the key rows' (@maxprice/shared's hubKeyClause, #614
// §11): one per Provider whose row is not good, so the rows and the tooltip
// share one vocabulary. One key keeps today's clause (`· key expired`);
// several are named by host (`· claude.ai: 1 key expired`). Windows shows a
// tray tooltip whole up to 63 characters (tray-icon sets no cbSize, #646);
// the words stay within it (the test measures the longest).
export function trayTooltip(state: HubDaemonState, rows: readonly HubKeyRow[] | undefined): string {
  const head = `MaxPrice Hub — ${hubDaemonLabel(state).toLowerCase()}`;
  if (noFreshReading(state) || rows === undefined) return head;
  const clauses = rows.map(hubKeyClause).filter((clause) => clause !== null);
  return [head, ...clauses].join(" · ");
}

// ── Tray icon tone (ADR-0148 §3) ─────────────────────────────────────────────

// The tray icon's tone, which the macOS menu-bar icon carries (Map 9, #755):
// the dot beside the Hub's state in the Popout, the console's header and the
// Hub page, by the same two helpers they call, so the icon and the state never
// disagree. A deliberate loopback bind is soft there and
// here. Rust's `set_tray_tone` reads these four words; Windows keeps its orb.
export type TrayTone = ReturnType<typeof dotVariant>;

export function trayTone(state: HubDaemonState, status: HubRowStatus | undefined): TrayTone {
  return dotVariant(hubDaemonDot(state, isDeliberateLoopback(status)));
}

// ── The hub Popout (ADR-0163 §2) ─────────────────────────────────────────────

// What the hub Popout lists under its headline: only what needs doing, a key
// row or the Access row while its dot is not the good one, in the rows' order
// and words (@maxprice/shared's hub-rows.ts). Nothing while the daemon gives
// no fresh reading: a stale claim beside a dead daemon would read as a second
// fault (`noFreshReading`), and a stopped daemon's one job is Restart hub.
export type PopoutAttentionRow = { key: string; name: string; words: string; dot: string | null };

// A ChatGPT Account every machine using it reports signed out of Codex is
// listed too, `ChatGPT · 1 signed out` (ADR-0168 §8), after the key rows:
// the Hub cannot sign in, so it is said and nothing more.
export function popoutAttentionRows(
  daemon: HubDaemonState,
  keys: ReadonlyArray<Pick<HubAccount, "provider" | "connection">> | HubKeys | undefined,
  passwordProtected: boolean,
  chatgpt: ReadonlyArray<Pick<HubOpenaiAccount, "connection">> = [],
): PopoutAttentionRow[] {
  if (noFreshReading(daemon)) return [];
  const rows: PopoutAttentionRow[] = hubKeyRow(keys ?? [])
    .filter((row) => !row.healthy)
    .map((row) => ({
      key: row.provider,
      name: HUB_PROVIDER_HOST[row.provider],
      words: row.words,
      dot: row.dot,
    }));
  const signedOut = hubChatgptSignedOut(chatgpt);
  if (signedOut > 0) {
    rows.push({
      key: "chatgpt",
      name: HUB_CHATGPT_NAME,
      words: `${formatCount(signedOut)} signed out`,
      dot: "bg-warn",
    });
  }
  if (!passwordProtected) {
    rows.push({
      key: "access",
      name: "Access",
      words: accessShortLabel(false),
      dot: accessDot(false),
    });
  }
  return rows;
}

// What the Popout shows, as the shell sizes its window by it (ADR-0163 §2,
// popout.rs `PopoutShape`): the rows that need doing and whether Restart hub
// stands above the actions. The Popout renders from it and TrayStatus reports
// it, so the window and the markup read one derivation.
export type PopoutShape = { rows: PopoutAttentionRow[]; restart: boolean };

export function popoutShape(
  daemon: HubDaemonState,
  status:
    | {
        accounts: ReadonlyArray<Pick<HubAccount, "provider" | "connection">>;
        chatgpt?: ReadonlyArray<Pick<HubOpenaiAccount, "connection">>;
        passwordProtected?: boolean;
      }
    | undefined,
): PopoutShape {
  return {
    rows: popoutAttentionRows(
      daemon,
      status?.accounts,
      status?.passwordProtected ?? false,
      status?.chatgpt,
    ),
    restart: daemon === "stopped",
  };
}

// The line under the headline's state: the clients line in its shared words
// (`3 connected clients`, `— connected clients` with no fresh count), and for
// a stopped daemon, which has none, what Restart hub does.
export function popoutHeadlineLine(daemon: HubDaemonState, liveClients: number | null): string {
  const clients = hubClientsLine(daemon, liveClients);
  if (clients === null) return "Restart it to serve the fleet again.";
  return `${clients.count ?? "—"} ${clients.noun}`;
}

// ── Needs attention (ADR-0163 §3) ────────────────────────────────────────────

// One thing the console's Needs attention Container lists: its dot, what is
// wrong, one line of consequence, and the one fix, which the Container draws
// as its filled button. A fault with no fix in the console (the bind
// resolution's own warning) lists with no button.
export type AttentionFix =
  | { kind: "restart" }
  | { kind: "firewall" }
  | { kind: "key"; account: string; label: string }
  | { kind: "add-key" }
  | { kind: "password" };

export type AttentionItem = {
  key: string;
  dot: "warn" | "bad";
  title: string;
  sub: string | null;
  // A command the sub names, drawn as code where it stands in the sub.
  command?: string;
  fix: AttentionFix | null;
};

// The fix's button words. `Replace key…` for a key the Hub holds, `Add key…`
// for one it does not, as the Accounts card's own buttons read.
export function attentionFixLabel(fix: AttentionFix): string {
  switch (fix.kind) {
    case "restart":
      return "Restart hub";
    case "firewall":
      return "Allow through firewall…";
    case "key":
      return fix.label;
    case "add-key":
      return "Add key…";
    case "password":
      return "Set password…";
  }
}

// An Account that needs a key, as one item.
function keyItem(
  account: HubAccount,
  labels: Readonly<Record<string, LabelEntry>> | undefined,
): AttentionItem {
  const id = account.accountUuid ?? "legacy";
  const name = hubAccountLabel(account.accountUuid, labels);
  const replace = { kind: "key", account: id, label: "Replace key…" } as const;
  switch (account.connection) {
    case "expired":
      return {
        key: `key:${id}`,
        dot: "warn",
        title: `${name}’s key expired`,
        sub: "Its limits show their last reading until a new key is saved.",
        fix: replace,
      };
    case "error":
      return {
        key: `key:${id}`,
        dot: "warn",
        title: `${name}’s limits can’t be read`,
        sub: "Its last read failed. A fresh key fixes a key claude.ai refused.",
        fix: replace,
      };
    default:
      return {
        key: `key:${id}`,
        dot: "warn",
        title: `${name} has no key`,
        sub: "Its limits aren’t read until a key is saved.",
        fix: { kind: "key", account: id, label: hubKeyHeld(account) ? "Replace key…" : "Add key…" },
      };
  }
}

// A ChatGPT Account every machine using it reports signed out of Codex
// (ADR-0168 §8): listed in words, with no button, since the Hub cannot sign
// in and `codex login` runs on a machine it cannot name (ADR-0155's
// residual). Named as every Hub surface names it, `Account user-AbC`.
export const CODEX_LOGIN = "codex login";
function signedOutItem(account: HubOpenaiAccount): AttentionItem {
  return {
    key: `chatgpt:${account.accountUuid}`,
    dot: "warn",
    title: `${hubAccountLabel(account.accountUuid)} is signed out of Codex`,
    sub: `ChatGPT’s limits come from Codex’s logs until a machine using this login runs ${CODEX_LOGIN}. The Hub can’t sign in.`,
    command: CODEX_LOGIN,
    fix: null,
  };
}

// Everything that needs doing, most urgent first: a stopped daemon or one not
// responding, what keeps machines from reaching the Hub, a broken event
// archive, then each Account that needs a key, each ChatGPT Account signed
// out of Codex, and a missing password. The same predicates the
// console has always warned on (`eventsDown`, `showFirewallWarning`,
// `accountNeedsKey`, `accessDot`); while the daemon gives no fresh reading
// only its own state is listed, since every other claim would be stale, and
// a Hub still starting lists nothing (#873).
export function attentionItems({
  daemon,
  status,
  firewall,
  labels,
}: {
  daemon: HubDaemonState;
  status:
    | (HubRowStatus & {
        accounts: readonly HubAccount[];
        chatgpt?: readonly HubOpenaiAccount[];
      })
    | undefined;
  firewall: FirewallVerdict | undefined;
  labels: Readonly<Record<string, LabelEntry>> | undefined;
}): AttentionItem[] {
  if (daemon === "stopped") {
    return [
      {
        key: "stopped",
        dot: "bad",
        title: "The hub’s daemon stopped",
        sub: "Machines can’t reach the Hub until it restarts.",
        fix: { kind: "restart" },
      },
    ];
  }
  if (daemon === "not-responding") {
    // Restart hub relaunches the app, which brings up a daemon that hangs or
    // never answered (#873); the cards grey what it last said.
    return [
      {
        key: "not-responding",
        dot: "bad",
        title: "The hub isn’t responding",
        sub:
          status === undefined
            ? "The console can’t reach its daemon."
            : "The console can’t reach its daemon. The cards show its last answer.",
        fix: { kind: "restart" },
      },
    ];
  }
  if (noFreshReading(daemon) || status === undefined) return [];
  const items: AttentionItem[] = [];
  if (showFirewallWarning(status.bindHosts, firewall)) {
    items.push({
      key: "firewall",
      dot: "warn",
      title: "Windows Firewall blocks tailnet connections",
      sub: "Other machines can’t reach this Hub.",
      fix: { kind: "firewall" },
    });
  }
  const bindWarning = status.bindWarning ?? null;
  if (bindWarning !== null) {
    items.push({ key: "bind", dot: "warn", title: bindWarning, sub: null, fix: null });
  }
  if (eventsDown(status)) {
    items.push({
      key: "events",
      dot: "warn",
      title: "The fleet event archive failed to load",
      sub: "Machines can’t push events until the hub restarts.",
      fix: { kind: "restart" },
    });
  }
  if (status.accounts.length === 0) {
    items.push({
      key: "no-key",
      dot: "warn",
      title: "No claude.ai key yet",
      sub: "The Hub reads no limits until a key is saved.",
      fix: { kind: "add-key" },
    });
  }
  for (const account of status.accounts) {
    if (accountNeedsKey(account)) items.push(keyItem(account, labels));
  }
  for (const account of status.chatgpt ?? []) {
    if (account.connection === "signed-out") items.push(signedOutItem(account));
  }
  if (!status.passwordProtected) {
    items.push({
      key: "password",
      dot: "warn",
      title: "No password set",
      sub: "Anyone who can reach the Hub can change its settings.",
      fix: { kind: "password" },
    });
  }
  return items;
}

// Live first, then most-recently-seen. ISO-8601 strings compare lexicographi-
// cally in time order, so localeCompare is order-equivalent. Non-mutating.
export function sortClients(clients: HubClient[]): HubClient[] {
  return [...clients].sort(
    (a, b) => Number(b.live) - Number(a.live) || b.lastSeenAt.localeCompare(a.lastSeenAt),
  );
}

export function shortMachineId(id: string): string {
  return id.slice(0, 8);
}

export function clientPrimaryLabel(client: HubClient): string {
  if (client.hostname !== null && client.hostname.length > 0) return client.hostname;
  return shortMachineId(client.machineId);
}

export function clientStateDot(live: boolean): string {
  return live ? "bg-good" : "bg-soft";
}

// ── Machines card (ADR-0041 M7) ──────────────────────────────────────────────

// Live first, then most-recently-seen (nulls last), then name — the roster's
// sort generalized to nullable lastSeenAt.
export function sortMachines(machines: HubMachine[]): HubMachine[] {
  return [...machines].sort(
    (a, b) =>
      Number(b.live ?? false) - Number(a.live ?? false) ||
      (b.lastSeenAt ?? "").localeCompare(a.lastSeenAt ?? "") ||
      a.name.localeCompare(b.name),
  );
}

export function machineStateDot(m: HubMachine): string {
  return (m.live ?? false) ? "bg-good" : "bg-soft";
}

// Share posture, derived — never on the wire (the hub is never told toggle
// state; ADR-0041). lastPushAt is since-daemon-start (in-memory, like the
// roster): after a hub restart an idle-but-synced sharer reads "not sharing"
// until its next push — accepted, the roster's documented posture.
export function machinePosture(m: HubMachine): string | null {
  if ((m.eventCount ?? 0) === 0) return "never shared";
  if ((m.lastPushAt ?? null) === null) return "not sharing";
  return null;
}

// The purge dialog's "recent events will return unless sharing is off" gate.
export function stillSharing(m: HubMachine): boolean {
  return (m.live ?? false) && (m.lastPushAt ?? null) !== null;
}

// Transitive mergedInto resolution (cycle-guarded), delegating to the shared
// resolver (ADR-0041). Null when unmerged or the chain dangles (its target was
// purged — the row renders standalone again). Resolves from m.mergedInto (not
// m's own id) so a self-referential cycle a→b→a still names b, the historical
// behavior. The shared resolver returns the terminal ID; we map it to a NAME,
// null when that machine isn't in the directory (dangling).
export function resolveMergeTargetName(m: HubMachine, all: HubMachine[]): string | null {
  if (m.mergedInto === null) return null;
  const targetId = resolveMergeTarget(all, m.mergedInto);
  const target = all.find((x) => x.machineId === targetId);
  return target?.name ?? null;
}

// "live · pushed 2m ago" / "seen 1h ago · not sharing" / "not seen since hub
// start · never shared". Merged rows show the alias instead of posture.
export function machineSubline(m: HubMachine, now: number, all: HubMachine[] = []): string {
  const liveness =
    (m.live ?? false)
      ? "live"
      : (m.lastSeenAt ?? null) !== null
        ? `seen ${formatRelativeTime(m.lastSeenAt ?? null, now)}`
        : "not seen since hub start";
  const merged = m.mergedInto !== null ? resolveMergeTargetName(m, all) : null;
  if (merged !== null) return `${liveness} · merged into ${merged}`;
  const parts = [liveness];
  if ((m.lastPushAt ?? null) !== null)
    parts.push(`pushed ${formatRelativeTime(m.lastPushAt ?? null, now)}`);
  const posture = machinePosture(m);
  if (posture !== null) parts.push(posture);
  return parts.join(" · ");
}

// ── Organizations (#294) ─────────────────────────────────────────────────────

// uuid → the Organization label to render, by the shared rule: labels that
// match case-insensitively all carry their uuid's first 8.
export function organizationLabels(rows: readonly HubOrganization[]): Map<string, string> {
  return displayOrganizationLabels(rows);
}

// Whether one held key's last listing names a row (ADR-0139 §9): an
// Account's key by the row's `listedBy`; the unmoved legacy key, which
// `listedBy` never names, by its own entry's Memberships, which are its
// listing's Organizations (and only those: no event tag names a legacy key).
function listedByKey(row: HubOrganization, key: HubAccount): boolean {
  if (key.accountUuid === null) return key.memberships.some((m) => m.organizationUuid === row.uuid);
  return row.listedBy.includes(key.accountUuid);
}

// What one held key discovered: the rows its listing names, in roster order.
// Nothing while the key has no answer (`disconnected`), as the single key's
// card always read it.
export function keyOrganizations(
  rows: readonly HubOrganization[] | undefined,
  key: HubAccount,
): HubOrganization[] {
  if (rows === undefined || key.connection === "disconnected") return [];
  return rows.filter((row) => listedByKey(row, key));
}

// The account card's Organization row: none → an em dash, one → its label,
// more → a count.
export function accountOrganizationValue(
  discovered: readonly HubOrganization[],
  labels: Map<string, string>,
): string {
  const [first] = discovered;
  if (first === undefined) return "—";
  if (discovered.length === 1) return labels.get(first.uuid) ?? first.label;
  return `${formatCount(discovered.length)} organizations`;
}

// An Organization's label on the console: the roster's display label (a
// collision suffix included), else the default an unlabelled Organization
// resolves to.
export function organizationLabelOf(uuid: string, labels: Map<string, string>): string {
  return (
    labels.get(uuid) ??
    resolveOrganizationLabel({ uuid, rename: null, login: null, hints: null }).label
  );
}

// ── The Accounts card (#614 §1–§7) ───────────────────────────────────────────

// Whether the console keeps today's Claude account card (#614 §7): a Hub
// that knows no Account yet, or a single Account with at most one
// Membership, and no ChatGPT Account, which only the Accounts card lists
// (ADR-0168 §8). Anything more gets the Accounts card.
export function todayAccountLook(
  accounts: readonly HubAccount[] | undefined,
  chatgpt: readonly HubOpenaiAccount[] | undefined = [],
): boolean {
  const all = accounts ?? [];
  if ((chatgpt ?? []).length > 0) return false;
  return all.length === 0 || (all.length === 1 && all[0]!.memberships.length <= 1);
}

// The Organization roster's rows that are Claude's: the Hub's answer lists
// every Label directory entry, so a ChatGPT workspace a user renamed is a
// row there too (ADR-0169 §1). Claude's labels, their collision suffixes
// and the Home line count read these alone (ADR-0169 §6).
export function claudeOrganizationRows(
  rows: readonly HubOrganization[] | undefined,
  chatgpt: readonly HubOpenaiAccount[] | undefined,
): HubOrganization[] | undefined {
  if (rows === undefined) return undefined;
  const workspaces = new Set(
    (chatgpt ?? []).flatMap((account) => account.memberships.map((m) => m.organizationUuid)),
  );
  return rows.filter((row) => !workspaces.has(row.uuid));
}

// An Account's state on its row: today's short words (Connected, Key expired,
// Poll failing, No key), and `Not read yet` for a key held but not yet read
// (`hubKeyPending`), which is no missing key.
export function accountState(account: HubAccount): { text: string; dot: string | null } {
  if (hubKeyPending(account)) return { text: "Not read yet", dot: null };
  return {
    text: usageConnectionShortLabel(account.connection),
    dot: usageConnectionDot(account.connection),
  };
}

// Whether an Account needs a key (#614 §1, §5): one whose key does not work,
// or that has none. A key pending its first read does not.
export function accountNeedsKey(account: HubAccount): boolean {
  return account.connection !== "connected" && !hubKeyPending(account);
}

// The card head's count (#614 §1, ADR-0168 §8): every Account of both
// Providers, `5`, `5 · 2 need a key`, `3 · 1 signed out`, or both.
export function accountsHead(
  accounts: readonly HubAccount[],
  chatgpt: readonly HubOpenaiAccount[] = [],
): string {
  const need = accounts.filter(accountNeedsKey).length;
  const signedOut = hubChatgptSignedOut(chatgpt);
  const parts = [formatCount(accounts.length + chatgpt.length)];
  if (need > 0) parts.push(`${formatCount(need)} ${need === 1 ? "needs" : "need"} a key`);
  if (signedOut > 0) parts.push(`${formatCount(signedOut)} signed out`);
  return parts.join(" · ");
}

// The card head's dot: the claude.ai key row's, warn while a ChatGPT Account
// is signed out and the keys are good.
export function accountsHeadDot(
  accounts: readonly HubAccount[],
  chatgpt: readonly HubOpenaiAccount[] = [],
): string | null {
  const [row] = hubKeyRow(accounts);
  const dot = row?.dot ?? null;
  return hubChatgptSignedOut(chatgpt) > 0 && row?.healthy === true ? "bg-warn" : dot;
}

// ── A ChatGPT Account on the Accounts card (ADR-0168 §8, #801) ───────────────

// Its state where a Claude Account has its key's: how the homes of the
// Hub's connected machines are signed in to it, combined (ADR-0155 §9), or
// `Logs only` for one no connected machine's home reports.
export function chatgptAccountState(account: Pick<HubOpenaiAccount, "connection">): {
  text: string;
  dot: string | null;
} {
  switch (account.connection) {
    case "connected":
      return { text: "Signed in", dot: "bg-good" };
    case "signed-out":
      return { text: "Signed out", dot: "bg-warn" };
    case "no-codex":
      return { text: "No Codex", dot: "bg-warn" };
    case null:
      return { text: "Logs only", dot: null };
  }
}

// The line under it: that it has no key and is read by the machines signed in
// to it, or why its limits come from Codex's logs alone. The Hub cannot name
// a machine whose Codex signed out (ADR-0155's residual), so it says every
// machine using the login is.
export function chatgptAccountSub(account: Pick<HubOpenaiAccount, "connection">): string {
  switch (account.connection) {
    case "connected":
      return "No key: read by the machines signed in to it";
    case "signed-out":
      return "Every machine using this login is signed out of Codex. Limits come from Codex’s logs.";
    case "no-codex":
      return "No machine using this login has a Codex to read limits with. Limits come from Codex’s logs.";
    case null:
      return "No connected machine reports this login";
  }
}

// A Hub surface's clock words: the Hub has no time settings of its own, so a
// 5-hour window's reset reads in this host's hour cycle, as `maxprice-hub
// status` reads it.
export function hubTimeDisplay(): TimeDisplay {
  return { timeFormat: hostTimeFormat() };
}

// One ChatGPT Membership's line: its workspace by the Label directory's
// label, else `Workspace <first 8>` (a Hub is told no plan, ADR-0169 §2), and
// one figure, as a Claude line has (`chatgptFigure`, #873), with `not
// readable now` for an Unreadable membership (ADR-0168 §2). The terminals'
// phrase (`chatgptLimitsPhrase`, ADR-0154 §7) is its `detail`, item by item,
// which the line shows on demand. Its dot is its most used live window's
// tone, soft with none or while Unreadable. Nothing is greyed: no ChatGPT
// reading is stale (ADR-0152 §4).
export function chatgptMembershipLines(
  account: HubOpenaiAccount,
  workspaceLabels: Readonly<Record<string, LabelEntry>> | undefined,
  nowMs: number,
  display: TimeDisplay = hubTimeDisplay(),
): AccountMembershipLine[] {
  const rows = account.memberships.map((m) => ({
    accountUuid: account.accountUuid,
    organizationUuid: m.organizationUuid,
    reading: m.current ?? null,
    label: hubWorkspaceLabel(m.organizationUuid, workspaceLabels),
    unreadable: hubOpenaiReadability(account, m.organizationUuid) === "unreadable",
  }));
  return orderChatgptMemberships(rows, (row) => row.label, nowMs).map((row) => {
    const peak = chatgptMostUsedPct(row.reading, nowMs);
    const figure = chatgptFigure(row.reading, nowMs);
    const tone = peak === null ? null : usageTone(peak);
    return {
      organizationUuid: row.organizationUuid,
      label: row.label,
      state: {
        text: row.unreadable ? `${figure} · not readable now` : figure,
        dot: row.unreadable || peak === null ? null : tone === null ? "bg-good" : `bg-${tone}`,
        stale: false,
      },
      peak,
      detail: chatgptLimitsItems(row.reading, { now: nowMs, display }),
    };
  });
}

// A ChatGPT workspace's one figure (#873), in a Claude line's words: its
// most used shown window in flight (ADR-0173), tagged as the Popout tags it
// (ADR-0168 §7), `57% wk` or `91%` for a 5-hour one; `Idle` when every window
// has reset; for a reading that shows no window, its balance, `1,250
// credits`, or `No limits`; `Not read yet` before any reading.
export function chatgptFigure(reading: ChatgptLiveReading | null, nowMs: number): string {
  if (reading === null) return HUB_LINE_WORDS.notRead;
  const top = chatgptTopWindow(reading, nowMs);
  if (top !== null && top.pct !== null) {
    const tag = trayWindowTag(top.kind);
    return `${Math.round(top.pct)}%${tag === null ? "" : ` ${tag}`}`;
  }
  switch (chatgptLimitsAnswerOf(reading)) {
    case "windows":
      return HUB_LINE_WORDS.idle;
    case "credits-only":
      return chatgptCreditsText(reading.credits!);
    default:
      return HUB_LINE_WORDS.noLimits;
  }
}

// An Account of either Provider, as the one list ranks them.
export type ConsoleAccount = HubAccount | HubOpenaiAccount;

// Whether an Account needs something done: a Claude key that does not work,
// or a ChatGPT login every machine using it reports signed out.
export function consoleAccountNeeds(account: ConsoleAccount): boolean {
  return account.provider === "openai"
    ? account.connection === "signed-out"
    : accountNeedsKey(account);
}

// One Membership line of an Account row: its Organization, label and state.
export type AccountMembershipLine = {
  organizationUuid: string;
  label: string;
  state: HubMembershipState;
  // The highest live percent, for the fold's `none above X%`.
  peak: number | null;
  // A ChatGPT workspace's limits, resets and read times, one item a line,
  // shown on demand under its figure (#873); absent on a Claude line.
  detail?: readonly string[];
};

// An Account's Memberships, ranked by the one most used ordering (#610,
// `rankMemberships`), each with its line's words.
export function accountMembershipLines(
  account: HubAccount,
  labels: Map<string, string>,
  nowMs: number,
): AccountMembershipLine[] {
  const ranked = rankMemberships(
    account.memberships.map((membership) => ({
      membership,
      key: membership.organizationUuid,
      label: organizationLabelOf(membership.organizationUuid, labels),
      connection: account.connection,
      limits: membership.limits,
      reading: membership.current ?? null,
    })),
    nowMs,
  );
  return ranked.map((m) => ({
    organizationUuid: m.key,
    label: m.label,
    state: hubMembershipState(account.connection, m.membership, nowMs),
    peak: mostUsedWindow(m.reading, nowMs)?.utilizationPct ?? null,
  }));
}

// The Accounts in the card's order (#614 §2), both Providers in one list
// (ADR-0168 §8): those needing a key or signed out first, then by their most
// used Membership, then by label. A ChatGPT Account takes no label, so it is
// `Account <first 8>` whatever the directory holds (ADR-0169 §4).
export function rankHubAccounts<T extends ConsoleAccount>(
  accounts: readonly T[],
  accountLabels: Readonly<Record<string, LabelEntry>> | undefined,
  nowMs: number,
): T[] {
  const keyed = accounts.map((account) => ({
    account,
    need: consoleAccountNeeds(account),
    peak: Math.max(
      Number.NEGATIVE_INFINITY,
      ...(account.provider === "openai"
        ? account.memberships.map(
            (m) => chatgptMostUsedPct(m.current ?? null, nowMs) ?? Number.NEGATIVE_INFINITY,
          )
        : account.memberships.map(
            (m) =>
              mostUsedWindow(m.current ?? null, nowMs)?.utilizationPct ?? Number.NEGATIVE_INFINITY,
          )),
    ),
    label:
      account.provider === "openai"
        ? hubAccountLabel(account.accountUuid)
        : hubAccountLabel(account.accountUuid, accountLabels),
  }));
  keyed.sort(
    (a, b) =>
      Number(b.need) - Number(a.need) ||
      (b.peak === a.peak ? 0 : b.peak > a.peak ? 1 : -1) ||
      byCodeUnit(a.label, b.label) ||
      byCodeUnit(a.account.accountUuid ?? "", b.account.accountUuid ?? ""),
  );
  return keyed.map((k) => k.account);
}

// The fold past the first lines (#614 §3): `4 more, none above 30%`, or
// `4 more` when none of them holds a live window.
export function membershipFold(rest: readonly AccountMembershipLine[]): string {
  const peaks = rest.map((m) => m.peak).filter((p): p is number => p !== null);
  const head = `${formatCount(rest.length)} more`;
  return peaks.length === 0 ? head : `${head}, none above ${Math.round(Math.max(...peaks))}%`;
}

// ── The Machines card's Home lines (#614 §6) ─────────────────────────────────

// What the Home lines need: the Organization labels, the Account labels, and
// whether the Provider has several Accounts (then the Account is named).
export type HomeLineContext = {
  organizations: Map<string, string>;
  accountLabels: Readonly<Record<string, LabelEntry>> | undefined;
  severalAccounts: boolean;
};

// The Home lines are shown once the console knows more than one Organization
// or more than one Account (#614 §6); with one of each there is nothing to
// tell apart, and today's card shows no line. Null hides every line.
export function homeLineContext(
  rows: readonly HubOrganization[] | undefined,
  machines: readonly HubMachine[],
  accounts: readonly HubAccount[] | undefined,
  accountLabels: Readonly<Record<string, LabelEntry>> | undefined,
): HomeLineContext | null {
  const severalAccounts = (accounts ?? []).length > 1;
  if (knownOrganizationCount(rows, machines) <= 1 && !severalAccounts) return null;
  return { organizations: organizationLabels(rows ?? []), accountLabels, severalAccounts };
}

// The Home line count is what the console knows: every row's uuid, listed
// or directory-only, joined with every machine's published Home membership's
// Organization (ADR-0139 §6). The Hub's directory holds renames only, so
// counting it alone would hide every Home.
export function knownOrganizationCount(
  rows: readonly HubOrganization[] | undefined,
  machines: readonly HubMachine[],
): number {
  const known = new Set((rows ?? []).map((row) => row.uuid));
  for (const machine of machines) {
    const home = machine.homeMemberships?.anthropic?.organizationUuid ?? null;
    if (home !== null) known.add(home);
  }
  return known.size;
}

// A machine's Home line per Provider (#614 §6), `Home: Acme Team`, or with
// several Accounts `Home: Work · Acme Team`; a machine that published none
// reads `Home: not set`. v7 carries one Provider, so one line.
export function machineHomeLines(machine: HubMachine, context: HomeLineContext): string[] {
  const home = machine.homeMemberships?.anthropic ?? null;
  if (home === null) return ["Home: not set"];
  const organization = organizationLabelOf(home.organizationUuid, context.organizations);
  if (!context.severalAccounts || home.accountUuid === null) return [`Home: ${organization}`];
  return [`Home: ${hubAccountLabel(home.accountUuid, context.accountLabels)} · ${organization}`];
}

// ── The Gateways card (ADR-0141 §8) ─────────────────────────────────────────

// A Gateway's state as its drainer last found it, in the shared words and
// glass dot variant (packages/shared's `gateway-words.ts`, #673).
export function gatewayState(state: GatewayState): { text: string; dot: GatewayStateTone } {
  return { text: GATEWAY_STATE_WORDS[state], dot: GATEWAY_STATE_TONE[state] };
}

// The row's subline: the age of the Gateway's newest drained record.
export function gatewayLastRecord(lastRecordAt: string | null, now: number): string {
  return lastRecordAt === null
    ? "No record yet"
    : `Last record ${formatRelativeTime(lastRecordAt, now)}`;
}

// ── Archive rows + hygiene (M7, #41) ─────────────────────────────────────────

// Grouped integer render (the mock's `12,847` / `8,921` — en-US so the
// grouping is stable regardless of host locale, like every other formatter).
export function formatCount(n: number): string {
  return n.toLocaleString("en-US");
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"] as const;
  let value = n;
  let unit = -1;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}
