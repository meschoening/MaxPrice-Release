import { homedir } from "node:os";
import { CODEX_APP_SERVER_FLOOR, type CodexBinaryStatus } from "@maxprice/shared";
import {
  CODEX_READ_ENDED as READ_ENDED,
  createCodexAppServerReader,
  readCodexAppServer,
  type CodexHomeRead,
} from "@maxprice/usage-core/codex-app-server";
import {
  createCodexBinaryFinder,
  type CodexBinaryFinderOptions,
} from "@maxprice/usage-core/codex-binary";
import { isCodexKeychainHome } from "@maxprice/usage-core/codex-keychain";

// Map 10 (#830) — the app-server read's part of bootSidecar() (ADR-0152 §5–§7):
// one short-lived `codex app-server` per listed Codex home, every 5 minutes,
// while ChatGPT is a Tracked provider, each answer into the ChatGPT limits.
// Only a host that passes `codexAppServer` reads: since #801 both do, the
// Desktop client's sidecar entry and the Headless client (ADR-0152 §7). The
// Hub never reads ChatGPT limits itself.
//
// The binary is found again before each read (`createCodexBinaryFinder`,
// over settings.json's `codexBinary` as it stands then), so a Codex installed,
// updated or set later is used from each home's next read on, keeping one
// start per home per 5 minutes.
//
// #893 (ADR-0175): before each read a home's `config.toml` says whether it is
// a Keychain home (macOS alone). Its read has no 30-second bound, since its
// `codex` may be waiting on macOS's keychain prompt, which a kill would leave
// on the screen with nothing behind it: it waits for the answer, says from 30
// seconds on that it waits, and is ended only by the daemon or sidecar
// stopping, ChatGPT excluded, the home unlisted, or the `codex-binary` setting
// changed (`binaryChanged`), which reads it again at once.

// What the host passes: a test's search in place of `PATH` and the known
// install locations, so no test ever starts a real Codex; and, for a test, the
// platform whose Keychain homes these are and when a waiting read says so.
export type CodexAppServerHost = {
  search?: CodexBinaryFinderOptions["search"];
  // This process's platform by default.
  keychainPlatform?: NodeJS.Platform;
  // `CODEX_READ_TIMEOUT_MS` by default.
  waitingAfterMs?: number;
};

export type CodexAppServerBootDeps = {
  host: CodexAppServerHost;
  clientVersion: string;
  // Whether OpenAI is a Tracked provider now.
  tracked: () => boolean;
  // The Codex homes listed now.
  homes: () => readonly string[];
  // settings.json's `codexBinary` now, undefined when it names none.
  configuredBinary: () => string | undefined;
  // `keychain`: the home was a Keychain home when it was read (#893).
  onRead: (home: string, read: CodexHomeRead, keychain: boolean) => void;
  // A Keychain home's read began waiting, or that read ended (#893).
  onWaiting: (home: string, waiting: boolean) => void;
  // The binary on the status (`codexBinary`), only while ChatGPT is tracked;
  // undefined takes it off.
  publishBinary: (binary: CodexBinaryStatus | undefined) => void;
};

export type CodexAppServerBoot = {
  // Start reading, once the boot's Logged readings are fed.
  start: () => void;
  // Reconcile with the Provider and the homes (after each resolve); nothing
  // before `start`.
  sync: () => void;
  // The homes moved (#893): an unlisted home's read is ended at once, before
  // the feed has ingested the new list; nothing starts.
  drop: () => void;
  // settings.json's `codexBinary` changed (#893): a read in flight is ended
  // and its home read again at once.
  binaryChanged: () => void;
  stop: () => Promise<void>;
};

export function createCodexAppServerBoot(deps: CodexAppServerBootDeps): CodexAppServerBoot {
  const finder = createCodexBinaryFinder({
    host: { platform: process.platform, arch: process.arch, home: homedir(), env: process.env },
    ...(deps.host.search === undefined ? {} : { search: deps.host.search }),
  });
  // Started only once the boot's Logged readings are fed, so the logs' past
  // writes its history lines before any app-server read's newer one.
  let started = false;
  let shown: string | undefined;
  const publish = (binary: CodexBinaryStatus | undefined): void => {
    const key = binary === undefined ? undefined : JSON.stringify(binary);
    if (key === shown) return;
    shown = key;
    if (binary !== undefined) {
      console.error(
        binary.kind === "none"
          ? "[sidecar] codex app-server: no codex binary found; ChatGPT limits come from logs alone"
          : `[sidecar] codex app-server: ${binary.path} (${binary.version})${binary.kind === "too-old" ? `, older than ${CODEX_APP_SERVER_FLOOR}: not started` : ""}`,
      );
    }
    deps.publishBinary(binary);
  };
  // Each home's last answer's kind, so the log says only what changed.
  const lastKind = new Map<string, string>();
  // Whether each home was a Keychain home at its latest read's start.
  const keychainHomes = new Map<string, boolean>();

  const reader = createCodexAppServerReader({
    active: deps.tracked,
    homes: deps.homes,
    binary: async (signal) => {
      // A lookup whose read was ended (a `codex-binary` edit, ChatGPT
      // excluded, the home unlisted) stops before its next candidate,
      // publishes nothing, and its read starts no process (#893). Each
      // `--version` probe is bounded by its own timeout.
      const found = await finder.find(deps.configuredBinary(), signal);
      if (deps.tracked() && !signal.aborted) publish(found);
      return found;
    },
    read: async (binary, home, control) => {
      // Asynchronous, so a home on a stalled mount holds up only its own read,
      // and an end (shutdown, a `codex-binary` edit) does not wait on it.
      if (control.signal.aborted) return { kind: "failed", message: READ_ENDED };
      const keychain = await Promise.race([
        isCodexKeychainHome(
          home,
          deps.host.keychainPlatform === undefined ? {} : { platform: deps.host.keychainPlatform },
        ),
        new Promise<null>((resolve) =>
          control.signal.addEventListener("abort", () => resolve(null), { once: true }),
        ),
      ]);
      if (keychain === null) return { kind: "failed", message: READ_ENDED };
      keychainHomes.set(home, keychain);
      return readCodexAppServer({
        binary,
        home,
        clientVersion: deps.clientVersion,
        signal: control.signal,
        ...(keychain
          ? {
              timeoutMs: null,
              onWaiting: control.waiting,
              ...(deps.host.waitingAfterMs === undefined
                ? {}
                : { waitingAfterMs: deps.host.waitingAfterMs }),
            }
          : {}),
      });
    },
    onRead: (home, read) => {
      const kind = read.kind === "signed-out" ? `signed-out (${read.why})` : read.kind;
      if (lastKind.get(home) !== kind || read.kind === "failed") {
        lastKind.set(home, kind);
        const detail = read.kind === "failed" ? `: ${read.message}` : "";
        console.error(`[sidecar] codex app-server: ${home}: ${kind}${detail}`);
      }
      deps.onRead(home, read, keychainHomes.get(home) ?? false);
    },
    onWaiting: (home, waiting) => {
      if (waiting) {
        console.error(
          `[sidecar] codex app-server: ${home}: has not answered; it keeps its login in the keychain, so macOS is probably asking whether "codex" may use it`,
        );
      }
      deps.onWaiting(home, waiting);
    },
  });

  function sync(): void {
    if (!started) return;
    if (!deps.tracked()) {
      lastKind.clear();
      publish(undefined);
    }
    reader.sync();
  }

  return {
    start: () => {
      started = true;
      sync();
    },
    sync,
    drop: () => {
      if (started) reader.drop();
    },
    binaryChanged: () => reader.binaryChanged(),
    stop: () => reader.stop(),
  };
}
