import {
  CODEX_NOT_ANSWERED,
  codexHomeFact,
  type ChatgptMembershipStatus,
  type CodexBinaryStatus,
  type CodexKeychainStatus,
} from "@maxprice/shared";

// #801 (ADR-0168 §2): a ChatGPT Account's connection as the Desktop client
// words it, from the status's `chatgpt` entries and `codexBinary`. One source
// for Settings' Account rows, Live's opened Limits row, the top bar's status
// and Connections.
//
// The status carries one connection per Account (every Membership of it
// shares its Account's), and folds a binary older than 0.154.0 into
// `no-codex` (`loginAfter`, apps/sidecar/src/chatgpt-limits.ts); the
// binary's own status tells the two apart.
//
// #893 (ADR-0175 §4): this machine's Keychain homes (`codexKeychain`) add a
// state the connection does not carry: a home standing for the Account waits
// on Codex, probably on macOS's keychain prompt, and no other home here reads
// it. A waiting home keeps the login it last read, so a connected Account can
// still be waiting.

export type ChatgptAccountState =
  // Connected: a home signed in to this login reads its limits.
  | "signed-in"
  // Needs signing in: signed out, an expired login or an API-key login,
  // which Codex reports as one state (ADR-0152 §6).
  | "signed-out"
  // A Keychain home standing for it has not answered in 30 seconds (#893).
  | "waiting"
  // No binary reachable to read limits with.
  | "no-codex"
  // The newest binary found is older than 0.154.0.
  | "too-old"
  // Known from Codex's logs alone: no listed home is signed in to it.
  | "logs-only";

// What the Account's row says (ADR-0168 §2's table).
export const CHATGPT_ACCOUNT_WORDS: Readonly<Record<ChatgptAccountState, string>> = {
  "signed-in": "Signed in through Codex",
  "signed-out": "Codex signed out",
  waiting: CODEX_NOT_ANSWERED,
  "no-codex": "No Codex to read limits with",
  "too-old": "Codex is too old to read limits",
  "logs-only": "Known from Codex's logs",
};

// What an Unreadable membership says (ADR-0168 §2, §4).
export const CHATGPT_UNREADABLE_WORDS = "Not readable now";

// The command a signed-out Codex's fix line offers to copy (ADR-0168 §2).
export const CODEX_LOGIN_COMMAND = "codex login";

// What a waiting Account's fix line under it, and Live's opened row, say
// (#893, ADR-0175 §4).
export const CODEX_WAITING_EXPLAINED =
  'Codex has not answered on this machine. It keeps this login in the macOS keychain, so macOS is probably asking whether "codex" may use it. Choose Always Allow on that prompt, or set Codex binary in Data to the codex you signed in with. Limits come from Codex\'s logs until then.';

// A ChatGPT Account's state, or null when the status names none of its
// Memberships (ChatGPT excluded, or the Account unknown to the reader).
// `keychain` is this machine's Keychain homes (#893).
export function chatgptAccountState(
  accountUuid: string,
  chatgpt: readonly ChatgptMembershipStatus[] | undefined,
  codexBinary: CodexBinaryStatus | undefined,
  keychain?: CodexKeychainStatus,
): ChatgptAccountState | null {
  const entry = (chatgpt ?? []).find((m) => m.accountUuid === accountUuid);
  if (entry === undefined) return null;
  if (codexHomeFact(accountUuid, entry.connection, keychain) === "waiting") return "waiting";
  switch (entry.connection) {
    case "connected":
      return "signed-in";
    case "signed-out":
      return "signed-out";
    case "no-codex":
      return codexBinary?.kind === "too-old" ? "too-old" : "no-codex";
    case null:
      return "logs-only";
  }
}

// Whether a signed-out Account's signed-out state may be a Deny on macOS's
// keychain prompt: a Keychain home that answered signed out stands for it
// (#893, ADR-0175 §4).
export function chatgptKeychainSignedOut(
  accountUuid: string,
  chatgpt: readonly ChatgptMembershipStatus[] | undefined,
  keychain: CodexKeychainStatus | undefined,
): boolean {
  const entry = (chatgpt ?? []).find((m) => m.accountUuid === accountUuid);
  return (
    entry !== undefined && codexHomeFact(accountUuid, entry.connection, keychain) === "keychain"
  );
}

// Whether a state is a fault the index's Accounts dot and the top bar's
// status name (ADR-0168 §2): every state but signed in and known from logs.
export function isChatgptFault(state: ChatgptAccountState | null): boolean {
  return (
    state === "signed-out" || state === "waiting" || state === "no-codex" || state === "too-old"
  );
}

// The top bar's status words for ChatGPT's worst fault on this machine, or
// null with none: a home waiting on Codex (#893) outranks a signed-out Codex,
// which outranks a missing or old binary, which every Account then shares. A
// waiting home whose Account no Membership names, or none is known for,
// still counts; one whose Account another home here reads is not a fault.
export function chatgptStatusFault(
  chatgpt: readonly ChatgptMembershipStatus[] | undefined,
  codexBinary: CodexBinaryStatus | undefined,
  keychain?: CodexKeychainStatus,
): string | null {
  const state = (account: string) => chatgptAccountState(account, chatgpt, codexBinary, keychain);
  const states = new Set((chatgpt ?? []).map((m) => state(m.accountUuid)));
  const waiting = (keychain?.waiting ?? []).some((w) => !w.readElsewhere);
  if (waiting) states.add("waiting");
  for (const s of ["waiting", "signed-out", "too-old", "no-codex"] as const) {
    if (states.has(s)) return CHATGPT_ACCOUNT_WORDS[s];
  }
  return null;
}
