// The prober that turns this machine's own project directories into
// Identity-directory rows (ADR-0062 §2).
//
// It reads the store's `directories()`, which holds EXACT captures alone: a cwd
// that re-encodes to the slug is provably the directory the slug names; a
// wandering session's fallback cwd is not, and probing it would attribute the
// WRONG repo. Foreign machines' directories never qualify — their paths don't
// exist on this filesystem, and rows of machine M are authored only by M.
import { worktreeSlugPrefix, type ProjectIdentityRow } from "@maxprice/shared";
import type { EventStore } from "./engine/store";
import { probeRepoId, type ProbeResult } from "./repo-probe";

// A local probe is a stat plus a kilobyte-scale config read: ~5 ms each, ~75 ms
// cold for 15 projects. Five seconds is three orders of magnitude past that, so
// crossing it means something is wrong rather than slow — and the thing it is
// built to catch ran for nearly ten minutes.
export const SLOW_PROBE_WARN_MS = 5_000;

// The other half: a probe that never answers must not strand the round behind
// it. Option A moved the read off the event loop, so a wedged `open(2)` costs
// one Bun pool thread instead of the whole sidecar — but probes are
// SEQUENTIAL, so without a deadline one stuck path still holds up every
// project after it, for as long as the wait lasts (observed: 9m51s).
//
// 30s is far past any plausible healthy probe — ~5 ms each, ~75 ms cold for a
// whole 15-project round, and the watchdog above has already said something at
// 5 s — and far short of what was actually observed. Erring EARLY is cheap by
// construction: ADR-0062 §2 makes an `unreachable` result never overwrite a
// persisted row, so a deadline that fires on a merely-slow probe costs one
// skipped re-stamp and nothing else.
export const PROBE_DEADLINE_MS = 30_000;

export type IdentityProber = {
  // Probe every locally-resolvable project. The boot + manual-rescan trigger.
  //
  // Its cost is bounded by local project count: the store maintains which
  // directory each slug names, and a probe is a stat plus a small config read,
  // ~75 ms cold / ~3 ms warm for 15 projects on Windows. Since issue #183 a
  // probe is ASYNCHRONOUS, so those reads occupy a thread from Bun's pool rather
  // than the one event loop. That is not a speed change; it is the difference
  // between a wedged `open(2)` costing one probe and costing the entire sidecar
  // for as long as it lasts.
  //
  // Probes stay SEQUENTIAL. One path at a time bounds the pool cost to a
  // single thread, and keeps the one-record-call-per-probe-event rule below
  // trivially true. Sequential is
  // also why each probe carries a DEADLINE (`PROBE_DEADLINE_MS`): without one,
  // a single wedged path would hold up every project queued behind it.
  runAll: () => Promise<void>;
  // Slugs a feeder just landed rows for, from Claude's logs or Codex's
  // (ADR-0178). Each probes the first time its directory is known and is a no-op
  // from then on, reachable or not. One whose rows named no directory yet, a
  // transcript's first write among them, stays open, at the cost of a walk over
  // this machine's directories and never over the store.
  noticeSlugs: (slugs: Iterable<string>) => Promise<void>;
  noticeSlug: (slug: string) => Promise<void>;
  // A walk that lands rows in the live store outside any feeder's batch. The
  // round is pending from before its first row is visible, and probes what it
  // brought once it ends.
  probeAfter: (walk: () => Promise<void>) => Promise<void>;
};

export function createIdentityProber(deps: {
  getStore: () => EventStore;
  machineId: string;
  // fleet.recordProbes — persists + emits identity:changed + (share-gated)
  // pushes. Called with the probed rows of ONE probe event, never per row.
  record: (rows: ProjectIdentityRow[]) => void;
  // Synchronous transitions around whole rounds (probes + record).
  // Overlapping boot/rescan/new-slug rounds keep pending until all settle.
  onPendingChange?: (pending: boolean) => void;
  probe?: (path: string) => Promise<ProbeResult>; // seam; default probeRepoId
  nowIso?: () => string; // seam; default () => new Date().toISOString()
  // Slow-probe watchdog seams (issue #183).
  warn?: (line: string) => void;
  monoImpl?: () => number;
  slowProbeMs?: number;
  probeDeadlineMs?: number;
  setTimeoutImpl?: (cb: () => void, ms: number) => unknown;
  clearTimeoutImpl?: (handle: unknown) => void;
}): IdentityProber {
  const probe = deps.probe ?? probeRepoId;
  // `toISOString` is UTC at millisecond precision — the merge everywhere
  // compares probedAt LEXICOGRAPHICALLY, so a second-precision or
  // offset-bearing spelling would sort backwards.
  const nowIso = deps.nowIso ?? ((): string => new Date().toISOString());
  const warn = deps.warn ?? ((line: string) => console.warn(line));
  const mono = deps.monoImpl ?? ((): number => performance.now());
  const slowProbeMs = deps.slowProbeMs ?? SLOW_PROBE_WARN_MS;
  const probeDeadlineMs = deps.probeDeadlineMs ?? PROBE_DEADLINE_MS;
  const setTimeoutImpl =
    deps.setTimeoutImpl ?? ((cb: () => void, ms: number): unknown => setTimeout(cb, ms));
  const clearTimeoutImpl =
    deps.clearTimeoutImpl ??
    ((handle: unknown): void => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const seen = new Set<string>();
  // Paths whose probe blew the deadline and has STILL not returned. Skipped
  // while they sit here — see `abandon`.
  const abandoned = new Set<string>();
  let pending = 0;

  async function trackRound(work: () => Promise<void>): Promise<void> {
    if (pending++ === 0) deps.onPendingChange?.(true);
    try {
      await work();
    } finally {
      if (--pending === 0) deps.onPendingChange?.(false);
    }
  }

  // Names the path a probe is stuck on (issue #183, the half that async alone
  // cannot supply). `lsof` cannot answer this — a blocking `open(2)` has no
  // file descriptor yet — and the wedged process could not log it either,
  // because the loop that would write the line was the thing that stopped.
  // Now the loop survives the wait, so it can say which file it is waiting on
  // while it is still waiting. Silent on a healthy probe.
  async function timedProbe(path: string): Promise<ProbeResult> {
    const startedAt = mono();
    let warned = false;
    const timer = setTimeoutImpl(() => {
      warned = true;
      warn(`[identity-probe] still reading git metadata under ${path} after ${slowProbeMs}ms`);
    }, slowProbeMs);
    try {
      return await probe(path);
    } finally {
      clearTimeoutImpl(timer);
      // Only after a warning — the pair is what makes the episode bounded in
      // the log, and an unwarned probe has nothing worth saying.
      if (warned) {
        warn(`[identity-probe] finished ${path} after ${Math.round(mono() - startedAt)}ms`);
      }
    }
  }

  // Walk away from a probe that blew the deadline — and keep walking away from
  // that path until the read it is waiting on returns.
  //
  // The skip is not tidiness. The abandoned read still holds a Bun pool thread
  // (the OS does not cancel an `open` in progress), so re-probing the same
  // wedged path on every rescan would leak one thread per gesture until the
  // pool is gone — issue #183's own failure mode, one indirection out. One
  // stuck path costs one thread, whatever the user does.
  //
  // If it ever DOES return, the path is healthy again: the skip lifts, and a
  // definite answer is recorded then rather than discarded, because the round
  // that would re-probe it may never come — `runAll` fires at boot and on the
  // manual rescan, and a slug is noticed once per process.
  function abandon(slug: string, path: string, pending: Promise<ProbeResult>): void {
    abandoned.add(path);
    warn(
      `[identity-probe] giving up on ${path} after ${probeDeadlineMs}ms ` +
        `— its identity row stays as it was`,
    );
    void pending
      .then((late) => {
        abandoned.delete(path);
        if (late.kind !== "probed") return; // unreachable never overwrites
        // Its own probe EVENT, hence its own record call: the round it
        // belonged to finished long ago.
        deps.record([
          {
            machineId: deps.machineId,
            projectSlug: slug,
            path,
            repoId: late.repoId,
            probedAt: nowIso(),
          },
        ]);
      })
      // Nothing above may reject unattended. This continuation outlives the
      // round, so there is no caller left to guard it, and an unhandled
      // rejection exits a sidecar the Rust shell never respawns. Covers both a
      // rejecting probe and a throwing `record`; in either case the path did
      // return, so the skip lifts.
      .catch((err: unknown) => {
        abandoned.delete(path);
        warn(`[identity-probe] the abandoned probe of ${path} failed: ${String(err)}`);
      });
  }

  async function probeWithDeadline(slug: string, path: string): Promise<ProbeResult> {
    // Raced OUTSIDE `timedProbe`, deliberately: that leaves its `finally`
    // intact, so whenever the abandoned read finally lands, the closing
    // "finished ... after Nms" line still reaches the log. An opening line
    // with no closing one reads as "still stuck" forever.
    const pending = timedProbe(path);
    let timer: unknown;
    const deadline = new Promise<"deadline">((resolve) => {
      timer = setTimeoutImpl(() => resolve("deadline"), probeDeadlineMs);
    });
    let outcome: ProbeResult | "deadline";
    try {
      outcome = await Promise.race([pending, deadline]);
    } finally {
      clearTimeoutImpl(timer);
    }
    if (outcome !== "deadline") return outcome;
    abandon(slug, path, pending);
    return { kind: "unreachable" };
  }

  // This machine's directories, by slug.
  function ownPaths(): Map<string, string> {
    const out = new Map<string, string>();
    for (const d of deps.getStore().directories())
      if (d.machineId === deps.machineId) out.set(d.projectSlug, d.path);
    return out;
  }

  async function probePaths(paths: ReadonlyMap<string, string>): Promise<void> {
    // Seen from the start of the round, so a flush that lands while a long one
    // is under way does not probe its later paths a second time.
    for (const slug of paths.keys()) seen.add(slug);
    const rows: ProjectIdentityRow[] = [];
    for (const [slug, path] of paths) {
      // Still wedged from an earlier round. `abandon` announced it once; a
      // line per skipped round would only bury it.
      if (abandoned.has(path)) continue;
      const r = await probeWithDeadline(slug, path);
      if (r.kind !== "probed") continue; // unreachable never overwrites (ADR-0062 §2)
      // Stamped on EVERY successful probe, unchanged result included: that
      // re-stamp is what makes the directory's newest-probedAt merge treat each
      // probe event as news, so fleet.recordProbes emits + re-offers the row.
      rows.push({
        machineId: deps.machineId,
        projectSlug: slug,
        path,
        repoId: r.repoId,
        probedAt: nowIso(),
      });
    }
    // One record call per probe EVENT — an all-unreachable sweep records
    // nothing at all rather than an empty change.
    if (rows.length > 0) deps.record(rows);
  }

  async function noticeSlugs(slugs: Iterable<string>): Promise<void> {
    const open = [...new Set(slugs)].filter((slug) => !seen.has(slug));
    if (open.length === 0) return;
    // The slug's own `.claude/worktrees` too: each is its own directory with
    // its own row, and may have landed before anything noticed it.
    const prefixes = open.map(worktreeSlugPrefix);
    const named = new Set(open);
    const paths = new Map<string, string>();
    for (const [slug, path] of ownPaths())
      if (!seen.has(slug) && (named.has(slug) || prefixes.some((p) => slug.startsWith(p))))
        paths.set(slug, path);
    if (paths.size === 0) return;
    await trackRound(() => probePaths(paths));
  }

  return {
    // `async` inside the round so a failure to read the store arrives as a
    // rejection like a probe's. Both call sites guard a promise; a synchronous
    // throw would sail straight past that guard, and the boot one would then
    // reach `unhandledRejection` — which exits the sidecar the Rust shell never
    // respawns.
    runAll: () => trackRound(async () => probePaths(ownPaths())),
    noticeSlugs,
    noticeSlug: (slug) => noticeSlugs([slug]),
    probeAfter: (walk) =>
      trackRound(async () => {
        await walk();
        await noticeSlugs(ownPaths().keys());
      }),
  };
}
