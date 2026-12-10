import { type FSWatcher, watch } from "chokidar";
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

export type CodexWatcher = { close: () => Promise<void> };

export type CreateCodexWatcherOptions = {
  homes: readonly string[];
  // One call per settled burst, with every rollout path it touched.
  onPaths: (paths: string[]) => void;
  onError?: (error: unknown) => void;
  // Default 500 ms, the Claude watcher's.
  debounceMs?: number;
  readyTimeoutMs?: number;
  watchFactory?: (homes: string[], ignored: (path: string) => boolean) => FSWatcher;
};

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

  return {
    close: async () => {
      closed = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending.clear();
      await fsWatcher.close();
    },
  };
}
