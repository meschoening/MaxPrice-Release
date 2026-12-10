import { rename, stat, writeFile } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import {
  chatgptUserIdSchema,
  OPENAI_PROVIDER,
  slugFromPath,
  byCodeUnit,
  type ChatgptMembershipRef,
  type ChatgptReadingInput,
  type HomeMembership,
} from "@maxprice/shared";
import type { CodexRecord, CodexSource } from "../store";
import {
  CODEX_ROLLOUT_ROOTS,
  createCodexLedger,
  isRolloutFileName,
  listRolloutFiles,
  readRolloutFile,
  type CodexLedger,
  type CodexUsageRow,
} from "./home";
import { loggedReadingInput, readingMembership } from "./readings";
import type { CodexThreadMeta, RolloutRead } from "./rollout";

// Map 10 (#826) — the Codex homes, fed into the store.
//
// The reader (`./home`, #825) turns one home's rollouts into usage rows; this
// module is what reads every listed home, keeps what it read, and hands the
// store its rows with their evidence and project. It holds:
//
//   - one LEDGER per home, kept for the process, so a response once read is
//     never forgotten (a rewrite, a compression or an archive move adds
//     nothing and loses nothing) and the watcher's flush re-reads only the
//     files that changed;
//   - the Codex SCAN CACHE (`codex-scan-cache.json`), each rollout's read by
//     its (size, mtime), so a second boot parses no rollout again. Claude's
//     `scan-cache.json` and its `SCAN_CACHE_VERSION` are untouched.
//
// Nothing here opens a home while OpenAI is excluded: the store calls `read`
// only while it tracks OpenAI (`EventStore.scan`), and bootSidecar() starts
// the watcher only then (ADR-0153 §1). Only `sessions/` and
// `archived_sessions/` are listed (`listRolloutFiles`), so `auth.json` is
// never opened (ADR-0152 §1).

// ---------------------------------------------------------------------------
// Homes
// ---------------------------------------------------------------------------

// A machine's Codex homes, in order (ADR-0153 §7): `codexPaths` when settings
// names it, else `$CODEX_HOME` (one path, never a list), else `~/.codex`
// (`%USERPROFILE%\.codex` on Windows, which is `homedir()` there). A `~/`
// prefix is the user's home. Paths that do not exist are dropped, and so is a
// repeat; nothing scans for lookalike directories.
export async function resolveCodexHomes(params: {
  codexPaths: readonly string[] | undefined;
  codexHomeEnv: string | undefined;
  homedir: string;
  dirExists: (path: string) => Promise<boolean>;
}): Promise<string[]> {
  const { codexPaths, codexHomeEnv, homedir, dirExists } = params;
  const candidates =
    codexPaths !== undefined
      ? codexPaths
      : codexHomeEnv !== undefined && codexHomeEnv.trim() !== ""
        ? [codexHomeEnv.trim()]
        : [join(homedir, ".codex")];
  const seen = new Set<string>();
  const homes: string[] = [];
  for (const raw of candidates) {
    if (raw.trim() === "") continue;
    const path = resolve(expandTilde(raw.trim(), homedir));
    if (seen.has(path)) continue;
    seen.add(path);
    if (await dirExists(path)) homes.push(path);
  }
  return homes;
}

// `$CODEX_HOME` when `codexPaths` is set and leaves it out, and it is a
// directory (ADR-0153 §7, as #679 flags an unlisted `CLAUDE_CONFIG_DIR`): a
// listed `codexPaths` wins over the variable, so a home a shell names is read
// only once it is listed. null with no list, no variable, or a variable that
// names no directory or a listed one.
export async function unlistedCodexHome(params: {
  codexPaths: readonly string[] | undefined;
  codexHomeEnv: string | undefined;
  homedir: string;
  dirExists: (path: string) => Promise<boolean>;
}): Promise<string | null> {
  const { codexPaths, codexHomeEnv, homedir, dirExists } = params;
  if (codexPaths === undefined || codexHomeEnv === undefined) return null;
  if (codexHomeEnv.trim() === "") return null;
  const path = resolve(expandTilde(codexHomeEnv.trim(), homedir));
  const listed = codexPaths
    .filter((raw) => raw.trim() !== "")
    .map((raw) => resolve(expandTilde(raw.trim(), homedir)));
  if (listed.includes(path)) return null;
  return (await dirExists(path)) ? path : null;
}

function expandTilde(path: string, homedir: string): string {
  if (path === "~") return homedir;
  if (path.startsWith("~/") || path.startsWith("~\\")) return join(homedir, path.slice(2));
  return path;
}

// ---------------------------------------------------------------------------
// Attribution and project
// ---------------------------------------------------------------------------

// Whether a thread's creator ids are Attribution evidence (ADR-0150 §5): on a
// thread served by ChatGPT, `"openai"`, they name its Membership for the whole
// thread (ADR-0137 §7); on a custom-provider thread they name only the local
// login, so its lines are owner-less. A thread whose `session_meta` names no
// provider predates the field, when every thread was ChatGPT's.
export function creatorIdsAreEvidence(modelProvider: string | undefined): boolean {
  return modelProvider === undefined || modelProvider === OPENAI_PROVIDER;
}

// The project a thread with no working directory counts under: none, as a
// Claude transcript loose under a root has none.
export const CODEX_NO_PROJECT_SLUG = "";

// One reader row as the store takes it: its thread's evidence or none, and
// its project from the thread's working directory, slugged as Claude Code
// slugs its projects, so a checkout both Agents worked in is one Project
// (ADR-0156 §7; folding stays by path alone, `project-fold.ts`).
// A creator id names a ChatGPT Account only in the form the settings, the
// wire's Home memberships and the status take (`chatgptUserIdSchema`): one in
// any other form is no Account evidence, so a Home picked from it never
// tracks an Account that a reloaded settings.json would forget.
function chatgptAccountOf(creatorUserId: string | undefined): string | undefined {
  return creatorUserId !== undefined && chatgptUserIdSchema.safeParse(creatorUserId).success
    ? creatorUserId
    : undefined;
}

export function codexRecordOf(row: CodexUsageRow): CodexRecord {
  const evidence = creatorIdsAreEvidence(row.modelProvider);
  return {
    provider: OPENAI_PROVIDER,
    timestamp: row.timestamp,
    messageId: row.messageId,
    requestId: undefined,
    model: row.model,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    cacheCreationTokens: row.cacheCreationTokens,
    cacheReadTokens: row.cacheReadTokens,
    cacheCreation: undefined,
    costUSD: undefined,
    cwd: row.cwd,
    organizationUuid: evidence ? row.creatorAccountId : undefined,
    accountUuid: evidence ? chatgptAccountOf(row.creatorUserId) : undefined,
    accountEmailHash: undefined,
    projectSlug:
      row.cwd === undefined || row.cwd === "" ? CODEX_NO_PROJECT_SLUG : slugFromPath(row.cwd),
    sessionId: row.sessionId,
    threadId: row.threadId,
    ...(row.serviceTier !== undefined ? { serviceTier: row.serviceTier } : {}),
    reasoningTokens: row.reasoningTokens,
  };
}

// ---------------------------------------------------------------------------
// ChatGPT's Home membership
// ---------------------------------------------------------------------------

// The Membership tracking ChatGPT starts from (ADR-0153 §5, ADR-0136 §8's rule
// over the Codex homes): the Account owning the most threads, in the
// workspace where it owns the most; with a tie, or no thread naming an
// Account, the Membership of the newest thread in the first listed home that
// has one, which stands in for the login Claude's seed reads (MaxPrice never
// opens `auth.json`, ADR-0152 §1). Only a thread whose creator ids are
// evidence counts. `null` when no thread names a workspace. `homes` is each
// listed home's threads, in order.
export function chooseCodexHome(
  homes: ReadonlyArray<readonly CodexThreadMeta[]>,
): HomeMembership | null {
  const evidenced = homes.map((threads) =>
    threads.filter(
      (t): t is CodexThreadMeta & { creatorAccountId: string } =>
        t.creatorAccountId !== undefined && creatorIdsAreEvidence(t.modelProvider),
    ),
  );
  const all = evidenced.flat();
  const login = newestThread(evidenced.find((threads) => threads.length > 0) ?? []);
  if (login === undefined) return null;
  const loginHome = {
    organizationUuid: login.creatorAccountId,
    accountUuid: chatgptAccountOf(login.creatorUserId) ?? null,
  };
  const accountCounts = new Map<string, number>();
  for (const t of all) {
    const user = chatgptAccountOf(t.creatorUserId);
    if (user !== undefined) accountCounts.set(user, (accountCounts.get(user) ?? 0) + 1);
  }
  const account = soleMost(accountCounts);
  if (account === null) return loginHome;
  const organizationCounts = new Map<string, number>();
  for (const t of all) {
    if (chatgptAccountOf(t.creatorUserId) !== account) continue;
    organizationCounts.set(
      t.creatorAccountId,
      (organizationCounts.get(t.creatorAccountId) ?? 0) + 1,
    );
  }
  // A tie among the Account's most-used workspaces goes to the newest
  // thread's, when it is one of them, else to the smallest id.
  const most = Math.max(...organizationCounts.values());
  const tied = [...organizationCounts.keys()].filter((k) => organizationCounts.get(k) === most);
  const organizationUuid =
    loginHome.accountUuid === account && tied.includes(login.creatorAccountId)
      ? login.creatorAccountId
      : tied.sort()[0]!;
  return { organizationUuid, accountUuid: account };
}

// What the Codex homes' threads say of ChatGPT's Accounts and workspaces
// (#827): each Account a thread's evidence names, with the workspaces it was
// seen in, and every workspace a thread names, its Account known or not. Every
// thread counts, tracked or excluded, as Claude's roster counts every
// Account its evidence names, so an Excluded account is still listed and can
// be tracked. Only a thread whose creator ids are evidence counts.
export type CodexKnowledge = {
  accounts: ReadonlyMap<string, ReadonlySet<string>>;
  workspaces: ReadonlySet<string>;
};

export function codexKnowledgeOf(homes: ReadonlyArray<readonly CodexThreadMeta[]>): CodexKnowledge {
  const accounts = new Map<string, Set<string>>();
  const workspaces = new Set<string>();
  for (const t of homes.flat()) {
    if (t.creatorAccountId === undefined || !creatorIdsAreEvidence(t.modelProvider)) continue;
    workspaces.add(t.creatorAccountId);
    const user = chatgptAccountOf(t.creatorUserId);
    if (user === undefined) continue;
    let held = accounts.get(user);
    if (held === undefined) {
      held = new Set();
      accounts.set(user, held);
    }
    held.add(t.creatorAccountId);
  }
  return { accounts, workspaces };
}

// The key with the most, or null when none has or two share the most.
function soleMost(counts: ReadonlyMap<string, number>): string | null {
  let best: string | null = null;
  let bestCount = -1;
  let shared = false;
  for (const [key, count] of counts) {
    if (count > bestCount) {
      best = key;
      bestCount = count;
      shared = false;
    } else if (count === bestCount) shared = true;
  }
  return shared ? null : best;
}

function newestThread<T extends CodexThreadMeta>(threads: readonly T[]): T | undefined {
  let newest: T | undefined;
  for (const t of threads) {
    if (
      newest === undefined ||
      (t.createdAt ?? "") > (newest.createdAt ?? "") ||
      ((t.createdAt ?? "") === (newest.createdAt ?? "") && t.threadId > newest.threadId)
    ) {
      newest = t;
    }
  }
  return newest;
}

// ---------------------------------------------------------------------------
// The Codex scan cache
// ---------------------------------------------------------------------------

// Bumped whenever a cached read could differ from what the reader now gives
// for the same bytes: a reader change that moves `RolloutRead`.
export const CODEX_SCAN_CACHE_VERSION = 1;

type CodexCacheEntry = { size: number; mtimeMs: number; read: RolloutRead };

export type CodexScanCache = {
  // A rollout's read: the cached one when its (size, mtime) still match, else
  // a fresh parse, opened only while `mayOpen` (default always) still answers
  // yes once the stat and the cache's load are done; else null.
  read: (
    path: string,
    mayOpen?: () => boolean,
  ) => Promise<{ read: RolloutRead; size: number; mtimeMs: number } | null>;
  // Write the entries this process read, when any changed. Atomic.
  save: () => Promise<void>;
  // How many rollouts this process parsed rather than took from the cache.
  parses: () => number;
};

export function createCodexScanCache(opts: { path: string | null }): CodexScanCache {
  let loaded: Promise<Map<string, CodexCacheEntry>> | null = null;
  const load = (): Promise<Map<string, CodexCacheEntry>> =>
    (loaded ??= opts.path === null ? Promise.resolve(new Map()) : loadCodexCache(opts.path));
  const staged = new Map<string, CodexCacheEntry>();
  let dirty = false;
  let parses = 0;
  return {
    read: async (path, mayOpen) => {
      const s = await stat(path);
      const hit = staged.get(path) ?? (await load()).get(path);
      if (hit !== undefined && hit.size === s.size && hit.mtimeMs === s.mtimeMs) {
        staged.set(path, hit);
        return { read: hit.read, size: s.size, mtimeMs: s.mtimeMs };
      }
      if (mayOpen !== undefined && !mayOpen()) return null;
      const read = await readRolloutFile(path);
      parses += 1;
      dirty = true;
      staged.set(path, { size: s.size, mtimeMs: s.mtimeMs, read });
      return { read, size: s.size, mtimeMs: s.mtimeMs };
    },
    save: async () => {
      // A process that read no rollout (ChatGPT excluded) leaves the file as
      // it is, so tracking ChatGPT again parses nothing again.
      if (opts.path === null || (staged.size === 0 && !dirty)) return;
      const before = await load();
      const changed =
        dirty || staged.size !== before.size || ![...staged.keys()].every((k) => before.has(k));
      if (!changed) return;
      const files: Record<string, CodexCacheEntry> = {};
      for (const [path, entry] of staged) files[path] = entry;
      const tmp = `${opts.path}.tmp`;
      await writeFile(tmp, JSON.stringify({ version: CODEX_SCAN_CACHE_VERSION, files }));
      await rename(tmp, opts.path);
      dirty = false;
    },
    parses: () => parses,
  };
}

async function loadCodexCache(path: string): Promise<Map<string, CodexCacheEntry>> {
  try {
    const parsed = JSON.parse(await Bun.file(path).text()) as {
      version?: unknown;
      files?: unknown;
    };
    if (parsed.version !== CODEX_SCAN_CACHE_VERSION) return new Map();
    if (typeof parsed.files !== "object" || parsed.files === null) return new Map();
    const map = new Map(Object.entries(parsed.files as Record<string, CodexCacheEntry>));
    for (const entry of map.values()) {
      if (
        typeof entry !== "object" ||
        entry === null ||
        typeof entry.size !== "number" ||
        typeof entry.mtimeMs !== "number" ||
        typeof entry.read !== "object" ||
        entry.read === null ||
        !Array.isArray(entry.read.responses) ||
        !Array.isArray(entry.read.metas)
      ) {
        return new Map();
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

// ---------------------------------------------------------------------------
// The feed
// ---------------------------------------------------------------------------

export type CodexFeed = CodexSource & {
  // The homes read, in order. Set by bootSidecar() at boot and on every
  // `codexPaths` edit; a home dropped from the list is no longer read, and
  // what it already gave stays with the store it was given to.
  homes: () => readonly string[];
  setHomes: (homes: readonly string[]) => void;
  // Re-read the rollouts at `paths` (a watcher flush), and return the rows of
  // the responses they hold. A path under no listed home, or not a rollout,
  // is skipped; one that vanished is skipped too, as its new path is read.
  refresh: (paths: readonly string[]) => Promise<CodexRecord[]>;
  // ChatGPT's Home membership as the homes read so far would choose it.
  chooseHome: () => HomeMembership | null;
  // The Accounts and workspaces the homes read so far name (#827).
  knowledge: () => CodexKnowledge;
  // The Account a home's newest thread whose creator ids are evidence names,
  // standing in for that home's login where the app-server cannot name it (a
  // signed-out home, or one with no binary, #830); null with none.
  loginOf: (home: string) => string | null;
  // The Logged readings the homes gave since the last take (#829), each
  // filed under its thread's Membership (`readingMembership`), in timestamp
  // order. A reading no Membership is named for is dropped here.
  takeReadings: () => FiledReading[];
  // The next take gives every reading the homes hold again.
  resetReadings: () => void;
  cache: CodexScanCache;
};

// One Logged reading and the Membership it is filed under, with the plan its
// line names (`plan_type`, #801, ADR-0169 §2), null when it names none: what
// names an unrenamed workspace, never part of the reading itself.
export type FiledReading = {
  membership: ChatgptMembershipRef;
  input: ChatgptReadingInput;
  plan: string | null;
};

// `active` (default always) is asked before every file: once it answers no
// (ChatGPT excluded mid-walk), the walk opens nothing more and answers no rows.
export function createCodexFeed(opts: {
  cache: CodexScanCache;
  active?: () => boolean;
}): CodexFeed {
  const cache = opts.cache;
  const active = opts.active ?? ((): boolean => true);
  let homes: readonly string[] = [];
  // Per home, its ledger and the (size, mtime) each file was last added at,
  // so a file read again unchanged is not merged again.
  const state = new Map<string, { ledger: CodexLedger; added: Map<string, string> }>();
  const stateOf = (home: string) => {
    let s = state.get(home);
    if (s === undefined) {
      s = { ledger: createCodexLedger(), added: new Map() };
      state.set(home, s);
    }
    return s;
  };

  // Read one file into its home's ledger: the response ids it held,
  // "vanished" when it is gone, or "failed" when it cannot be read or decoded,
  // which is logged and skipped, so one bad rollout never hides the rest; it
  // is read again by the next walk or a write to it.
  async function addFile(
    home: string,
    path: string,
  ): Promise<readonly string[] | "vanished" | "failed"> {
    let got;
    try {
      got = await cache.read(path, active);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return "vanished";
      console.warn(`[codex] skipped a rollout it could not read: ${String(err)}`);
      return "failed";
    }
    // The feed went inactive before the file was opened.
    if (got === null) return "failed";
    const s = stateOf(home);
    const stamp = `${got.size}:${got.mtimeMs}`;
    if (s.added.get(path) !== stamp) {
      s.ledger.add(got.read);
      s.added.set(path, stamp);
    }
    return got.read.responses.map((r) => r.responseId);
  }

  async function readHome(home: string): Promise<void> {
    const done = new Set<string>();
    // A file an archive move or a compression takes away between the listing
    // and the read is read at its new path by a second listing (#825).
    for (let pass = 0; pass < 3; pass += 1) {
      let vanished = false;
      for (const path of await listRolloutFiles(home, active)) {
        if (!active()) return;
        if (done.has(path)) continue;
        if ((await addFile(home, path)) === "vanished") {
          vanished = true;
          continue;
        }
        done.add(path);
      }
      if (!vanished) break;
    }
  }

  // Per home, how many of its ledger's readings were taken.
  const taken = new Map<string, number>();

  const homeOf = (path: string): string | undefined => {
    const full = resolve(path);
    return homes.find((home) =>
      CODEX_ROLLOUT_ROOTS.some((root) => full.startsWith(join(home, root) + sep)),
    );
  };

  return {
    read: async () => {
      const out: CodexRecord[] = [];
      for (const home of homes) {
        if (!active()) return [];
        await readHome(home);
        for (const row of stateOf(home).ledger.rows()) out.push(codexRecordOf(row));
      }
      return active() ? out : [];
    },
    homes: () => homes,
    setHomes: (next) => {
      homes = [...next];
    },
    refresh: async (paths) => {
      const touched = new Map<string, Set<string>>();
      for (const path of paths) {
        const home = homeOf(path);
        if (home === undefined) continue;
        if (!isRolloutFileName(basename(path))) continue;
        if (!active()) return [];
        const ids = await addFile(home, resolve(path));
        if (typeof ids === "string") continue;
        let set = touched.get(home);
        if (set === undefined) {
          set = new Set();
          touched.set(home, set);
        }
        for (const id of ids) set.add(id);
      }
      if (!active()) return [];
      const out: CodexRecord[] = [];
      for (const home of homes) {
        const ids = touched.get(home);
        if (ids === undefined || ids.size === 0) continue;
        for (const row of stateOf(home).ledger.rows(ids)) out.push(codexRecordOf(row));
      }
      return out;
    },
    chooseHome: () => chooseCodexHome(homes.map((home) => stateOf(home).ledger.threads())),
    knowledge: () => codexKnowledgeOf(homes.map((home) => stateOf(home).ledger.threads())),
    loginOf: (home) => {
      const evidenced = stateOf(home)
        .ledger.threads()
        .filter((t) => chatgptAccountOf(t.creatorUserId) !== undefined)
        .filter((t) => creatorIdsAreEvidence(t.modelProvider));
      return chatgptAccountOf(newestThread(evidenced)?.creatorUserId) ?? null;
    },
    takeReadings: () => {
      const out: FiledReading[] = [];
      for (const home of homes) {
        const { ledger } = stateOf(home);
        const next = ledger.readingsSince(taken.get(home) ?? 0);
        taken.set(home, next.cursor);
        for (const reading of next.readings) {
          const membership = readingMembership(
            ledger.thread(reading.threadId),
            chatgptAccountOf,
            creatorIdsAreEvidence,
          );
          const input = loggedReadingInput(reading);
          if (membership !== null && input !== null) {
            out.push({ membership, input, plan: reading.planType || null });
          }
        }
      }
      return out.sort((a, b) => byCodeUnit(a.input.readAt, b.input.readAt));
    },
    resetReadings: () => taken.clear(),
    cache,
  };
}
