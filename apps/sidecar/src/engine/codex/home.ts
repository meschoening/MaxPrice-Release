import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  OPENAI_PROVIDER,
  type CodexServiceTier,
  type EventProvider,
  type PricedAs,
} from "@maxprice/shared";
import {
  parseRollout,
  type CodexResponse,
  type CodexThreadMeta,
  type HistoryBase,
  type LoggedReadingRecord,
  type RolloutRead,
  type SettingsPoint,
} from "./rollout";

// Map 10 (#825) — a Codex home's rollouts, read into usage rows.
//
// A `CODEX_HOME` keeps its rollouts under `sessions/YYYY/MM/DD/` and a flat
// `archived_sessions/`, as `.jsonl` or, once compressed, `.jsonl.zst`
// (`docs/research/map10-codex-logs/` §1). One thread's responses can sit in
// several files at once: a revert writes a second rollout for the thread, a
// Copied fork copies its parent's records into its own file, and an archive
// move or a compression leaves a reader that walked mid-change with two
// copies. A migration (`codex migrate-rollouts`) rewrites a file in place and
// drops the records of rolled-back turns.
//
// The ledger is the answer to all of them: every response counts once, by its
// `response_id`, and a response once read is never forgotten, so a shrunk,
// rewritten, moved or compressed file adds nothing and loses nothing. It holds
// no store and no clock; the feeder that puts its rows in the store is
// #826's.

// The two roots of a home's rollouts.
export const CODEX_ROLLOUT_ROOTS = ["sessions", "archived_sessions"] as const;

// Whether a file name is a rollout: `rollout-…-<thread>[_<rollout>].jsonl`,
// or that compressed.
export function isRolloutFileName(name: string): boolean {
  return name.startsWith("rollout-") && (name.endsWith(".jsonl") || name.endsWith(".jsonl.zst"));
}

// One usage row: a response, priced as its thread requested and keyed by its
// Session. The token fields are the engine's (`UsageRecord`'s), mapped as
// ADR-0151 §3 says: input is the input that is neither a cache read nor a
// cache write, and output keeps its reasoning tokens, which `reasoningTokens`
// names a second time and nothing prices twice. Their three input fields sum
// to the response's input size, which `computeCost` reads for the 272K
// long-context threshold (ADR-0151 §5).
//
// `cwd`, the creator ids and `modelProvider` are the first `session_meta` of
// the row's own thread, or, for a copied record whose thread has no log left
// on the machine, of the thread whose file holds the copy. They are carried
// for #826's attribution and Projects, as read: never resolved here.
export type CodexUsageRow = {
  provider: EventProvider;
  timestamp: string;
  messageId: string;
  requestId: undefined;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
  reasoningTokens: number;
  serviceTier: CodexServiceTier | undefined;
  threadId: string;
  sessionId: string;
  cwd: string | undefined;
  creatorUserId: string | undefined;
  creatorAccountId: string | undefined;
  modelProvider: string | undefined;
};

// How `computeCost` prices a row (ADR-0151 §4).
export function codexPricedAs(row: Pick<CodexUsageRow, "serviceTier">): PricedAs {
  return { provider: OPENAI_PROVIDER, serviceTier: row.serviceTier ?? null };
}

export type CodexLedger = {
  // Merge one file's read in. Nothing already read is removed.
  add: (read: RolloutRead) => void;
  // Every response once, in timestamp order, keyed by its Session; with
  // `only`, just the responses it names (#826: a watcher flush's files).
  rows: (only?: ReadonlySet<string>) => CodexUsageRow[];
  // Every Logged reading once, in timestamp order.
  readings: () => LoggedReadingRecord[];
  // The Logged readings first added after the first `cursor` (#829), in the
  // order they were added, and the cursor past them: a reader takes what is
  // new since it last asked, and 0 takes everything again.
  readingsSince: (cursor: number) => { readings: LoggedReadingRecord[]; cursor: number };
  // A thread's first `session_meta`, when any file named it.
  thread: (threadId: string) => CodexThreadMeta | undefined;
  // Every thread a `session_meta` named.
  threads: () => CodexThreadMeta[];
  // The Session a thread's rows belong to (ADR-0158).
  sessionOf: (threadId: string) => string;
};

export function createCodexLedger(): CodexLedger {
  const responses = new Map<string, CodexResponse>();
  const metas = new Map<string, CodexThreadMeta>();
  const readings = new Map<string, LoggedReadingRecord>();
  // The same readings in the order they were first added.
  const readingOrder: LoggedReadingRecord[] = [];
  // Each rollout's prefix and settings points by ordinal. A re-read adds to
  // them and never takes one away, as it never takes a response away: a file
  // shrunk by a rewrite in progress keeps pricing what was read from it.
  const rollouts = new Map<
    string,
    { historyBase: HistoryBase | undefined; points: Map<number, SettingsPoint> }
  >();

  // The requested model or tier in effect just before a rollout's position,
  // each on its own, following each prefix it continues in turn.
  const settingAt = <K extends "model" | "serviceTier">(
    base: HistoryBase,
    key: K,
  ): SettingsPoint[K] => {
    const seen = new Set<string>();
    let at: HistoryBase | undefined = base;
    while (at !== undefined && !seen.has(at.rolloutId)) {
      seen.add(at.rolloutId);
      const rollout = rollouts.get(at.rolloutId);
      if (rollout === undefined) return undefined;
      const end = at.endOrdinalExclusive;
      const point = [...rollout.points.values()].findLast((p) => p.ordinal < end && key in p);
      if (point !== undefined) return point[key];
      at = rollout.historyBase;
    }
    return undefined;
  };

  const sessionOf = (threadId: string): string => {
    const seen = new Set<string>();
    let current = threadId;
    for (;;) {
      const meta = metas.get(current);
      // A root names no parent. A fork names where it came from, never a
      // parent, so it is a root of its own (ADR-0158 §3).
      if (meta?.parentThreadId === undefined || seen.has(current)) return current;
      seen.add(current);
      const parent = meta.parentThreadId;
      if (metas.has(parent)) {
        current = parent;
        continue;
      }
      // The parent's log is gone: the highest ancestor this thread's log still
      // names, its root when its meta names one, else that parent.
      return meta.namedRootId ?? parent;
    }
  };

  return {
    add: (read) => {
      if (read.rolloutId !== undefined) {
        const held = rollouts.get(read.rolloutId);
        const points = new Map(held?.points);
        for (const point of read.settingsPoints) points.set(point.ordinal, point);
        rollouts.set(read.rolloutId, {
          historyBase: read.historyBase ?? held?.historyBase,
          points: new Map([...points].sort(([a], [b]) => a - b)),
        });
      }
      for (const meta of read.metas) {
        const held = metas.get(meta.threadId);
        if (held === undefined || earlier(meta.createdAt, held.createdAt)) {
          metas.set(meta.threadId, meta);
        }
      }
      for (const response of read.responses) {
        const held = responses.get(response.responseId);
        if (held === undefined || preferred(response, held)) {
          responses.set(response.responseId, response);
        }
      }
      for (const reading of read.readings) {
        // A moved or compressed copy repeats a reading exactly; two readings
        // written in one millisecond differ.
        const key = JSON.stringify(reading);
        if (!readings.has(key)) {
          readings.set(key, reading);
          readingOrder.push(reading);
        }
      }
    },
    rows: (only) => {
      const rows: CodexUsageRow[] = [];
      for (const response of responses.values()) {
        if (only !== undefined && !only.has(response.responseId)) continue;
        const meta =
          metas.get(response.threadId) ??
          (response.fileThreadId === undefined ? undefined : metas.get(response.fileThreadId));
        const inherits = response.inherits;
        const settled =
          inherits === undefined
            ? response
            : {
                ...response,
                model: inherits.model
                  ? (settingAt(inherits.from, "model") ?? response.model)
                  : response.model,
                serviceTier: inherits.serviceTier
                  ? (settingAt(inherits.from, "serviceTier") ?? response.serviceTier)
                  : response.serviceTier,
              };
        rows.push(toRow(settled, sessionOf(response.threadId), meta));
      }
      return rows.sort(byTimestampThenId);
    },
    readings: () =>
      [...readings.values()].sort((a, b) =>
        a.timestamp === b.timestamp
          ? compare(a.threadId, b.threadId) || compare(a.limitId ?? "", b.limitId ?? "")
          : compare(a.timestamp, b.timestamp),
      ),
    readingsSince: (cursor) => ({
      readings: readingOrder.slice(cursor),
      cursor: readingOrder.length,
    }),
    thread: (threadId) => metas.get(threadId),
    threads: () => [...metas.values()].sort((a, b) => compare(a.threadId, b.threadId)),
    sessionOf,
  };
}

// Which of two copies of one response a ledger keeps, whatever order it read
// them in. The copy in its own thread's rollout over a copy a fork made, which
// Codex stamps with the time it copied it; then the earlier line.
function preferred(candidate: CodexResponse, held: CodexResponse): boolean {
  const candidateNative = candidate.fileThreadId === candidate.threadId;
  const heldNative = held.fileThreadId === held.threadId;
  if (candidateNative !== heldNative) return candidateNative;
  return candidate.timestamp < held.timestamp;
}

function earlier(a: string | undefined, b: string | undefined): boolean {
  return a !== undefined && (b === undefined || a < b);
}

function toRow(
  response: CodexResponse,
  sessionId: string,
  meta: CodexThreadMeta | undefined,
): CodexUsageRow {
  // The input that is neither a cache read nor a cache write. A record whose
  // cached and written input exceed its input is not one Codex writes; its
  // counts are then capped, read first, so the three still sum to its input
  // size and the long-context threshold reads that size.
  const cacheRead = Math.min(response.cachedInputTokens, response.inputTokens);
  const cacheWrite = Math.min(response.cacheWriteInputTokens, response.inputTokens - cacheRead);
  return {
    provider: OPENAI_PROVIDER,
    timestamp: response.timestamp,
    messageId: response.responseId,
    requestId: undefined,
    model: response.model,
    inputTokens: response.inputTokens - cacheRead - cacheWrite,
    outputTokens: response.outputTokens,
    cacheCreationTokens: cacheWrite,
    cacheReadTokens: cacheRead,
    reasoningTokens: response.reasoningOutputTokens,
    serviceTier: response.serviceTier ?? undefined,
    threadId: response.threadId,
    sessionId,
    cwd: meta?.cwd,
    creatorUserId: meta?.creatorUserId,
    creatorAccountId: meta?.creatorAccountId,
    modelProvider: meta?.modelProvider,
  };
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function byTimestampThenId(a: CodexUsageRow, b: CodexUsageRow): number {
  return compare(a.timestamp, b.timestamp) || compare(a.messageId, b.messageId);
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

// Every rollout under a home's two roots, sorted. A root that does not exist
// is no rollouts. Only those two directories are listed: nothing else in the
// home, its `auth.json` above all (ADR-0152 §1), is ever opened.
// `active` (#826, default always) is asked before every directory is listed:
// once it answers no, the walk lists nothing more.
export async function listRolloutFiles(
  home: string,
  active: () => boolean = () => true,
): Promise<string[]> {
  const files: string[] = [];
  for (const root of CODEX_ROLLOUT_ROOTS) await walk(join(home, root), files, active);
  return files.sort();
}

async function walk(dir: string, into: string[], active: () => boolean): Promise<void> {
  if (!active()) return;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    // A symlinked directory is not followed, so no link can loop the walk.
    if (entry.isDirectory()) await walk(path, into, active);
    else if (entry.isFile() && isRolloutFileName(entry.name)) into.push(path);
  }
}

// A rollout's text: a `.jsonl.zst` decompressed, a `.jsonl` as it is.
export function decodeRollout(path: string, bytes: Uint8Array): string {
  const plain = path.endsWith(".zst") ? Bun.zstdDecompressSync(bytes) : bytes;
  return new TextDecoder().decode(plain);
}

// `rollout-<time>-<thread>[_<rollout>].jsonl[.zst]`: the rollout's own id is
// the suffix a revert adds, else the thread's.
const ROLLOUT_UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const ROLLOUT_NAME = new RegExp(`(${ROLLOUT_UUID})(?:_(${ROLLOUT_UUID}))?\\.jsonl(?:\\.zst)?$`);

export function rolloutIdOf(path: string): string | undefined {
  const match = ROLLOUT_NAME.exec(basename(path));
  return match === null ? undefined : (match[2] ?? match[1]);
}

export async function readRolloutFile(path: string): Promise<RolloutRead> {
  return parseRollout(decodeRollout(path, await Bun.file(path).bytes()), rolloutIdOf(path));
}

// One file a home read held: its path and what it yielded, which the census
// counts.
export type HomeFileRead = { path: string; read: RolloutRead };

// Read every rollout of a home into a ledger, a fresh one unless given.
export async function readCodexHome(
  home: string,
  ledger: CodexLedger = createCodexLedger(),
): Promise<{ ledger: CodexLedger; files: HomeFileRead[] }> {
  const files: HomeFileRead[] = [];
  const done = new Set<string>();
  // A file an archive move or a compression takes away between the listing
  // and the read is read at its new path by a second listing, at most two.
  for (let pass = 0; pass < 3; pass += 1) {
    let vanished = false;
    for (const path of await listRolloutFiles(home)) {
      if (done.has(path)) continue;
      let read: RolloutRead;
      try {
        read = await readRolloutFile(path);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
        vanished = true;
        continue;
      }
      done.add(path);
      ledger.add(read);
      files.push({ path, read });
    }
    if (!vanished) break;
  }
  return { ledger, files };
}
