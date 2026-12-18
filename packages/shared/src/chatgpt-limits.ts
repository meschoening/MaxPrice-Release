import { z } from "zod";
import {
  membershipReadabilitySchema,
  usageSampleSchema,
  usageWindowSchema,
  type UsageSample,
} from "./usage-limits";

// ChatGPT's limits on the wire and in the Usage history (ADR-0155 §6, §9–§11,
// ADR-0152 §3, §6, ADR-0154). Shapes only: Map 10's later slices produce them
// (the Logged readings and the app-server read, then the Hub's side), and
// Map 11 (#801, ADR-0168) shows them in the Desktop client, the hub tray app
// and the Hub page. Claude's shapes (`usage-limits.ts`) are unchanged beside
// them.

// A ChatGPT Account's id as the fleet's shapes name it: the login's
// `chatgpt_user_id` (`creator_user_id` in a rollout, ADR-0137 §7), which is not
// a uuid, so `accountUuidSchema` cannot name it. Bounded at 64 like the uuids,
// and of letters, digits, `-` and `_` alone, so no email address and no
// Pending key can pass where it is the schema.
export const chatgptUserIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

// A ChatGPT workspace's id where a client reports it to its Hub (#831): its
// `chatgpt_account_id`, bounded at 64 like the uuids.
export const chatgptWorkspaceIdSchema = z.string().min(1).max(64);

// A window's length, as Codex labels it within ±5% (ADR-0152 §3): never
// `primary` or `secondary`, and none is assumed.
export const CHATGPT_WINDOW_LENGTHS = [
  "five-hour",
  "daily",
  "weekly",
  "thirty-day",
  "yearly",
] as const;
export const chatgptWindowLengthSchema = z.enum(CHATGPT_WINDOW_LENGTHS);
export type ChatgptWindowLength = z.infer<typeof chatgptWindowLengthSchema>;

// One window of a ChatGPT reading: keyed by its length, or by the extra bucket
// it belongs to (another `limit_id`, per model or per metered feature),
// labelled from the name ChatGPT gives it, or by both, with its Utilization
// and Reset. The Credit limit is not one of these: it has a field of its own
// (ADR-0154 §3).
const chatgptWindowFields = usageWindowSchema.extend({
  length: chatgptWindowLengthSchema.optional(),
  bucket: z.string().min(1).optional(),
});
const namesWindow = (w: { length?: unknown; bucket?: unknown }): boolean =>
  w.length !== undefined || w.bucket !== undefined;
const WINDOW_NAMED = { message: "a ChatGPT window is named by its length or its bucket" };
export const chatgptWindowSchema = chatgptWindowFields.refine(namesWindow, WINDOW_NAMED);
export type ChatgptWindow = z.infer<typeof chatgptWindowSchema>;

// A shown credit balance (ADR-0154 §1): carried only when `hasCredits` or
// `unlimited` is true, `balance` the decimal string as ChatGPT sent it, null
// when it sent none, as it does beside unlimited credits.
export const chatgptCreditsSchema = z.object({
  balance: z.string().min(1).nullable(),
  unlimited: z.boolean(),
});
export type ChatgptCredits = z.infer<typeof chatgptCreditsSchema>;

// A ChatGPT Usage sample (ADR-0155 §6, ADR-0154 §6): one reading kept as a
// line of the Usage history beside Claude's lines, whose shape is unchanged.
// It is valid with at least one window, the Credit limit or a shown balance.
// Its identity is (Provider, Account, Organization, `capturedAt`): a ChatGPT
// reading always knows its Membership (a thread's creator ids, or the
// app-server's account read), so both stamps are required and no line is ever
// stamped later. Key order is the line's byte order on disk.
export const chatgptUsageSampleSchema = z
  .object({
    provider: z.literal("openai"),
    capturedAt: z.string(),
    windows: z.array(chatgptWindowSchema),
    creditLimit: usageWindowSchema.optional(),
    credits: chatgptCreditsSchema.optional(),
    organizationUuid: z.string().min(1),
    accountUuid: z.string().min(1),
  })
  .refine((s) => s.windows.length > 0 || s.creditLimit !== undefined || s.credits !== undefined, {
    message: "a ChatGPT Usage sample holds a window, a Credit limit or a balance",
  });
export type ChatgptUsageSample = z.infer<typeof chatgptUsageSampleSchema>;

// One line of the Usage history, of either Provider: a Claude line carries no
// `provider` (and its schema refuses one), a ChatGPT line `provider: "openai"`.
// What the history file, the Hub's sample endpoints and the sample exchange
// keep and carry (ADR-0155 §6, §8).
export const historySampleSchema = z.union([chatgptUsageSampleSchema, usageSampleSchema]);
export type HistorySample = UsageSample | ChatgptUsageSample;

export function isChatgptSample(sample: HistorySample): sample is ChatgptUsageSample {
  return sample.provider === "openai";
}

// Each item of a live ChatGPT reading carries its own read time (ADR-0155
// §11): the newest reading wins per item (ADR-0154 §5), so one Membership's
// reading may join items read minutes apart.
const readAt = { readAt: z.string() };
export const chatgptLiveReadingSchema = z.object({
  windows: z.array(chatgptWindowFields.extend(readAt).refine(namesWindow, WINDOW_NAMED)),
  creditLimit: usageWindowSchema.extend(readAt).optional(),
  credits: chatgptCreditsSchema.extend(readAt).optional(),
});
export type ChatgptLiveReading = z.infer<typeof chatgptLiveReadingSchema>;

// When the newest reading that took each removable item away was read
// (ADR-0154 §5, #831): an app-server read reporting no Credit limit, or a
// balance that shows nothing. An item read before it stays away wherever
// readings are joined, a Hub's join of several machines' included.
export const chatgptClearedSchema = z.object({
  creditLimit: z.string().optional(),
  credits: z.string().optional(),
});
export type ChatgptCleared = z.infer<typeof chatgptClearedSchema>;

// A ChatGPT Membership's Limits answer (ADR-0155 §10, ADR-0154 §2):
// `windows`, `credits-only` (a reading with no window but credits), `none`
// (no supported limit) or `error`. Unselected is never stored: it is derived
// from the Account's connection and the homes' selected workspaces.
export const chatgptLimitsAnswerSchema = z.enum(["windows", "credits-only", "none", "error"]);
export type ChatgptLimitsAnswer = z.infer<typeof chatgptLimitsAnswerSchema>;

// A ChatGPT Account's connection (ADR-0152 §6, ADR-0155 §9): its `CODEX_HOME`
// login as the app-server reports it. `connected` (signed in with ChatGPT),
// `signed-out` (signed out, expired with no refresh, or an API-key login) or
// `no-codex` (no binary reachable). An Account no home reports, known only
// from logs, has no connection: null.
export const chatgptConnectionSchema = z.enum(["connected", "signed-out", "no-codex"]);
export type ChatgptConnection = z.infer<typeof chatgptConnectionSchema>;

// One Tracked ChatGPT Membership's limits as this machine holds them (#829,
// ADR-0152 §4, §6, ADR-0154): the status snapshot's `chatgpt` entries, which
// `maxprice live` and `maxprice status` print and carry under `--json`.
// Loopback only, never on the Hub wire. `reading` joins the newest of each
// item from either reader (`mergeChatgptReading`), null before any; `limits`
// is its Limits answer (`chatgptLimitsAnswerOf`); `connection` its Account's
// connection, null for an Account known only from Logged readings, whose
// Memberships are then neither Readable nor Unreadable (`readability` null).
export const chatgptMembershipStatusSchema = z.object({
  accountUuid: chatgptUserIdSchema,
  organizationUuid: z.string().min(1),
  home: z.boolean(),
  limits: chatgptLimitsAnswerSchema.nullable(),
  connection: chatgptConnectionSchema.nullable(),
  readability: membershipReadabilitySchema.nullable(),
  reading: chatgptLiveReadingSchema.nullable(),
});
export type ChatgptMembershipStatus = z.infer<typeof chatgptMembershipStatusSchema>;

// The oldest Codex whose `account/rateLimits/read` names its workspace and
// takes `excludeResetCreditDetails` (#818's version table): an older one
// gives no app-server read (ADR-0152 §5).
export const CODEX_APP_SERVER_FLOOR = "0.154.0";

// The `codex` binary a machine's app-server read starts (ADR-0152 §5, #830),
// as the status carries it: `found` (Codex 0.154.0 or later), `too-old` (the
// newest found is older, so no app-server read runs) or `none`.
export const codexBinaryStatusSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("found"), path: z.string(), version: z.string() }),
  z.object({ kind: z.literal("too-old"), path: z.string(), version: z.string() }),
  z.object({ kind: z.literal("none") }),
]);
export type CodexBinaryStatus = z.infer<typeof codexBinaryStatusSchema>;

// This machine's Keychain homes as its status says them (#893, ADR-0175 §3,
// §4): a fact of this machine, as the binary found is, never a login state,
// so no connection, no report to a Hub and no hub protocol moves with it.
// `waiting` holds each Keychain home whose read has not answered in 30
// seconds, with the Account it stands for, null when none is known;
// `signedOut` the Accounts a Keychain home that answered signed out stands
// for, which may have been a Deny on macOS's prompt. A waiting home's
// `readElsewhere` says another listed home on this machine, not waiting, is
// signed in to its Account and reads its limits, so nothing is wrong with
// them. Present only while one of them holds anything, and ChatGPT is tracked.
export const codexKeychainStatusSchema = z.object({
  waiting: z.array(
    z.object({
      home: z.string(),
      accountUuid: chatgptUserIdSchema.nullable(),
      readElsewhere: z.boolean(),
    }),
  ),
  signedOut: z.array(chatgptUserIdSchema),
});
export type CodexKeychainStatus = z.infer<typeof codexKeychainStatusSchema>;

// What a ChatGPT Account's surfaces add to its connection from this
// machine's Keychain homes (ADR-0175 §4): `waiting` while a home standing for
// it waits on Codex and no other home here reads it (the waiting home keeps
// the login it last read, so the connection alone cannot say), and `keychain`
// while it is signed out and a Keychain home signed out stands for it.
export type CodexHomeFact = "waiting" | "keychain";

export function codexHomeFact(
  accountUuid: string,
  connection: ChatgptConnection | null,
  keychain: CodexKeychainStatus | undefined,
): CodexHomeFact | null {
  if (keychain === undefined) return null;
  if (keychain.waiting.some((w) => w.accountUuid === accountUuid && !w.readElsewhere)) {
    return "waiting";
  }
  if (connection === "signed-out" && keychain.signedOut.includes(accountUuid)) return "keychain";
  return null;
}
