import { z } from "zod";
import { CODEX_SERVICE_TIERS, type CodexServiceTier } from "@maxprice/shared";

// Map 10 (#825) — one Codex rollout file, read.
//
// A rollout is one JSON record per line, `{timestamp, ordinal?, type,
// payload}` (`openai/codex` `history/src/lib.rs`, pinned at `rust-v0.172.0`
// by `docs/research/map10-codex-logs/` on `research/map10-codex-logs`). This
// module turns one file's text into what the engine needs of it, and is pure:
// no filesystem, no store, no clock.
//
//   - The THREAD: the file's first `session_meta`, whose creator ids, model
//     provider and working directory attribute its lines (ADR-0137 §7,
//     ADR-0150 §5), and whose parent names its Session (ADR-0158). Every other
//     `session_meta` a file holds is a copy of an ancestor's, kept as that
//     thread's evidence.
//   - The RESPONSES: one per `token_usage_record`, its `usage` and nothing
//     else (#805). Never `turn_token_usage` or `thread_token_usage` (running
//     sums), a `token_count` snapshot, or `compacted.latest_token_usage_record`
//     (a copy of a record already written). An incomplete response that
//     reported usage writes a record too (Codex 0.163.0+), and counts.
//   - The LOGGED READINGS (ADR-0152 §2): each `token_count.rate_limits`, filed
//     by the file's own thread, except in an ancestor's copied prefix.
//
// The requested model and Service tier are carried forward in file order onto
// each response: the model from the latest `turn_context` or
// `thread_settings_applied`, the tier from the latest `thread_settings_applied`
// alone (ADR-0151 §4). A copied fork's prefix ends with the child's own
// settings, so a copied record is priced at the settings it was written under.

// ---------------------------------------------------------------------------
// Line schemas: open, so fields Codex adds between versions pass through.
// ---------------------------------------------------------------------------

const count = z.number().finite().nonnegative();

// `TokenUsage` (`protocol/src/protocol.rs`). `cache_write_input_tokens` is
// `#[serde(default)]`, so an older record omits it; `reasoning_output_tokens`
// is read leniently the same way.
const tokenUsageSchema = z
  .object({
    input_tokens: count,
    cached_input_tokens: count.default(0),
    cache_write_input_tokens: count.default(0),
    output_tokens: count,
    reasoning_output_tokens: count.default(0),
    total_tokens: count,
  })
  .passthrough();

const tokenUsageRecordSchema = z
  .object({
    thread_id: z.string().min(1),
    response_id: z.string().min(1),
    usage: tokenUsageSchema,
    // Codex's own running total, read only by the census, never counted, so a
    // malformed one never costs the response.
    thread_token_usage: z.unknown().optional(),
  })
  .passthrough();

const optionalString = z.string().min(1).nullish();

const sessionMetaSchema = z
  .object({
    id: z.string().min(1),
    // "session_id is equal to the root thread's ID": a subagent names its
    // root here. Legacy subagent rollouts wrote their own id instead.
    session_id: optionalString,
    timestamp: z.string().optional(),
    cwd: z.string().optional(),
    forked_from_id: optionalString,
    parent_thread_id: optionalString,
    history_base: z
      .object({
        // A rollout id, despite its name: a reverted thread's second rollout
        // has its own.
        thread_id: z.string().min(1),
        end_ordinal_exclusive: z.number().int().nonnegative(),
      })
      .passthrough()
      .nullish(),
    subagent_history_start_ordinal: z.number().int().nonnegative().nullish(),
    creator_user_id: optionalString,
    creator_account_id: optionalString,
    model_provider: z.string().nullish(),
    source: z.unknown().optional(),
  })
  .passthrough();

const turnContextSchema = z.object({ model: z.string() }).passthrough();

const threadSettingsAppliedSchema = z
  .object({
    type: z.literal("thread_settings_applied"),
    // "copied snapshots retain their original owner's ID"; absent in older
    // histories.
    thread_id: optionalString,
    thread_settings: z
      .object({
        model: z.string(),
        service_tier: z.string().nullish(),
      })
      .passthrough(),
  })
  .passthrough();

const rateLimitWindowSchema = z
  .object({
    used_percent: z.number().finite(),
    window_minutes: z.number().finite().nullish(),
    resets_at: z.number().finite().nullish(),
  })
  .passthrough();

// `RateLimitSnapshot`. `individual_limit` and `spend_control_reached` are
// never set in a log, and a reached flag is not carried (ADR-0154 §4).
const rateLimitSnapshotSchema = z
  .object({
    limit_id: z.string().nullish(),
    limit_name: z.string().nullish(),
    normal_model_slug: z.string().nullish(),
    primary: rateLimitWindowSchema.nullish(),
    secondary: rateLimitWindowSchema.nullish(),
    credits: z
      .object({
        has_credits: z.boolean(),
        unlimited: z.boolean(),
        balance: z.string().nullish(),
      })
      .passthrough()
      .nullish(),
    plan_type: z.string().nullish(),
  })
  .passthrough();

const tokenCountSchema = z
  .object({
    type: z.literal("token_count"),
    rate_limits: rateLimitSnapshotSchema.nullish(),
  })
  .passthrough();

const lineSchema = z
  .object({
    timestamp: z.string(),
    ordinal: z.number().int().nonnegative().optional(),
    type: z.string(),
    payload: z.unknown(),
  })
  .passthrough();

// ---------------------------------------------------------------------------
// What a file yields
// ---------------------------------------------------------------------------

// A thread's first `session_meta`, as read.
export type CodexThreadMeta = {
  threadId: string;
  // The root the meta names (`session_id`), when it names one other than
  // itself. Read only when the thread's parent's log is gone (ADR-0158).
  namedRootId: string | undefined;
  parentThreadId: string | undefined;
  forkedFromId: string | undefined;
  // When the thread was created, as the meta says: orders two copies of one
  // thread's meta, the earliest being its first.
  createdAt: string | undefined;
  cwd: string | undefined;
  creatorUserId: string | undefined;
  creatorAccountId: string | undefined;
  modelProvider: string | undefined;
};

// One `token_usage_record`, as read. `inputTokens` is the response's whole
// input, cached and cache-write tokens included: its input size, which
// decides the long-context rates (ADR-0151 §5).
export type CodexResponse = {
  responseId: string;
  // The record's own thread: an ancestor's for a copied record.
  threadId: string;
  // The thread of the file the record was read from.
  fileThreadId: string | undefined;
  timestamp: string;
  // The requested model, `""` when no line before the record named one.
  model: string;
  // The requested Service tier; `null` when the thread recorded none.
  serviceTier: CodexServiceTier | null;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  outputTokens: number;
  reasoningOutputTokens: number;
  totalTokens: number;
  // Codex's running total for the thread after this response, census only.
  threadTotalTokens: number | undefined;
  // Set when the record's own rollout continues another's prefix and named,
  // before the record, no tier (no settings line) or no model: Codex writes
  // settings on resuming only when they differ from the prefix's, so a
  // revert's rollout can hold none, and the ledger takes each from the
  // prefix at its boundary.
  inherits: { from: HistoryBase; model: boolean; serviceTier: boolean } | undefined;
};

// Where a rollout's `history_base` ends: a position in another rollout.
export type HistoryBase = { rolloutId: string; endOrdinalExclusive: number };

// A line that set the requested model or tier, and its position: a
// `thread_settings_applied` sets both, a `turn_context` the model alone.
export type SettingsPoint = {
  ordinal: number;
  model?: string;
  serviceTier?: CodexServiceTier | null;
};

export type RateLimitWindow = {
  usedPercent: number;
  windowMinutes: number | null;
  // Unix seconds, as Codex writes it.
  resetsAt: number | null;
};

// One Logged reading (ADR-0152 §2): one `token_count.rate_limits`, filed by
// the thread whose rollout wrote it.
export type LoggedReadingRecord = {
  threadId: string;
  timestamp: string;
  limitId: string | null;
  limitName: string | null;
  normalModelSlug: string | null;
  primary: RateLimitWindow | null;
  secondary: RateLimitWindow | null;
  credits: { hasCredits: boolean; unlimited: boolean; balance: string | null } | null;
  planType: string | null;
};

// Counts only, for the census: never an id, a path or any text of a line.
export type RolloutLineCounts = {
  // Non-blank lines.
  lines: number;
  // Lines by record type, `event_msg` split by its payload's type
  // (`event_msg/token_count`).
  recordTypes: Record<string, number>;
  // Lines that are not JSON, lack the line envelope, or are a record type
  // this reader reads that fails its schema.
  unparsedLines: number;
  // A `thread_settings_applied` tier that is no Service tier Codex requests,
  // read as none recorded.
  unknownServiceTiers: number;
  // Logged readings dropped: in an ancestor's copied prefix, or in a file
  // with no `session_meta` to file them by.
  readingsSkipped: number;
};

export type RolloutRead = {
  // The file's thread: its first `session_meta`, `undefined` when it has none.
  thread: CodexThreadMeta | undefined;
  // The rollout's id (a reverted thread's second rollout has its own), else
  // its thread's, which an ordinary rollout's id is.
  rolloutId: string | undefined;
  // The prefix of another rollout this one continues, from its first meta.
  historyBase: HistoryBase | undefined;
  // Each settings snapshot that carries an ordinal, in file order, for a
  // later rollout continuing this one.
  settingsPoints: SettingsPoint[];
  // Every `session_meta` in the file, the first included, in file order.
  metas: CodexThreadMeta[];
  responses: CodexResponse[];
  readings: LoggedReadingRecord[];
  counts: RolloutLineCounts;
};

const SERVICE_TIERS: ReadonlySet<string> = new Set(CODEX_SERVICE_TIERS);

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

// Read one rollout's text. Total: a line it cannot read is counted and
// skipped, never thrown on. `rolloutId` is the id its file name carries.
export function parseRollout(text: string, rolloutId?: string): RolloutRead {
  const metas: CodexThreadMeta[] = [];
  const settingsPoints: SettingsPoint[] = [];
  let historyBase: HistoryBase | undefined;
  let settingsSeen = false;
  const responses: CodexResponse[] = [];
  const readings: LoggedReadingRecord[] = [];
  const counts: RolloutLineCounts = {
    lines: 0,
    recordTypes: {},
    unparsedLines: 0,
    unknownServiceTiers: 0,
    readingsSkipped: 0,
  };
  let thread: CodexThreadMeta | undefined;
  let model = "";
  let serviceTier: CodexServiceTier | null = null;
  // Whether the line being read is in an ancestor's copied prefix: from a
  // copied fork's or subagent's ancestor line (a `session_meta`, a settings
  // snapshot or a usage record naming another thread) up to the next line
  // naming the file's own thread. A `token_count` names no thread, so only
  // this tells a copied reading, stamped when it was copied, from the
  // file's own.
  let inCopiedPrefix = false;
  let historyStart: number | undefined;
  // A Guardian review's requests go out with no Service tier, whatever its
  // settings say (`core/src/client.rs`, `x-codex-guardian: reviewer`), so its
  // own responses carry none (ADR-0151 §6).
  let guardianReview = false;

  for (const raw of text.split("\n")) {
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
    if (line.trim() === "") continue;
    counts.lines += 1;
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      counts.unparsedLines += 1;
      continue;
    }
    const envelope = lineSchema.safeParse(json);
    if (!envelope.success) {
      counts.unparsedLines += 1;
      continue;
    }
    const { timestamp, ordinal, type, payload } = envelope.data;
    const eventType =
      type === "event_msg" && typeof payload === "object" && payload !== null
        ? (payload as { type?: unknown }).type
        : undefined;
    const typeKey = typeof eventType === "string" ? `event_msg/${eventType}` : type;
    counts.recordTypes[typeKey] = (counts.recordTypes[typeKey] ?? 0) + 1;
    // A subagent's lines before its own history's first ordinal are inherited
    // context (`subagent_history_start_ordinal`).
    const inherited = historyStart !== undefined && ordinal !== undefined && ordinal < historyStart;

    switch (typeKey) {
      case "session_meta": {
        const parsed = sessionMetaSchema.safeParse(payload);
        if (!parsed.success) {
          counts.unparsedLines += 1;
          break;
        }
        const meta = toThreadMeta(parsed.data);
        metas.push(meta);
        if (thread === undefined) {
          thread = meta;
          historyStart = parsed.data.subagent_history_start_ordinal ?? undefined;
          guardianReview = isGuardianReview(parsed.data.source);
          const base = parsed.data.history_base ?? undefined;
          historyBase =
            base === undefined
              ? undefined
              : { rolloutId: base.thread_id, endOrdinalExclusive: base.end_ordinal_exclusive };
        } else if (meta.threadId !== thread.threadId) {
          inCopiedPrefix = true;
        }
        break;
      }
      case "turn_context": {
        const parsed = turnContextSchema.safeParse(payload);
        if (!parsed.success) {
          counts.unparsedLines += 1;
          break;
        }
        model = parsed.data.model;
        if (ordinal !== undefined) settingsPoints.push({ ordinal, model });
        break;
      }
      case "event_msg/thread_settings_applied": {
        const parsed = threadSettingsAppliedSchema.safeParse(payload);
        if (!parsed.success) {
          counts.unparsedLines += 1;
          break;
        }
        const settings = parsed.data.thread_settings;
        model = settings.model;
        const tier = settings.service_tier ?? null;
        const known = tier !== null && SERVICE_TIERS.has(tier);
        if (tier !== null && !known) counts.unknownServiceTiers += 1;
        serviceTier = known ? (tier as CodexServiceTier) : null;
        settingsSeen = true;
        if (ordinal !== undefined) settingsPoints.push({ ordinal, model, serviceTier });
        const owner = parsed.data.thread_id ?? undefined;
        if (owner !== undefined && thread !== undefined) {
          inCopiedPrefix = owner !== thread.threadId;
        }
        break;
      }
      case "token_usage_record": {
        const parsed = tokenUsageRecordSchema.safeParse(payload);
        if (!parsed.success) {
          counts.unparsedLines += 1;
          break;
        }
        const record = parsed.data;
        const usage = record.usage;
        const own = record.thread_id === thread?.threadId;
        const runningTotal = (record.thread_token_usage as { total_tokens?: unknown } | undefined)
          ?.total_tokens;
        responses.push({
          responseId: record.response_id,
          threadId: record.thread_id,
          fileThreadId: thread?.threadId,
          timestamp,
          model,
          serviceTier: guardianReview && own ? null : serviceTier,
          inputTokens: usage.input_tokens,
          cachedInputTokens: usage.cached_input_tokens,
          cacheWriteInputTokens: usage.cache_write_input_tokens,
          outputTokens: usage.output_tokens,
          reasoningOutputTokens: usage.reasoning_output_tokens,
          totalTokens: usage.total_tokens,
          threadTotalTokens: typeof runningTotal === "number" ? runningTotal : undefined,
          inherits:
            own && historyBase !== undefined && (model === "" || (!settingsSeen && !guardianReview))
              ? {
                  from: historyBase,
                  model: model === "",
                  serviceTier: !settingsSeen && !guardianReview,
                }
              : undefined,
        });
        if (thread !== undefined) inCopiedPrefix = record.thread_id !== thread.threadId;
        break;
      }
      case "event_msg/token_count": {
        const parsed = tokenCountSchema.safeParse(payload);
        if (!parsed.success) {
          counts.unparsedLines += 1;
          break;
        }
        const limits = parsed.data.rate_limits;
        if (limits === null || limits === undefined) break;
        if (thread === undefined || inCopiedPrefix || inherited) {
          counts.readingsSkipped += 1;
          break;
        }
        readings.push({
          threadId: thread.threadId,
          timestamp,
          limitId: limits.limit_id ?? null,
          limitName: limits.limit_name ?? null,
          normalModelSlug: limits.normal_model_slug ?? null,
          primary: toWindow(limits.primary),
          secondary: toWindow(limits.secondary),
          credits:
            limits.credits === null || limits.credits === undefined
              ? null
              : {
                  hasCredits: limits.credits.has_credits,
                  unlimited: limits.credits.unlimited,
                  balance: limits.credits.balance ?? null,
                },
          planType: limits.plan_type ?? null,
        });
        break;
      }
      default:
        // Every other record type carries no usage (`response_item`,
        // `compacted`, `event_msg/*`, …): counted, never read.
        break;
    }
  }
  return {
    thread,
    rolloutId: rolloutId ?? thread?.threadId,
    historyBase,
    settingsPoints,
    metas,
    responses,
    readings,
    counts,
  };
}

type SessionMetaPayload = z.infer<typeof sessionMetaSchema>;

function toThreadMeta(meta: SessionMetaPayload): CodexThreadMeta {
  const named = meta.session_id ?? undefined;
  return {
    threadId: meta.id,
    namedRootId: named !== undefined && named !== meta.id ? named : undefined,
    parentThreadId: meta.parent_thread_id ?? spawnParent(meta.source),
    forkedFromId: meta.forked_from_id ?? undefined,
    createdAt: meta.timestamp,
    cwd: meta.cwd,
    creatorUserId: meta.creator_user_id ?? undefined,
    creatorAccountId: meta.creator_account_id ?? undefined,
    modelProvider: meta.model_provider ?? undefined,
  };
}

// A Guardian review's thread: `source: {subagent: {other: "guardian"}}`.
function isGuardianReview(source: unknown): boolean {
  if (typeof source !== "object" || source === null) return false;
  const subagent = (source as { subagent?: unknown }).subagent;
  return (
    typeof subagent === "object" &&
    subagent !== null &&
    (subagent as { other?: unknown }).other === "guardian"
  );
}

// Older Codex named a spawned subagent's parent only inside its source,
// `{subagent: {thread_spawn: {parent_thread_id}}}`.
function spawnParent(source: unknown): string | undefined {
  if (typeof source !== "object" || source === null) return undefined;
  const subagent = (source as { subagent?: unknown }).subagent;
  if (typeof subagent !== "object" || subagent === null) return undefined;
  const spawn = (subagent as { thread_spawn?: unknown }).thread_spawn;
  if (typeof spawn !== "object" || spawn === null) return undefined;
  const parent = (spawn as { parent_thread_id?: unknown }).parent_thread_id;
  return typeof parent === "string" && parent.length > 0 ? parent : undefined;
}

function toWindow(
  window: z.infer<typeof rateLimitWindowSchema> | null | undefined,
): RateLimitWindow | null {
  if (window === null || window === undefined) return null;
  return {
    usedPercent: window.used_percent,
    windowMinutes: window.window_minutes ?? null,
    resetsAt: window.resets_at ?? null,
  };
}
