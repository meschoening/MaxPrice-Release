import { type FSWatcher, watch } from "chokidar";
import { lstat, readdir } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { CODEX_ROLLOUT_ROOTS, isRolloutFileName } from "./engine/codex/home";
import { WATCHER_READY_TIMEOUT_MS } from "./watcher";

// Map 10 (#826) — the Codex homes' watcher.
//
// One chokidar watcher over every listed home, confined to the two roots a
// home keeps its rollouts in (`sessions/`, `archived_sessions/`): every other
// entry of the home, `auth.json` above all (ADR-0152 §1), is ignored before
// chokidar descends into it. A burst of writes is one debounced batch of the
// rollout paths it touched; the Codex feed re-reads each whole
// (`CodexFeed.refresh`), so an append, a rewrite, a compression and an archive
// move (an `add` at the new path) are all one path to read, and the ledger
// keeps each response once. An `unlink` is nothing to read. bootSidecar()
// starts it only while OpenAI is a Tracked provider (ADR-0153 §1) and
// replaces it on every `codexPaths` edit.
//
// chokidar can lose the one event that names a new directory (#914): a directory
// made just as its parent's watch is set up (in the moments after `ready`,
// or after a new day's directory is seen) is never reported, and nothing
// under it is watched until its parent changes again. Codex makes
// `sessions/YYYY/MM/DD` and writes the day's first rollout into it at once,
// so the thread, and every append to it, would go unread. A reconcile walks
// the two rollout roots a moment after `ready` and at an interval after it:
// a directory chokidar is not watching is added to it, and a rollout chokidar
// never reported, there or in a watched directory, goes out like any other
// path. A reconcile adds its directories with chokidar's internal flag, so
// chokidar reports what its own read of them finds, however long that read
// takes, despite `ignoreInitial`: a rollout written between the walk and that
// read would otherwise be listed as watched and never go out. A path chokidar did report and a reconcile sends again costs a re-read the
// ledger takes once. A miss after the first reconcile waits for the next, up
// to 60 s.
//
// macOS raises no event for an append to a file its writer holds open, only
// one once it closes, and Codex holds a loaded thread's rollout open, for hours
// in the ChatGPT desktop app (#937). So a reconcile also compares each rollout's
// size and modified time with what the last one saw, and sends on each that
// moved: such a thread's usage is up to 60 s behind. What the first reconcile
// compares with is taken before the watcher is handed over, and so before the
// caller's catch-up read: a write after that read is one the reconcile sees.

export type CodexWatcher = { close: () => Promise<void> };

export type CreateCodexWatcherOptions = {
  homes: readonly string[];
  // One call per settled burst, with every rollout path it touched.
  onPaths: (paths: string[]) => void;
  onError?: (error: unknown) => void;
  // Default 500 ms, the Claude watcher's.
  debounceMs?: number;
  readyTimeoutMs?: number;
  // The first reconcile, after `ready` (default 1 s), and the interval
  // between the later ones (default 60 s).
  reconcileAfterMs?: number;
  reconcileEveryMs?: number;
  watchFactory?: (homes: string[], ignored: (path: string) => boolean) => FSWatcher;
};

const RECONCILE_AFTER_MS = 1_000;
const RECONCILE_EVERY_MS = 60_000;

// The directories and rollouts under `starts` that `known` (directory ->
// the names chokidar holds in it) does not account for: `dirs` the outermost
// directories it lacks, `files` every rollout in those and below, and every
// rollout a known directory does not list; and `rollouts` every rollout there
// is, accounted for or not. A start that is missing, not a directory or a
// symlink is skipped, and no symlink below one is followed, as chokidar with
// `followSymlinks: false` does neither.
async function unaccounted(
  starts: readonly string[],
  known: ReadonlyMap<string, readonly string[]>,
): Promise<{ dirs: string[]; files: string[]; rollouts: string[] }> {
  const dirs: string[] = [];
  const files: string[] = [];
  const rollouts: string[] = [];
  async function walk(dir: string, insideMissing: boolean): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      // Gone since it was listed: nothing to watch there.
      return;
    }
    const names = known.get(resolve(dir));
    const missing = insideMissing || names === undefined;
    if (missing && !insideMissing) dirs.push(dir);
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path, missing);
      else if (entry.isFile() && isRolloutFileName(entry.name)) {
        rollouts.push(path);
        if (missing || !names?.includes(entry.name)) files.push(path);
      }
    }
  }
  for (const start of starts) {
    try {
      if (!(await lstat(start)).isDirectory()) continue;
    } catch {
      continue;
    }
    await walk(start, false);
  }
  return { dirs, files, rollouts };
}

// What chokidar missed under the homes' rollout roots, given what it watches
// (`getWatched()`: each watched directory and the names it holds), and every
// rollout under them. Only the two roots are listed, so nothing else in a home
// is looked at (ADR-0152 §1).
export async function missedByWatcher(
  homes: readonly string[],
  watched: Readonly<Record<string, readonly string[]>>,
): Promise<{ dirs: string[]; files: string[]; rollouts: string[] }> {
  const known = new Map(Object.entries(watched).map(([dir, names]) => [resolve(dir), names]));
  return unaccounted(
    homes.flatMap((home) => CODEX_ROLLOUT_ROOTS.map((root) => join(home, root))),
    known,
  );
}

// Each rollout's size and modified time; one gone since it was listed has none.
async function stampsOf(rollouts: readonly string[]): Promise<Map<string, string>> {
  const stamps = new Map<string, string>();
  for (const path of rollouts) {
    try {
      const s = await lstat(path);
      if (s.isFile()) stamps.set(path, `${s.size}:${s.mtimeMs}`);
    } catch {
      // Archived, compressed or deleted: its new path, if any, is listed next.
    }
  }
  return stamps;
}

// Whether chokidar should leave `path` alone: anything but a home itself and
// what lies under its two rollout roots.
export function codexWatchIgnored(homes: readonly string[]): (path: string) => boolean {
  const resolved = homes.map((home) => resolve(home));
  const roots = resolved.flatMap((home) => CODEX_ROLLOUT_ROOTS.map((root) => join(home, root)));
  return (path) => {
    const full = resolve(path);
    if (resolved.includes(full)) return false;
    return !roots.some((root) => full === root || full.startsWith(root + sep));
  };
}

export async function createCodexWatcher(opts: CreateCodexWatcherOptions): Promise<CodexWatcher> {
  const debounceMs = opts.debounceMs ?? 500;
  const ignored = codexWatchIgnored(opts.homes);
  const watchFactory =
    opts.watchFactory ??
    ((homes: string[], ignore: (path: string) => boolean): FSWatcher =>
      watch(homes, { ignoreInitial: true, followSymlinks: false, ignored: ignore }));
  const fsWatcher = watchFactory([...opts.homes], ignored);
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const schedule = (path: string): void => {
    if (closed || ignored(path)) return;
    const name = path.slice(path.lastIndexOf(sep) + 1);
    if (!isRolloutFileName(name)) return;
    pending.add(path);
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const paths = [...pending];
      pending.clear();
      try {
        opts.onPaths(paths);
      } catch (err) {
        opts.onError?.(err);
      }
    }, debounceMs);
  };
  fsWatcher.on("add", schedule);
  fsWatcher.on("change", schedule);
  fsWatcher.on("error", (err) => opts.onError?.(err));

  await new Promise<void>((done) => {
    const fallback = setTimeout(done, opts.readyTimeoutMs ?? WATCHER_READY_TIMEOUT_MS);
    fsWatcher.once("ready", () => {
      clearTimeout(fallback);
      done();
    });
  });

  let stamps = await stampsOf((await missedByWatcher(opts.homes, {})).rollouts);

  // One reconcile at a time; one still walking when the next is due is left
  // to finish.
  let reconciling = false;
  let first = true;
  const reconcile = async (): Promise<void> => {
    if (closed || reconciling) return;
    reconciling = true;
    try {
      const missed = await missedByWatcher(opts.homes, fsWatcher.getWatched());
      const now = await stampsOf(missed.rollouts);
      if (closed) return;
      // chokidar's internal flag: report every path its read of these finds,
      // which `ignoreInitial` would otherwise keep quiet.
      if (missed.dirs.length > 0) fsWatcher.add(missed.dirs, undefined, true);
      // What chokidar does not know by name goes out once: from then on, as
      // any other rollout, when it is new or moved.
      const unreported = new Set(first ? missed.files : []);
      for (const [path, stamp] of now) {
        if (stamps.get(path) !== stamp || unreported.has(path)) schedule(path);
      }
      stamps = now;
      first = false;
    } catch (err) {
      opts.onError?.(err);
    } finally {
      reconciling = false;
    }
  };
  let everyTimer: ReturnType<typeof setInterval> | null = null;
  const firstTimer = setTimeout(() => {
    everyTimer = setInterval(() => void reconcile(), opts.reconcileEveryMs ?? RECONCILE_EVERY_MS);
    void reconcile();
  }, opts.reconcileAfterMs ?? RECONCILE_AFTER_MS);

  return {
    close: async () => {
      closed = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      clearTimeout(firstTimer);
      if (everyTimer !== null) clearInterval(everyTimer);
      everyTimer = null;
      pending.clear();
      await fsWatcher.close();
    },
  };
}
