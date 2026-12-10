import { homedir } from "node:os";
import { CODEX_APP_SERVER_FLOOR, type CodexBinaryStatus } from "@maxprice/shared";
import {
  createCodexAppServerReader,
  readCodexAppServer,
  type CodexHomeRead,
} from "@maxprice/usage-core/codex-app-server";
import {
  createCodexBinaryFinder,
  type CodexBinaryFinderOptions,
} from "@maxprice/usage-core/codex-binary";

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

// What the host passes: a test's search in place of `PATH` and the known
// install locations, so no test ever starts a real Codex.
export type CodexAppServerHost = {
  search?: CodexBinaryFinderOptions["search"];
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
  onRead: (home: string, read: CodexHomeRead) => void;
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

  const reader = createCodexAppServerReader({
    active: deps.tracked,
    homes: deps.homes,
    binary: async () => {
      const found = await finder.find(deps.configuredBinary());
      if (deps.tracked()) publish(found);
      return found;
    },
    read: (binary, home) => readCodexAppServer({ binary, home, clientVersion: deps.clientVersion }),
    onRead: (home, read) => {
      const kind = read.kind === "signed-out" ? `signed-out (${read.why})` : read.kind;
      if (lastKind.get(home) !== kind || read.kind === "failed") {
        lastKind.set(home, kind);
        const detail = read.kind === "failed" ? `: ${read.message}` : "";
        console.error(`[sidecar] codex app-server: ${home}: ${kind}${detail}`);
      }
      deps.onRead(home, read);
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
    stop: () => reader.stop(),
  };
}
