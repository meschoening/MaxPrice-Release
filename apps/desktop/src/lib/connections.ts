import { formatRelativeTime, hubConnectionLabel, seedPercent } from "@maxprice/shared";
import type {
  ChatgptMembershipStatus,
  CodexBinaryStatus,
  CodexKeychainStatus,
  HubConnection,
  UsageConnection,
} from "@maxprice/shared";
import {
  CHATGPT_ACCOUNT_WORDS,
  chatgptAccountState,
  chatgptStatusFault,
} from "./chatgpt-connection";
import type { ConnectionState } from "@/state/use-live-status";
import { NO_CODEX_HOME } from "./accounts-view";
import {
  hubFootLine,
  saturationFootLine,
  stickyHubConnection,
  usageFootLine,
  watcherFootLine,
} from "./foot-status";
import { isStale } from "./stale-status";
import type { DotVariant } from "./dot-variant";

// The top bar's status and the Connections panel it opens (ADR-0162 §5): a
// dot and a few words for the worst connection, and a row for each thing the
// app is connected to. Pure, so the precedence and the wording are testable;
// the stale and sticky rules stay `stale-status.ts`' and `foot-status.ts`',
// which the sidebar's foot used before the top bar replaced it.

export interface ConnectionsInput {
  connectionState: ConnectionState;
  usageConnection: UsageConnection;
  // The Head membership's last successful read (ADR-0145 §6).
  usageLastReadAt: string | null;
  hubConnection: HubConnection;
  lastSettledHub: HubConnection | null;
  hubSeed: { cursor: number; target: number } | null;
  saturated: boolean;
  watcherDegraded: boolean;
  // The fleet's alias-folded machines while the machine gate holds, else 0.
  machineCount: number;
  // ChatGPT's tracked Memberships off the status and the Codex binary
  // (#801): none while ChatGPT is not tracked, and then no row.
  chatgpt?: readonly ChatgptMembershipStatus[];
  codexBinary?: CodexBinaryStatus | null;
  // This machine's Keychain homes (#893), null while the status carries none.
  codexKeychain?: CodexKeychainStatus | null;
  // The Codex homes the sidecar reads, present only while ChatGPT is tracked:
  // none found is Settings' `No Codex home found`, a fault here too.
  codexHomes?: readonly string[] | null;
  now: number;
}

export interface ConnectionRow {
  key: "stream" | "claude" | "chatgpt" | "hub" | "engine" | "watcher";
  name: string;
  detail: string;
  tone: DotVariant;
  // The row's detail explains a fault the user can fix in Settings.
  fix?: "accounts";
}

export interface StatusHead {
  tone: DotVariant;
  // The words beside the navigation.
  text: string;
  // The good state pulses, as the Live dot did.
  pulse: boolean;
}

const RANK: Record<DotVariant, number> = { bad: 3, warn: 2, soft: 1, good: 0 };

const STREAM: Record<ConnectionState, { tone: DotVariant; detail: string }> = {
  connected: { tone: "good", detail: "streaming" },
  reconnecting: { tone: "warn", detail: "reconnecting to the engine" },
  disconnected: { tone: "bad", detail: "offline" },
};

// One row per connection, then the engine's two "numbers may be behind"
// lines. Claude's limits always have a row, "not connected" with no key: the
// panel is opened on purpose, so it says what is missing where the foot kept
// quiet. The Hub has one only while the sidecar has a Hub relationship.
export function connectionRows(input: ConnectionsInput): ConnectionRow[] {
  const stale = isStale(input.connectionState);
  const rows: ConnectionRow[] = [
    { key: "stream", name: "This machine", ...STREAM[input.connectionState] },
  ];

  const usage = usageFootLine(input.usageConnection, input.usageLastReadAt, input.now, stale);
  if (usage.kind === "hidden") {
    rows.push({ key: "claude", name: "Claude limits", detail: "not connected", tone: "soft" });
  } else if (usage.kind === "expired") {
    rows.push({
      key: "claude",
      name: "Claude limits",
      detail: "session expired, reconnect in Settings",
      tone: usage.variant,
      fix: "accounts",
    });
  } else if (stale) {
    rows.push({
      key: "claude",
      name: "Claude limits",
      detail: "state unknown",
      tone: usage.variant,
    });
  } else {
    rows.push({
      key: "claude",
      name: "Claude limits",
      detail: claudeDetail(input.usageConnection, input.usageLastReadAt, input.now),
      tone: usage.variant,
    });
  }

  const chatgpt = chatgptRow(input, stale);
  if (chatgpt !== null) rows.push(chatgpt);

  const hub = hubFootLine(input.hubConnection, input.lastSettledHub, stale);
  if (hub !== null) {
    rows.push({
      key: "hub",
      name: "Hub",
      detail: stale ? "state unknown" : hubDetail(input),
      tone: hub.variant,
    });
  }
  if (saturationFootLine(input.saturated, stale)) {
    rows.push({ key: "engine", name: "Engine", detail: "catching up", tone: "warn" });
  }
  if (watcherFootLine(input.watcherDegraded, stale)) {
    rows.push({
      key: "watcher",
      name: "File watcher",
      detail: "stalled, refresh to catch up",
      tone: "warn",
    });
  }
  return rows;
}

// ChatGPT's row while it is tracked (#801; ADR-0166's forms, ADR-0168 §2's
// words): its worst fault, which the bar names too and Settings mends, else
// signed in through Codex with its newest reading's age, else known from
// Codex's logs alone. With no Codex home found there may be no Membership to
// show, so that fault comes first (ADR-0168 §2).
function chatgptRow(input: ConnectionsInput, stale: boolean): ConnectionRow | null {
  const memberships = input.chatgpt ?? [];
  const noHome = noCodexHome(input);
  // A home waiting on Codex (#893) may stand for no Membership yet.
  const waiting = (input.codexKeychain?.waiting.length ?? 0) > 0;
  if (memberships.length === 0 && !noHome && !waiting) return null;
  const name = "ChatGPT limits";
  if (stale) return { key: "chatgpt", name, detail: "state unknown", tone: "soft" };
  if (noHome) {
    return {
      key: "chatgpt",
      name,
      detail: lowerFirst(NO_CODEX_HOME.title),
      tone: "warn",
      fix: "accounts",
    };
  }
  const binary = input.codexBinary ?? undefined;
  const keychain = input.codexKeychain ?? undefined;
  const fault = chatgptStatusFault(memberships, binary, keychain);
  if (fault !== null) {
    return { key: "chatgpt", name, detail: lowerFirst(fault), tone: "warn", fix: "accounts" };
  }
  const states = memberships.map((m) =>
    chatgptAccountState(m.accountUuid, memberships, binary, keychain),
  );
  if (!states.includes("signed-in")) {
    return {
      key: "chatgpt",
      name,
      detail: lowerFirst(CHATGPT_ACCOUNT_WORDS["logs-only"]),
      tone: "soft",
    };
  }
  const read = newestRead(memberships);
  const signedIn = lowerFirst(CHATGPT_ACCOUNT_WORDS["signed-in"]);
  return {
    key: "chatgpt",
    name,
    detail: read === null ? signedIn : `${signedIn}, read ${formatRelativeTime(read, input.now)}`,
    tone: "good",
  };
}

// ChatGPT tracked (the status lists its homes) with none found.
const noCodexHome = (input: ConnectionsInput): boolean => input.codexHomes?.length === 0;

// Lowercased where a row's detail starts, but never Codex's name.
const lowerFirst = (text: string): string =>
  text.startsWith("Codex") ? text : text.charAt(0).toLowerCase() + text.slice(1);

// The newest read time of any shown item of any Membership's reading: the
// sidecar's status carries no hidden item (ADR-0173 §4).
function newestRead(memberships: readonly ChatgptMembershipStatus[]): string | null {
  let newest: string | null = null;
  for (const m of memberships) {
    const r = m.reading;
    if (r === null) continue;
    for (const at of [...r.windows.map((w) => w.readAt), r.credits?.readAt]) {
      if (at !== undefined && (newest === null || Date.parse(at) > Date.parse(newest))) newest = at;
    }
  }
  return newest;
}

function claudeDetail(connection: UsageConnection, lastReadAt: string | null, now: number): string {
  if (connection === "error") return "connection error";
  if (lastReadAt !== null) return `read ${formatRelativeTime(lastReadAt, now)}`;
  return "connected";
}

// The Hub state the row presents: the sticky rule's (`stickyHubConnection`),
// so a retry's passing `connecting` neither strobes the dot nor changes the
// words, and the row's tone, its detail and the bar's words all name one state.
function presentedHub(input: ConnectionsInput): HubConnection {
  return stickyHubConnection(input.hubConnection, input.lastSettledHub);
}

// The Hub's own words, less the "Hub" they mostly start with, since the row
// is already named Hub; mid-seed, the seed's progress.
function hubDetail(input: ConnectionsInput): string {
  const hub = presentedHub(input);
  if (input.hubSeed !== null && hub === "connected") {
    return `syncing fleet history, ${seedPercent(input.hubSeed) ?? 0}%`;
  }
  if (hub === "connected") {
    return input.machineCount >= 2 ? `${input.machineCount} machines` : "connected";
  }
  return hubConnectionLabel(hub).replace(/^Hub /, "").replace(/ — /g, ", ");
}

// The bar's words for a Hub fault, by the presented state.
const HUB_FAULT: Partial<Record<HubConnection, string>> = {
  mismatch: "Hub version mismatch",
  unauthorized: "Hub password rejected",
  keyless: "Hub has no Claude key",
};

// Whether Connections holds the Engine's `catching up` row, whatever fault
// heads the status's words: the status button's `data-engine-busy`, which
// the guide screenshots wait out (scripts/guide-screenshots/engine-calm.ts).
export function engineBusy(rows: readonly ConnectionRow[]): boolean {
  return rows.some((row) => row.key === "engine");
}

// The words in the bar: the worst row's fault, else what is live. A tie goes
// to the earlier row, so the stream outranks the limits, Claude's ChatGPT's,
// and the limits the Hub. ChatGPT's fault reads as Settings words it
// (`Codex signed out`, ADR-0168 §2).
export function statusHead(input: ConnectionsInput, rows = connectionRows(input)): StatusHead {
  const worst = rows.reduce<ConnectionRow | null>(
    (w, r) =>
      r.tone !== "good" && r.tone !== "soft" && (w === null || RANK[r.tone] > RANK[w.tone]) ? r : w,
    null,
  );
  if (worst !== null) return { tone: worst.tone, text: faultWords(worst, input), pulse: false };
  if (input.hubSeed !== null && input.hubConnection === "connected") {
    return {
      tone: "good",
      text: `Syncing fleet history, ${seedPercent(input.hubSeed) ?? 0}%`,
      pulse: true,
    };
  }
  return {
    tone: "good",
    text:
      input.machineCount >= 2 ? `Live from ${input.machineCount} machines` : "Live on this machine",
    pulse: true,
  };
}

function faultWords(row: ConnectionRow, input: ConnectionsInput): string {
  switch (row.key) {
    case "stream":
      return input.connectionState === "disconnected" ? "Offline" : "Reconnecting";
    case "claude":
      return input.usageConnection === "expired"
        ? "Claude session expired"
        : "Claude limits unreadable";
    case "chatgpt":
      if (noCodexHome(input)) return NO_CODEX_HOME.title;
      return (
        chatgptStatusFault(
          input.chatgpt,
          input.codexBinary ?? undefined,
          input.codexKeychain ?? undefined,
        ) ?? "ChatGPT limits"
      );
    case "hub":
      return HUB_FAULT[presentedHub(input)] ?? "Hub offline";
    case "engine":
      return "Catching up";
    case "watcher":
      return "Watcher stalled";
  }
}

// "Updated 12 s ago" under the rows: when the last usage event landed.
export function updatedLine(lastEventAt: number | null, now: number): string {
  if (lastEventAt === null) return "No new usage yet";
  const s = Math.max(0, Math.floor((now - lastEventAt) / 1000));
  if (s < 3) return "Updated just now";
  if (s < 60) return `Updated ${s} s ago`;
  return `Updated ${formatRelativeTime(new Date(lastEventAt).toISOString(), now)}`;
}
