import { create } from "zustand";
import type {
  BootProgress,
  HubConnection,
  PricingStatus,
  StatusSnapshot,
  UsageConnection,
} from "@maxprice/shared";
import { nextSettledHub } from "@/lib/foot-status";

export type ConnectionState = "connected" | "reconnecting" | "disconnected";

export type LiveStatusState = {
  // SSE connection health — the single source for the top bar's status and
  // Connections' This machine row. No component reads connection state from
  // anywhere else.
  connectionState: ConnectionState;
  // Epoch-ms of the last moment the stream stopped being connected: until
  // then the figures on screen were live, so the Offline strip names it as the
  // time they are from (ADR-0166 §11). `null` until a connection has dropped.
  connectionLostAt: number | null;
  // Whether this outage has reached Offline: set when the state turns
  // `disconnected`, kept through the `reconnecting` a Reconnect starts, and
  // cleared only once the stream is connected again, so the Offline strip
  // goes when the connection returns rather than with each retry.
  offline: boolean;
  watchedPaths: string[];
  // `$CLAUDE_CONFIG_DIR`'s projects directories that `claudePaths` leaves out
  // (#679): Settings › Claude data paths offers to add each.
  unlistedConfigDirRoots: string[];
  // The Codex homes the sidecar reads, and a `$CODEX_HOME` that `codexPaths`
  // leaves out (ADR-0153 §7): Settings › Codex data paths lists the first and
  // offers to add the second (#801). Null homes while ChatGPT is not tracked,
  // or before a status names them.
  codexHomes: string[] | null;
  unlistedCodexHome: string | null;
  // Pricing provenance + last-attempt outcome (ADR-0053). `null` means the
  // renderer has no answer yet — either no `status:changed` frame has arrived,
  // or the frame carried no `pricing` at all (a stale sidecar binary, the case
  // the schema's `.optional()` exists for). Both render as "unknown", never as a
  // guessed timestamp; Settings' App info row owns that copy.
  pricing: PricingStatus | null;
  // Epoch-ms of the most recent usage:new event — drives Connections'
  // "Updated …" line.
  lastEventAt: number | null;
  engineVersion: string | null;
  // Whether the engine holds any usage events at all (range-independent).
  // `null` until the first `status:changed` frame; drives the first-launch
  // empty state (Task 6.5). The sidecar broadcasts a fresh frame the moment
  // the corpus goes from empty to non-empty, so this flips false→true live.
  hasData: boolean | null;
  // Boot readiness (ADR-0047): whether the sidecar's local engine sources
  // (initial scan + replica file load) have settled. `null` until the first
  // `status:changed` frame — the boot splash gate treats null and false alike
  // (not ready). Once true it never goes back: rescans are data updates, not
  // boots. The first-launch empty state must require `ready && !hasData` —
  // before `ready`, hasData:false only means the scan hasn't finished.
  ready: boolean | null;
  // What the boot is doing while `ready` is still false (ADR-0067) — the
  // splash's progress bar, step list, and live file counts. `null` means either
  // no frame has arrived yet (the "starting the engine" step) or the frame
  // carried no `bootProgress` at all (a pre-ADR-0067 sidecar), and the splash
  // tells those apart by whether `ready` is still null. Never cleared once the
  // boot finishes — it terminates at `phase: "done"` in the same frame `ready`
  // flips, and nothing reads it after that.
  // `BootProgress | null`, not `StatusSnapshot["bootProgress"]`: the wire field
  // is optional, and letting `undefined` through would give the store's "no
  // progress reported" state two spellings that consumers must both handle.
  bootProgress: BootProgress | null;
  // Terminal pre-ready sidecar failure (T4 boot splash): the Rust shell's
  // SidecarStatus::Failed message, recorded by live-stream when the URL
  // resolution fails hard before `ready` ever arrived. Cleared when a
  // connection opens. Only the boot splash's error card reads it — post-ready
  // connection loss is the top bar's story.
  bootFailure: string | null;
  // Engine stop (ADR-0112): the same Failed message, recorded instead when the
  // terminal URL failure lands after `ready` has been true — the sidecar
  // exited mid-session. BootGate swaps the frame for the stopped card on it.
  // Never cleared: the shell never respawns, so `SidecarStatus` stays Failed
  // and only a relaunch, which starts a fresh store, ends the stop.
  engineStop: string | null;
  // Usage-limits connection state (ADR-0023). Mirrors StatusSnapshot fields;
  // updated live on every `status:changed` frame (success AND failure) so the
  // Settings section and future status indicator always reflect the poller.
  usageConnection: UsageConnection;
  // The head Organization's last successful read (ADR-0145 §6).
  usageLastReadAt: string | null;
  organizations: StatusSnapshot["organizations"];
  // Hub connection state (ADR-0035). `off` until a hub URL is configured.
  hubConnection: HubConnection;
  // The last SETTLED hub state (anything but `connecting`), feeding
  // foot-status' sticky rule. Derived in the store rather than in a component
  // ref so it is complete from the FIRST frame a consumer renders — the top
  // bar mounts only after BootGate opens, by which time the sidecar may already
  // have cycled connecting/fallback several times. `off` IS recorded here; the
  // presenter decides what to do with it.
  lastSettledHubConnection: HubConnection | null;
  // Fleet replica seeding progress (ADR-0041 M6): non-null exactly while the
  // sidecar's pull loop drains from cursor 0. The Live subtitle and Settings
  // render clamp(cursor/target) — never event counts.
  hubSeed: StatusSnapshot["hubSeed"];
  // Pre-event-sync hub degrade (ADR-0041 M6) — Settings' amber line.
  hubEventsDegraded: boolean;
  // The local archive can't be written (ADR-0069) — Settings › Storage' amber
  // line. Absent lands as `false` for the `hubEventsDegraded` reason: a sidecar
  // that never reports the flag is not a sidecar reporting a fault.
  localArchiveDegraded: boolean;
  // File-watcher degrade (issue #182): the sidecar could not confirm its JSONL
  // watcher started. Absent-means-false, and self-healing — a late `ready`
  // patches it back off, so this is what is true now, not what boot found.
  watcherDegraded: boolean;
  // Saturation self-report (issue #116 / F4): the sidecar-owned verdict that
  // its event loop is starved, with the Loop lag numbers behind it. `null`
  // means UNKNOWN (no frame yet, or a pre-F4 sidecar) — never healthy. The
  // renderer branches ONLY on `.saturated`; the trip threshold lives with the
  // sidecar's sampler.
  saturation: NonNullable<StatusSnapshot["saturation"]> | null;
  // ChatGPT's tracked Memberships' limits and connections, and the Codex
  // binary they are read with (ADR-0152 §5, §6; #801). Empty and null while
  // ChatGPT is not tracked.
  chatgpt: NonNullable<StatusSnapshot["chatgpt"]>;
  codexBinary: NonNullable<StatusSnapshot["codexBinary"]> | null;
  // This machine's Keychain homes (#893, ADR-0175 §3, §4): those whose read
  // waits on Codex, and the Accounts a signed-out one stands for. Null while
  // the status carries none.
  codexKeychain: NonNullable<StatusSnapshot["codexKeychain"]> | null;
  setConnectionState: (state: ConnectionState) => void;
  setBootFailure: (reason: string | null) => void;
  setEngineStop: (reason: string) => void;
  applyStatusSnapshot: (snapshot: StatusSnapshot) => void;
  markEvent: (at: number) => void;
};

// Ephemeral live-pipeline state. Deliberately NOT persisted (unlike useFilters)
// — connection health and event timing are meaningless across launches.
export const useLiveStatus = create<LiveStatusState>((set) => ({
  connectionState: "reconnecting",
  connectionLostAt: null,
  offline: false,
  watchedPaths: [],
  unlistedConfigDirRoots: [],
  codexHomes: null,
  unlistedCodexHome: null,
  pricing: null,
  lastEventAt: null,
  engineVersion: null,
  hasData: null,
  ready: null,
  bootProgress: null,
  bootFailure: null,
  engineStop: null,
  usageConnection: "disconnected",
  usageLastReadAt: null,
  organizations: {},
  hubConnection: "off",
  lastSettledHubConnection: null,
  hubSeed: null,
  hubEventsDegraded: false,
  localArchiveDegraded: false,
  watcherDegraded: false,
  saturation: null,
  chatgpt: [],
  codexBinary: null,
  codexKeychain: null,
  setConnectionState: (state) =>
    set((s) => ({
      connectionState: state,
      offline: state === "disconnected" || (state === "reconnecting" && s.offline),
      // Stamped on the edge out of `connected` only: reconnecting → offline is
      // the same outage, and its figures are still the ones from the drop.
      ...(s.connectionState === "connected" && state !== "connected"
        ? { connectionLostAt: Date.now() }
        : {}),
    })),
  setBootFailure: (reason) => set({ bootFailure: reason }),
  setEngineStop: (reason) => set({ engineStop: reason }),
  applyStatusSnapshot: (snapshot) =>
    set((s) => ({
      watchedPaths: snapshot.watchedPaths,
      unlistedConfigDirRoots: snapshot.unlistedConfigDirRoots ?? [],
      codexHomes: snapshot.codexHomes ?? null,
      unlistedCodexHome: snapshot.unlistedCodexHome ?? null,
      // `?? null` for the same reason `hubEventsDegraded` has a fallback: the
      // field is optional on the wire, and absent must land as an explicit
      // "unknown" rather than `undefined` leaking into the store.
      pricing: snapshot.pricing ?? null,
      engineVersion: snapshot.engineVersion,
      hasData: snapshot.hasData,
      ready: snapshot.ready,
      // `?? null` for the reason `pricing` documents above: the field is
      // optional on the wire, and absent must land as an explicit "no progress
      // reported" — which the splash renders as ADR-0047's indeterminate
      // composition — rather than `undefined` leaking into the store.
      bootProgress: snapshot.bootProgress ?? null,
      usageConnection: snapshot.usageConnection,
      usageLastReadAt: snapshot.usageLastReadAt,
      organizations: snapshot.organizations,
      hubConnection: snapshot.hubConnection,
      // The last SETTLED hub state, feeding foot-status' sticky rule. Derived
      // here rather than in a component ref so it is complete from the FIRST
      // frame — the top bar mounts only after BootGate opens, by which time the
      // sidecar may already have cycled connecting/fallback several times.
      lastSettledHubConnection: nextSettledHub(s.lastSettledHubConnection, snapshot.hubConnection),
      hubSeed: snapshot.hubSeed,
      hubEventsDegraded: snapshot.hubEventsDegraded ?? false,
      localArchiveDegraded: snapshot.localArchiveDegraded ?? false,
      watcherDegraded: snapshot.watcherDegraded ?? false,
      saturation: snapshot.saturation ?? null,
      chatgpt: snapshot.chatgpt ?? [],
      codexBinary: snapshot.codexBinary ?? null,
      codexKeychain: snapshot.codexKeychain ?? null,
    })),
  markEvent: (at) => set({ lastEventAt: at }),
}));

// The sidecar's unpriced model set as a Set (#110). Memoized on the wire
// array's identity: `pricing` is replaced whole per frame, and the sidecar
// only re-broadcasts when the list changed, so consumers see a stable Set
// between changes and a new one exactly when the answer moved.
const EMPTY_UNPRICED: ReadonlySet<string> = new Set();
let unpricedSource: readonly string[] | null = null;
let unpricedSet: ReadonlySet<string> = EMPTY_UNPRICED;
export function useUnpricedModels(): ReadonlySet<string> {
  const list = useLiveStatus((s) => s.pricing?.unpricedModels ?? null);
  if (list === null) return EMPTY_UNPRICED;
  if (list !== unpricedSource) {
    unpricedSource = list;
    unpricedSet = list.length === 0 ? EMPTY_UNPRICED : new Set(list);
  }
  return unpricedSet;
}
