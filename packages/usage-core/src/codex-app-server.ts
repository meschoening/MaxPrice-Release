import { z } from "zod";
import {
  CODEX_MAIN_BUCKET,
  chatgptBucketLabel,
  chatgptUserIdSchema,
  chatgptCreditsOf,
  chatgptWindowOf,
  type ChatgptReadingInput,
  type ChatgptWindow,
  type UsageWindow,
} from "@maxprice/shared";
import type { CodexBinary } from "./codex-binary";

// Map 10 (#830) — the app-server read (ADR-0152 §5–§7, ADR-0154 §3): a
// ChatGPT Membership's limits read through Codex's own `codex app-server`,
// started per read with `CODEX_HOME` set to one home and stopped after it.
// MaxPrice holds no ChatGPT credential: only Codex's process touches the
// home's login, refreshing it under Codex's own guards as any IDE window's
// app-server does (refresh stays on, #819).
//
//   - The launch: `CODEX_HOME=<home> codex -c features.plugins=false
//     -c skills.bundled.enabled=false -c analytics.enabled=false app-server`,
//     on stdio, newline-delimited JSON-RPC with the `jsonrpc` header omitted.
//   - The exchange: `initialize` (as MaxPrice, so OpenAI sees which client
//     read), `initialized`, `account/read` with no refresh flag, then
//     `account/rateLimits/read` with `excludeResetCreditDetails`; then stdin
//     closes, which ends the process, and one that has not ended is killed.
//   - Never: `accountSession/switch`, `account/rateLimitResetCredit/consume`,
//     a login or logout, a thread, the Luna Reserve opt-in, or the user's
//     shared daemon socket.
//
// The Hub never reads ChatGPT limits itself (ADR-0152 §5): only the machine
// whose home it is, through the sidecar or the Headless client.

// The launch line after the binary (ADR-0152 §5).
export const CODEX_APP_SERVER_ARGS: readonly string[] = [
  "-c",
  "features.plugins=false",
  "-c",
  "skills.bundled.enabled=false",
  "-c",
  "analytics.enabled=false",
  "app-server",
];

// Every app-server method MaxPrice sends, in order; nothing else is ever sent.
export const CODEX_APP_SERVER_METHODS = [
  "initialize",
  "initialized",
  "account/read",
  "account/rateLimits/read",
] as const;

// One whole read, from the start to the last answer: a start takes about a
// second (#819 probe 5), so this is a hung process, killed. A Keychain
// home's read has no bound (ADR-0175 §2): this is when it is said to wait.
export const CODEX_READ_TIMEOUT_MS = 30_000;
// After stdin closes, how long the process has to end before it is killed.
export const CODEX_EXIT_GRACE_MS = 5_000;

// What one read of one home answered.
export type CodexAppServerRead =
  // Signed in with ChatGPT: the Account (`account/read`'s `userId`), the
  // workspace selected in the home (`account/rateLimits/read`'s `accountId`)
  // and the reading; and, for naming them (#801, ADR-0169 §2, §4), the
  // login's email and the workspace's plan as Codex reports it (`prolite`),
  // each null when the answer names none. The sidecar holds both in memory
  // alone: neither is written to disk or sent to a Hub.
  | {
      kind: "read";
      userId: string;
      accountId: string;
      email: string | null;
      plan: string | null;
      input: ChatgptReadingInput;
    }
  // Needs signing in (ADR-0152 §6): signed out, expired with no refresh (a
  // `-32603` carrying a 401), or an API-key login.
  | { kind: "signed-out"; why: "signed-out" | "expired" | "api-key" }
  // The binary answered without the workspace's `accountId`: older than
  // Codex 0.154.0 whatever its version line said.
  | { kind: "too-old" }
  // Anything else: no answer in time, a crash, an error ChatGPT returned. Says
  // nothing about the login, so the home keeps what it last read.
  | { kind: "failed"; message: string };

const rpcError = z.object({ code: z.number(), message: z.string().default("") }).passthrough();

// A field naming something, or null: a string Codex sent empty, or a value
// of another type, names nothing, and never fails the read.
const named = (max: number) =>
  z
    .unknown()
    .transform((v) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null));

const accountReadSchema = z
  .object({
    account: z
      .object({
        type: z.string(),
        // Codex 0.172.0's `account/read` (#801): the login's email and plan.
        email: named(320),
        planType: named(64),
      })
      .passthrough()
      .nullable()
      .optional(),
    userId: z.string().nullable().optional(),
  })
  .passthrough();

const windowSchema = z
  .object({
    usedPercent: z.number(),
    windowDurationMins: z.number().nullable().optional(),
    resetsAt: z.number().nullable().optional(),
  })
  .passthrough();

const snapshotSchema = z
  .object({
    // The plan of the workspace selected in the home (#801).
    planType: named(64),
    limitId: z.string().nullable().optional(),
    limitName: z.string().nullable().optional(),
    primary: windowSchema.nullable().optional(),
    secondary: windowSchema.nullable().optional(),
    credits: z
      .object({
        hasCredits: z.boolean(),
        unlimited: z.boolean(),
        balance: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    individualLimit: z
      .object({
        limit: z.string(),
        used: z.string(),
        remainingPercent: z.number(),
        resetsAt: z.number(),
      })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();
type Snapshot = z.infer<typeof snapshotSchema>;

const rateLimitsSchema = z
  .object({
    rateLimits: snapshotSchema,
    rateLimitsByLimitId: z.record(snapshotSchema).nullable().optional(),
    accountId: z.string().nullable().optional(),
  })
  .passthrough();
type RateLimits = z.infer<typeof rateLimitsSchema>;

const windowOf = (w: Snapshot["primary"], bucket: string | undefined): ChatgptWindow | null =>
  w == null
    ? null
    : chatgptWindowOf(
        {
          usedPercent: w.usedPercent,
          windowMinutes: w.windowDurationMins ?? null,
          resetsAt: w.resetsAt ?? null,
        },
        bucket,
      );

// The Credit limit (ADR-0154 §3): `individualLimit` read as a window, its
// Utilization `used / limit`. Undefined when the response has no such field,
// or one whose amounts or reset name nothing (it says nothing then), null when
// it reports none, which removes the one held (ADR-0154 §5).
export function codexCreditLimitOf(
  limit: Snapshot["individualLimit"],
): UsageWindow | null | undefined {
  if (limit === undefined) return undefined;
  if (limit === null) return null;
  const reset = new Date(limit.resetsAt * 1000);
  if (Number.isNaN(reset.getTime())) return undefined;
  const cap = Number(limit.limit);
  const used = Number(limit.used);
  if (!(Number.isFinite(cap) && cap > 0 && Number.isFinite(used))) return undefined;
  return { utilizationPct: (used / cap) * 100, resetAt: reset.toISOString() };
}

// An `account/rateLimits/read` answer as the reading model takes it: every
// bucket's windows (`rateLimitsByLimitId`, which holds the plan's own bucket
// too, else `rateLimits` alone), and the plan's own bucket's credits and
// Credit limit, the only bucket that carries them (#818 §2.1).
export function codexRateLimitsInput(result: RateLimits, readAt: string): ChatgptReadingInput {
  const buckets = new Map<string, Snapshot>();
  buckets.set(result.rateLimits.limitId ?? CODEX_MAIN_BUCKET, result.rateLimits);
  for (const [id, snapshot] of Object.entries(result.rateLimitsByLimitId ?? {})) {
    buckets.set(snapshot.limitId ?? id, snapshot);
  }
  const windows: ChatgptWindow[] = [];
  for (const [id, snapshot] of buckets) {
    const bucket = chatgptBucketLabel(id, snapshot.limitName ?? null);
    for (const w of [windowOf(snapshot.primary, bucket), windowOf(snapshot.secondary, bucket)]) {
      if (w !== null) windows.push(w);
    }
  }
  const main = result.rateLimits;
  const credits = chatgptCreditsOf(
    main.credits == null
      ? null
      : {
          hasCredits: main.credits.hasCredits,
          unlimited: main.credits.unlimited,
          balance: main.credits.balance ?? null,
        },
  );
  const creditLimit = codexCreditLimitOf(main.individualLimit);
  return {
    readAt,
    windows,
    ...(creditLimit === undefined ? {} : { creditLimit }),
    ...(credits === undefined ? {} : { credits }),
  };
}

// A `-32603` whose message carries a 401: the home's token is expired and
// its refresh failed (#819 probe 2), which `account/read` reports as
// "workspace routing discovery unauthorized (401)" and the rate-limit read as
// "… 401 Unauthorized".
const isUnauthorized = (e: z.infer<typeof rpcError>): boolean =>
  e.code === -32603 && /\b401\b|unauthori[sz]ed/i.test(e.message);

// An error either account method answered: an expired login, else a failure
// that says nothing of the login.
const answeredError = (method: string, e: z.infer<typeof rpcError>): CodexAppServerRead =>
  isUnauthorized(e)
    ? { kind: "signed-out", why: "expired" }
    : { kind: "failed", message: `${method}: ${e.message}` };

// What a read ended from outside says (`CodexAppServerReadOptions.signal`).
export const CODEX_READ_ENDED = "the read was ended";
const ENDED = CODEX_READ_ENDED;

// How long the answers already written may take to drain once the process
// has exited, before the pipe is let go (a wrapper's child can hold it).
const DRAIN_MS = 1_000;
const after = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

type Answer = { result: unknown } | { error: z.infer<typeof rpcError> };

export type CodexAppServerReadOptions = {
  binary: string;
  home: string;
  // MaxPrice's version, sent as `clientInfo.version`.
  clientVersion: string;
  // The whole read's bound, `CODEX_READ_TIMEOUT_MS` by default. Null: none,
  // as a Keychain home's read (ADR-0175 §2), which ends only when the
  // app-server answers or exits, or `signal` ends it.
  timeoutMs?: number | null;
  // An unbounded read still unanswered this long after its start
  // (`CODEX_READ_TIMEOUT_MS` by default) calls `onWaiting`, once.
  waitingAfterMs?: number;
  onWaiting?: () => void;
  // Ends the read from outside: the process is killed at once and the read
  // fails, whatever it was waiting on.
  signal?: AbortSignal;
  exitGraceMs?: number;
  now?: () => Date;
  // The child's environment before `CODEX_HOME` is set: this process's.
  env?: Record<string, string | undefined>;
};

/** One read of one home: start, ask, close, and make sure the process ends. */
export async function readCodexAppServer(
  opts: CodexAppServerReadOptions,
): Promise<CodexAppServerRead> {
  const now = opts.now ?? (() => new Date());
  if (opts.signal?.aborted) return { kind: "failed", message: ENDED };
  let proc;
  try {
    proc = Bun.spawn([opts.binary, ...CODEX_APP_SERVER_ARGS], {
      env: { ...(opts.env ?? process.env), CODEX_HOME: opts.home },
      stdin: "pipe",
      stdout: "pipe",
      // Codex logs to stderr; nothing reads it, and an unread pipe would fill.
      stderr: "ignore",
      // Its own process group off Windows, so a kill reaches what a wrapper
      // (an npm `codex` script, a shell shim) started too (#893): one waiting
      // on the keychain prompt has no bound. Windows' Job Object (ADR-0072)
      // takes the whole tree there.
      detached: process.platform !== "win32",
    });
  } catch (error) {
    return { kind: "failed", message: `could not start: ${(error as Error).message}` };
  }
  const spawned = proc;
  // Off Windows, whatever is left of its group: what a wrapper started.
  const killGroup = (): void => {
    if (process.platform === "win32") return;
    try {
      process.kill(-spawned.pid, "SIGKILL");
    } catch {
      // The group is gone.
    }
  };
  // The process and its group.
  const kill = (): void => {
    killGroup();
    spawned.kill("SIGKILL");
  };
  // A wrapper that exits first leaves its child in the group, parked on the
  // keychain prompt perhaps; the leader's exit kills it (#893). The group's
  // id stays its own while any member lives; once none is left it may be
  // reused, so this runs the moment the exit is known.
  void spawned.exited.then(killGroup);

  const pending = new Map<number, (answer: Answer) => void>();
  let ended = false;
  const send = (message: Record<string, unknown>): void => {
    if (ended) return;
    try {
      proc.stdin.write(`${JSON.stringify(message)}\n`);
      // A pipe the process already closed rejects; its exit settles every call.
      void Promise.resolve(proc.stdin.flush()).catch(() => {});
    } catch {
      // The process is gone; its exit settles every pending call.
    }
  };
  let nextId = 0;
  const call = (method: string, params: Record<string, unknown>): Promise<Answer> =>
    new Promise((resolve) => {
      nextId += 1;
      pending.set(nextId, resolve);
      send({ id: nextId, method, params });
    });

  // Answers by id; a request the server makes of a client (none is expected)
  // is refused, so it never waits on MaxPrice; notifications are ignored.
  const stdout = proc.stdout.getReader();
  const reading = (async () => {
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await stdout.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (line === "") continue;
        let message: Record<string, unknown>;
        try {
          message = JSON.parse(line) as Record<string, unknown>;
        } catch {
          continue;
        }
        const id = message.id;
        if (typeof id !== "number" && typeof id !== "string") continue;
        if (typeof message.method === "string") {
          send({ id, error: { code: -32601, message: "MaxPrice answers no requests" } });
          continue;
        }
        const settle = typeof id === "number" ? pending.get(id) : undefined;
        if (settle === undefined) continue;
        pending.delete(id as number);
        const error = rpcError.safeParse(message.error);
        settle(error.success ? { error: error.data } : { result: message.result });
      }
    }
  })().catch(() => {});

  // The process's end, the whole read's timeout, or the signal settles every
  // call. An answer written just before the end still wins: the end counts
  // once what it wrote has drained.
  const exited = proc.exited
    .then(() => Promise.race([reading, after(DRAIN_MS)]))
    .then(() => "exited" as const);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const bound = opts.timeoutMs === undefined ? CODEX_READ_TIMEOUT_MS : opts.timeoutMs;
  const timedOut = new Promise<"timeout">((resolve) => {
    if (bound !== null) timer = setTimeout(() => resolve("timeout"), bound);
  });
  // An unbounded read says once that it is waiting (ADR-0175 §3).
  let waitingTimer: ReturnType<typeof setTimeout> | undefined;
  if (bound === null && opts.onWaiting !== undefined) {
    const onWaiting = opts.onWaiting;
    waitingTimer = setTimeout(onWaiting, opts.waitingAfterMs ?? CODEX_READ_TIMEOUT_MS);
  }
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<"aborted">((resolve) => {
    if (opts.signal === undefined) return;
    // The kill comes first, synchronously, so a host that ends the read and
    // then exits leaves no app-server behind.
    onAbort = () => {
      kill();
      resolve("aborted");
    };
    opts.signal.addEventListener("abort", onAbort, { once: true });
  });
  const ask = async (method: string, params: Record<string, unknown>): Promise<Answer | string> => {
    const outcome = await Promise.race([call(method, params), exited, timedOut, aborted]);
    if (outcome === "exited") return "the app-server exited before answering";
    if (outcome === "timeout") return "the app-server did not answer in time";
    if (outcome === "aborted") return ENDED;
    return outcome;
  };

  const exchange = async (): Promise<CodexAppServerRead> => {
    const init = await ask("initialize", {
      clientInfo: { name: "maxprice", title: "MaxPrice", version: opts.clientVersion },
    });
    if (typeof init === "string") return { kind: "failed", message: init };
    if ("error" in init) return { kind: "failed", message: `initialize: ${init.error.message}` };
    send({ method: "initialized" });

    const account = await ask("account/read", {});
    if (typeof account === "string") return { kind: "failed", message: account };
    if ("error" in account) return answeredError("account/read", account.error);
    const accountRead = accountReadSchema.safeParse(account.result);
    if (!accountRead.success) return { kind: "failed", message: "account/read: unexpected answer" };
    const login = accountRead.data.account;
    if (login == null) return { kind: "signed-out", why: "signed-out" };
    if (login.type !== "chatgpt") return { kind: "signed-out", why: "api-key" };
    // The Account's id in the form every ChatGPT Account takes, as a
    // rollout's creator id must be to name one.
    const userId = chatgptUserIdSchema.safeParse(accountRead.data.userId);
    if (!userId.success) return { kind: "failed", message: "account/read: no ChatGPT user id" };

    const limits = await ask("account/rateLimits/read", { excludeResetCreditDetails: true });
    const readAt = now().toISOString();
    if (typeof limits === "string") return { kind: "failed", message: limits };
    if ("error" in limits) {
      if (limits.error.code === -32600) return { kind: "signed-out", why: "api-key" };
      return answeredError("account/rateLimits/read", limits.error);
    }
    const parsed = rateLimitsSchema.safeParse(limits.result);
    if (!parsed.success) {
      return { kind: "failed", message: "account/rateLimits/read: unexpected answer" };
    }
    const accountId = parsed.data.accountId;
    if (accountId == null || accountId === "") return { kind: "too-old" };
    return {
      kind: "read",
      userId: userId.data,
      accountId,
      email: login.email,
      // The rate limits' plan is the selected workspace's; the login's
      // stands in where they name none.
      plan: parsed.data.rateLimits.planType ?? login.planType,
      input: codexRateLimitsInput(parsed.data, readAt),
    };
  };

  let read: CodexAppServerRead;
  try {
    read = await exchange();
  } finally {
    clearTimeout(timer);
    clearTimeout(waitingTimer);
    // Stdin's end ends the process (`app-server-transport`'s stdio); one
    // that has not ended within the grace is killed, and one ended from
    // outside, before or during the grace, is killed at once.
    ended = true;
    try {
      await proc.stdin.end();
    } catch {
      // Already closed.
    }
    const grace = new Promise<"grace">((resolve) => {
      timer = setTimeout(() => resolve("grace"), opts.exitGraceMs ?? CODEX_EXIT_GRACE_MS);
    });
    if ((await Promise.race([exited, grace, aborted])) !== "exited") {
      kill();
      await proc.exited;
    }
    clearTimeout(timer);
    if (onAbort !== undefined) opts.signal?.removeEventListener("abort", onAbort);
    // What is left drains; a pipe still held open past that is let go.
    await Promise.race([reading, after(DRAIN_MS)]);
    void stdout.cancel().catch(() => {});
  }
  // Ended from outside after an answer, during the exit grace: ended all the
  // same.
  return opts.signal?.aborted ? { kind: "failed", message: ENDED } : read;
}

// ---------------------------------------------------------------------------
// The cadence
// ---------------------------------------------------------------------------

// Once every 5 minutes per home (ADR-0152 §5).
export const CODEX_READ_INTERVAL_MS = 5 * 60_000;

// What a home's read gave: an app-server's answer, or no binary to read with.
export type CodexHomeRead =
  | CodexAppServerRead
  | { kind: "no-codex"; binary: Exclude<CodexBinary, { kind: "found" }> };

// What the reader hands each read (ADR-0175 §2, §3): the signal that ends it
// from outside, and what it calls once it is waiting, unanswered past
// `CODEX_READ_TIMEOUT_MS` with no bound (`readCodexAppServer`'s `onWaiting`).
export type CodexReadControl = { signal: AbortSignal; waiting: () => void };

export type CodexAppServerReaderDeps = {
  // Whether to read at all now: ChatGPT is a Tracked provider.
  active: () => boolean;
  // The homes to read, as the Codex feed lists them.
  homes: () => readonly string[];
  // The binary to read with now (`CodexBinaryFinder.find` over the setting).
  // The binary to read with; `signal` is the read's, aborted once it is
  // ended, so a lookup no longer wanted stops early.
  binary: (signal: AbortSignal) => Promise<CodexBinary>;
  read: (binary: string, home: string, control: CodexReadControl) => Promise<CodexAppServerRead>;
  // Each home's answer, only while it is still listed and reading is active.
  onRead: (home: string, read: CodexHomeRead) => void;
  // A home's read began waiting (true), and that read ended (false), however
  // it ended (ADR-0175 §3).
  onWaiting?: (home: string, waiting: boolean) => void;
  intervalMs?: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
};

export type CodexAppServerReader = {
  // Reconcile with `active` and `homes`: a newly listed home is read now and
  // every interval after; an unlisted one, or every one while reading is not
  // active, has its timer cleared, and a read in flight is ended and reports
  // nothing.
  sync: () => void;
  // End the reads and timers of homes no longer listed, or of every home
  // while reading is not active, and start nothing (ADR-0175 §2): for a home
  // list that moved before its new homes may be read.
  drop: () => void;
  // The `codex-binary` setting changed (ADR-0175 §2): each read in flight is
  // ended, whether it waits on a prompt yet or not, and its home read again at
  // once, with the binary found now.
  binaryChanged: () => void;
  // Stop every timer, end the reads in flight, and wait for them to end.
  stop: () => Promise<void>;
};

export function createCodexAppServerReader(deps: CodexAppServerReaderDeps): CodexAppServerReader {
  const interval = deps.intervalMs ?? CODEX_READ_INTERVAL_MS;
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const timers = new Map<string, unknown>();
  const inFlight = new Map<string, Promise<void>>();
  // Each read in flight's way to be ended, and the homes whose read waits.
  const controls = new Map<string, AbortController>();
  const waiting = new Set<string>();
  // Homes read again as soon as their ended read is done (`binaryChanged`).
  const again = new Set<string>();
  // Each home's last launch (or its no-binary verdict), kept while its timer
  // is cleared (ChatGPT excluded and tracked again, a home dropped and listed
  // again): the next one is due an interval after it, never sooner. A read
  // that waited counts from its end, so a prompt answered late, or denied,
  // brings the next start no sooner than an interval after it.
  const lastStart = new Map<string, number>();
  const now = deps.now ?? (() => Date.now());
  let stopped = false;

  const listed = (home: string): boolean =>
    !stopped && deps.active() && deps.homes().includes(home);
  const due = (home: string): number => (lastStart.get(home) ?? -Infinity) + interval - now();

  async function readHome(home: string, force: boolean): Promise<void> {
    const control = new AbortController();
    controls.set(home, control);
    let result: CodexHomeRead;
    try {
      const binary = await deps.binary(control.signal);
      // Excluded, or the home dropped, while the binary was looked up; or
      // already started within the interval.
      if (control.signal.aborted || !listed(home) || (!force && due(home) > 0)) return;
      lastStart.set(home, now());
      result =
        binary.kind === "found"
          ? await deps.read(binary.path, home, {
              signal: control.signal,
              waiting: () => {
                if (control.signal.aborted || waiting.has(home)) return;
                waiting.add(home);
                deps.onWaiting?.(home, true);
              },
            })
          : { kind: "no-codex", binary };
    } catch (error) {
      result = { kind: "failed", message: String(error) };
    } finally {
      controls.delete(home);
      if (waiting.has(home)) lastStart.set(home, now());
    }
    // A read ended from outside says nothing.
    if (!control.signal.aborted && listed(home)) deps.onRead(home, result);
  }

  // A home's next read, `wait` from now.
  function schedule(home: string, wait: number): void {
    timers.set(
      home,
      setTimer(() => {
        timers.delete(home);
        if (listed(home)) start(home);
      }, wait),
    );
  }

  // Read one home now; once it is done, its next read is due an interval
  // after its launch. A read in flight is not doubled.
  function start(home: string, force = false): void {
    if (inFlight.has(home)) return;
    const run = readHome(home, force).finally(() => {
      inFlight.delete(home);
      if (waiting.delete(home)) deps.onWaiting?.(home, false);
      if (again.delete(home) && listed(home)) {
        if (timers.has(home)) clearTimer(timers.get(home));
        timers.delete(home);
        start(home, true);
        return;
      }
      if (listed(home) && !timers.has(home)) schedule(home, Math.max(0, due(home)));
    });
    inFlight.set(home, run);
  }

  // The homes to read now, with every other home's timer cleared and read
  // ended.
  function drop(): readonly string[] {
    const want = stopped || !deps.active() ? [] : deps.homes();
    for (const [home, handle] of timers) {
      if (!want.includes(home)) {
        clearTimer(handle);
        timers.delete(home);
      }
    }
    for (const [home, control] of controls) {
      if (!want.includes(home)) control.abort();
    }
    return want;
  }

  function sync(): void {
    const want = drop();
    for (const home of want) {
      if (timers.has(home) || inFlight.has(home)) continue;
      const wait = due(home);
      if (wait <= 0) start(home);
      else schedule(home, wait);
    }
  }

  return {
    sync,
    drop: () => void drop(),
    binaryChanged: () => {
      for (const [home, control] of controls) {
        again.add(home);
        control.abort();
      }
    },
    stop: async () => {
      stopped = true;
      for (const handle of timers.values()) clearTimer(handle);
      timers.clear();
      for (const control of controls.values()) control.abort();
      await Promise.all(inFlight.values());
    },
  };
}
