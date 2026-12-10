import type { ChatgptMembershipStatus, CodexBinaryStatus } from "@maxprice/shared";

// #801 (ADR-0168 §2): a ChatGPT Account's connection as the Desktop client
// words it, from the status's `chatgpt` entries and `codexBinary`. One source
// for Settings' Account rows, Live's opened Limits row, the top bar's status
// and Connections.
//
// The status carries one connection per Account (every Membership of it
// shares its Account's), and folds a binary older than 0.154.0 into
// `no-codex` (`loginAfter`, apps/sidecar/src/chatgpt-limits.ts); the
// binary's own status tells the two apart.

export type ChatgptAccountState =
  // Connected: a home signed in to this login reads its limits.
  | "signed-in"
  // Needs signing in: signed out, an expired login or an API-key login,
  // which Codex reports as one state (ADR-0152 §6).
  | "signed-out"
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
  "no-codex": "No Codex to read limits with",
  "too-old": "Codex is too old to read limits",
  "logs-only": "Known from Codex's logs",
};

// What an Unreadable membership says (ADR-0168 §2, §4).
export const CHATGPT_UNREADABLE_WORDS = "Not readable now";

// The command a signed-out Codex's fix line offers to copy (ADR-0168 §2).
export const CODEX_LOGIN_COMMAND = "codex login";

// A ChatGPT Account's state, or null when the status names none of its
// Memberships (ChatGPT excluded, or the Account unknown to the reader).
export function chatgptAccountState(
  accountUuid: string,
  chatgpt: readonly ChatgptMembershipStatus[] | undefined,
  codexBinary: CodexBinaryStatus | undefined,
): ChatgptAccountState | null {
  const entry = (chatgpt ?? []).find((m) => m.accountUuid === accountUuid);
  if (entry === undefined) return null;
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

// Whether a state is a fault the index's Accounts dot and the top bar's
// status name (ADR-0168 §2): every state but signed in and known from logs.
export function isChatgptFault(state: ChatgptAccountState | null): boolean {
  return state === "signed-out" || state === "no-codex" || state === "too-old";
}

// The top bar's status words for ChatGPT's worst fault on this machine, or
// null with none: a signed-out Codex outranks a missing or old binary, which
// every Account then shares.
export function chatgptStatusFault(
  chatgpt: readonly ChatgptMembershipStatus[] | undefined,
  codexBinary: CodexBinaryStatus | undefined,
): string | null {
  const states = new Set(
    (chatgpt ?? []).map((m) => chatgptAccountState(m.accountUuid, chatgpt, codexBinary)),
  );
  for (const state of ["signed-out", "too-old", "no-codex"] as const) {
    if (states.has(state)) return CHATGPT_ACCOUNT_WORDS[state];
  }
  return null;
}
