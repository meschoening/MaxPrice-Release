// Exported via a package.json subpath solely for the sidecar fleet test rig (apps/sidecar/src/test-hub.ts) — keep signatures stable, a cross-app test contract.
import { Hono } from "hono";
import { eventDownloadResponse } from "./event-download";
import type { Context } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import {
  FleetRecoveryRequired,
  FleetUploadConflict,
  LEGACY_KEY,
  streamSSEPump,
} from "@maxprice/usage-core";
import {
  fleetRowKey,
  EVENT_PULL_LIMIT_MAX,
  GATEWAY_RECORDS_SINCE_PARAM,
  HUB_GATEWAYS_PATH,
  HUB_GATEWAY_RECORDS_PATH,
  gatewayConnectRequestSchema,
  gatewayIdSchema,
  gatewayRecordsPushSchema,
  HUB_ORGANIZATIONS_PATH,
  HUB_SSE_EVENT,
  HUB_PROTOCOL_VERSION,
  LABEL_DIRECTORY_PATH,
  MEMBERSHIP_ASSERTION_DIRECTORY_PATH,
  accountUuidSchema,
  hubPurgeRequestSchema,
  liveClientCount,
  PROJECT_IDENTITY_PATH,
  hubEventsForgetRequestSchema,
  hubEventsPushRequestSchema,
  hubMachineMergeRequestSchema,
  hubMachineRenameRequestSchema,
  hubMachineSelfUpdateRequestSchema,
  hubLabelDirectorySchema,
  hubMembershipAssertionDirectorySchema,
  hubPasswordSetRequestSchema,
  hubProjectIdentityPushRequestSchema,
  hubSamplesPushRequestSchema,
  hubAnthropicAccounts,
  hubOpenaiAccounts,
  HUB_CHATGPT_REPORT_PATH,
  hubChatgptReportSchema,
  organizationRenameRequestSchema,
  accountLabelRequestSchema,
  fleetDedupKey,
  type FleetEvent,
  sessionPairKey,
  usageCredentialSchema,
  CLAUDE_CODE_TOKEN_REFUSAL,
  HUB_CREDENTIALS_PATH,
  HUB_LEGACY_CREDENTIAL,
  isClaudeCodeToken,
  sessionKeyListingFailure,
  type CredentialAck,
  type ErrorResponse,
  type GatewayConnectResponse,
  type GatewayRecordsAck,
  type GatewayRecordsFeed,
  type HubCredentialAck,
  type HubClientsResponse,
  type HubEventsForgetResponse,
  type HubEventsPushResponse,
  type HubMachinesResponse,
  type HubLabelDirectory,
  type HubMembershipAssertionDirectory,
  type HubOrganizationsResponse,
  type HubProjectIdentityResponse,
  type HubSamplesResponse,
  type HubSamplesPushResponse,
  type HubStatus,
  type HistorySample,
  isAccountUuid,
} from "@maxprice/shared";
import type { FleetEventStore, IdentityDirectory } from "@maxprice/usage-core";
import { createClientRegistry, type ClientRegistry } from "./clients";
import type { HubFanout } from "./fanout";
import type { MachineDirectory } from "./machine-directory";
import type { LabelDirectory } from "./label-directory";
import {
  applyLabelRename,
  checkedLabel,
  LABEL_DIRECTORY_FULL,
  type LabelTarget,
} from "./label-rename";
import type { MembershipAssertionDirectory } from "./membership-assertion-directory";
import { hubOrganizationRows, type HubRosterEntry } from "./organization-rows";
import { mountHubPage, type HubPageDeps } from "./page";
import { socketPeerAddress } from "./peer";
import type { HubKeys } from "./hub-keys";
import type { HubGateways } from "./gateway-drainer";
import type { HubChatgpt } from "./chatgpt-reports";

// The hub's HTTP surface (ADR-0035). Optional-password gated (ADR-0037) except
// /healthz — transport encryption + machine identity come from the tailnet
// (WireGuard); the password is defense-in-depth. No Host-header guard: unlike
// the sidecar's loopback-only DNS-rebinding posture, the hub serves non-loopback
// interfaces by design and the auth gate already covers every data route. A
// default-open hub still binds loopback, though, so a CSRF Origin guard (below)
// rejects the cross-origin browser POST/PUT/DELETE/PATCH the open auth gate can't.
// A Headless Hub's read-only Hub page (`page`, below) sits outside /api/* and
// none of those gates: it answers loopback peers only (page.ts, ADR-0124).
export type BuildHubAppDeps = {
  // Auth gate (ADR-0037): optional-password verify — see auth.ts. Tests inject
  // a createHubAuth instance directly.
  auth: { verify: (authorizationHeader: string | undefined) => Promise<boolean> };
  // Applies a password set/clear end-to-end: hash + persist + gate swap +
  // status patch. index.ts owns that wiring.
  setPassword: (password: string | null) => Promise<void>;
  fanout: HubFanout;
  // Every line of the Hub's Usage history, both Providers' (ADR-0155 §6).
  samples: () => readonly HistorySample[];
  // Push-up merge (ADR-0035 M2): capturedAt-keyed set union into the hub's
  // store; returns how many were new. The impl (index.ts) also patches the
  // fanout status so subscribers see the store grow.
  mergeSamples: (incoming: readonly HistorySample[]) => number;
  // The Hub's keys (hub-keys.ts, ADR-0139 §4): POST /api/credentials and
  // the two DELETEs go through it, which persists first (a failed store write
  // is a 500 before the poller is armed) and moves the poller, the poll set
  // and the status's `accounts` with the store. Optional: absent ⇒ the routes
  // are not mounted (the sidecar's fleet rig, whose Hub polls nothing).
  keys?: Pick<HubKeys, "add" | "remove" | "removeLegacy">;
  // The Hub's Gateways and their record feed (gateway-drainer.ts, ADR-0141
  // §9): POST /api/gateways, DELETE /api/gateways/:id and the two
  // /api/gateway-records routes go through it. Optional: absent ⇒ the routes
  // are not mounted, and a client's 404 latch reads this Hub as one with no
  // Gateway routes (the sidecar's fleet rig, older v7 Hubs).
  gateways?: Pick<HubGateways, "connect" | "remove" | "feed" | "push">;
  // Fired after a push the archive accepted with new rows, which may carry an
  // Account tag the status's `accounts` lists (ADR-0139 §2).
  onEventsAccepted?: () => void;
  // Fired after a write that may name an Account the status's `accounts`
  // lists (ADR-0139 §2): a published Home membership changed, or the Label
  // directory did.
  onAccountNamesChanged?: () => void;
  // Connected-client registry (ADR-0036). Optional: buildHubApp constructs its
  // own if omitted, so existing tests/call sites stay green. index.ts passes the
  // production instance.
  registry?: ClientRegistry;
  // The Hub's side of ChatGPT limits (chatgpt-reports.ts, ADR-0155 §5, #831):
  // POST /api/chatgpt-report hands it each client's report, and the live
  // stream tells it when a machine joins or leaves the roster. Built over
  // the same registry. Optional: absent ⇒ the route is not mounted.
  chatgpt?: Pick<HubChatgpt, "report" | "rosterChanged">;
  // Browser CORS allowlist for the operator webview (ADR-0036, overview §9).
  // Optional: omitted/empty ⇒ NO CORS mounted (headless serve, remote sidecars —
  // non-browser, unchanged). index.ts populates it only when embedded.
  allowedOrigins?: string[];

  // Boot-readiness gate (F1): a promise that resolves once the hub's on-disk
  // history is loaded, the persisted credential is seeded, and the poller is
  // started. When supplied, EVERY /api/* route awaits it before running, so
  // clients never see a half-loaded store or a not-yet-seeded credential during
  // the boot window. Optional: omitted (tests, remote sidecars) ⇒ no gate,
  // pre-F1 behavior. index.ts guarantees it never rejects.
  ready?: Promise<void>;
  // Fleet event archive (ADR-0041, M4). Optional: absent ⇒ the event routes
  // are not mounted and probing clients get the pre-event-sync 404 degrade
  // (the samples-push precedent) — existing tests/call sites stay green.
  fleetEvents?: FleetEventStore;
  // Archive HEALTH, evaluated PER REQUEST (F3). A failed `fleetEvents.load()` is
  // logged and swallowed at boot (the daemon must still poll usage limits), and
  // serve() builds this app BEFORE that load has even been attempted — so
  // "the store exists but is unusable" cannot be expressed by withholding
  // `fleetEvents`, and must be asked at request time. False ⇒ the /api/events
  // push+pull and every ARCHIVE MUTATION (machine rename/merge/purge, compact)
  // answer 503. That is the load-bearing half: `rewrite()` writes RAM's
  // survivors over the on-disk log, so a compact or a purge against a store
  // that never loaded is a truncation. 503 (health), NOT 404 (capability) —
  // the route still EXISTS, i.e. this daemon speaks event sync, which is
  // ADR-0041's contract and exactly what the client's 404 degrade reads.
  // Optional: omitted ⇒ always usable (tests, remote sidecars).
  eventsUsable?: () => boolean;
  // Machine directory (ADR-0041, M4). Optional like fleetEvents: absent ⇒ no
  // /api/machines surface (pre-event-sync shape) and no implicit registration.
  machineDirectory?: MachineDirectory;
  // Identity directory (ADR-0062). Optional like machineDirectory — absent ⇒ the
  // routes 404 and a pre-identity client just stays local-only. CALLER
  // OBLIGATION: pass it only while `usable()` — a store whose file did not fully
  // load (unreadable OR corrupt) holds a FRAGMENT in RAM, and serving that as
  // the union is what every client's pull reads as a purge. That is why this is
  // a build-time gate and not a request-time predicate like eventsUsable():
  // nothing re-attempts the load, so the answer cannot change within a run.
  // serve() makes the call.
  identityDirectory?: IdentityDirectory;
  // …and this is how serve() tells us WHY it withheld the store. Withholding is
  // overloaded — a pre-identity-shaped caller (every older test hub) legitimately
  // passes nothing — so `identityDirectory === undefined` alone cannot
  // distinguish "this hub does not do identity" from "this hub's identity file
  // is broken". Only the machine-purge cascade needs the difference, and only to
  // log it. Absent ⇒ not degraded, i.e. genuinely capability-free.
  identityDegraded?: () => boolean;
  // Label directory (#288, #635). Optional like machineDirectory — absent ⇒
  // the routes 404 and a client keeps its labels local.
  labelDirectory?: LabelDirectory;
  // The Hub roster (organization-roster.ts): each Organization its keys last
  // listed, with its newest hints and the Account keys that listed it. Read
  // by GET /api/organizations and the operator rename's uniqueness check.
  // Absent ⇒ an empty roster.
  organizationRoster?: () => ReadonlyArray<HubRosterEntry>;
  // The ChatGPT workspaces the Hub's own files name (#801): its archive's
  // Codex rows and its Usage history's ChatGPT lines. With the status's
  // (`openai` Memberships, from its clients' reports since boot and the
  // history), they tell a workspace from a Claude Organization, so a Hub
  // restarted before any client reports never lists a labelled workspace as
  // an Organization row nor checks its label against Claude's. Absent ⇒
  // the status's alone.
  knownWorkspaces?: () => Iterable<string>;
  // Membership assertion directory (#310, #635). Optional like labelDirectory
  // — absent ⇒ the routes 404 and a client keeps its assertions local.
  membershipAssertionDirectory?: MembershipAssertionDirectory;
  // Wall-clock for the lastPushAt stamps (M7). Injectable for tests; the
  // stamps are in-memory since-daemon-start, the roster's exact posture.
  nowImpl?: () => string;
  // The Hub page (ADR-0124): the dist-page files this build embedded and the
  // Hub's version. index.ts gives it only to a Headless Hub, which mounts the
  // page whether or not a Hub page URL is set. Absent ⇒ no /page route at all:
  // the embedded tray daemon and every test or sidecar rig caller (§1).
  page?: HubPageDeps;
};

// The FULL HubStatus.events object (ADR-0041 M7). fanout.patchStatus merges
// shallowly at the TOP level — a nested `events` patch REPLACES the whole
// object — so every events patch must go through this composer or the
// {epoch, seq} capability gate corrupts (MERGE, never replace).
export function fleetEventsStatus(store: FleetEventStore): NonNullable<HubStatus["events"]> {
  return {
    epoch: store.epoch(),
    seq: store.durableSeq(),
    deletionGeneration: store.deletionGeneration(),
    changeBytes: store.changeBytes(),
    eventCount: store.size(),
    fileBytes: store.fileBytes(),
    reclaimableBytes: store.reclaimableBytes(),
    lastAppendAt: store.lastAppendAt(),
  };
}

// Shared by the self-update PUT and the console rename POST, and by the
// live `rename` (operator.ts), which checks before it sends: trim, reject
// empty, cap at cleanHostname's 63-char registration ceiling. Returns the
// cleaned name or null (⇒ 400).
export function cleanRenameName(raw: string): string | null {
  const name = raw.trim();
  if (name === "" || name.length > 63) return null;
  return name;
}
// The console rename POST's body: `{ name }` only.
function parseRenameName(raw: unknown): string | null {
  const parsed = hubMachineRenameRequestSchema.safeParse(raw);
  return parsed.success ? cleanRenameName(parsed.data.name) : null;
}

// The protocol check's 409 (below). The operator commands tell it from a
// route's own 409, a name in use or an alias cycle, by this body alone, and
// exit 4 on it (operator-client.ts, ADR-0127 §7). Its wording is pinned
// across versions by scripts/acceptance/protocol-warning.ts.
export const HUB_PROTOCOL_MISMATCH: ErrorResponse = {
  error: "Hub protocol mismatch; update both apps",
};

export function buildHubApp(deps: BuildHubAppDeps): Hono {
  const app = new Hono();
  const registry = deps.registry ?? createClientRegistry();
  const nowIso = deps.nowImpl ?? (() => new Date().toISOString());
  // Archive health predicate + its pinned 503 envelope (F3). Absent dep ⇒
  // always usable. The copy names the remedy: nothing re-attempts the load, so
  // a restart is the only cure (the same contract as the console's inset).
  let actionRecoveryFailed = false;
  const eventsUsable = () => !actionRecoveryFailed && (deps.eventsUsable?.() ?? true);
  const identityDegraded = deps.identityDegraded ?? (() => false);
  const ARCHIVE_UNAVAILABLE: ErrorResponse = {
    error: "fleet event archive failed to load — restart the hub",
  };
  // machineId → ISO of its last POST /api/events THIS daemon run (M7). Never on
  // the frozen /api/clients wire; joined onto GET /api/machines. In-memory by
  // design — null after a restart until the machine pushes again (the console
  // copy is honest about that: posture derives from it plus eventCount).
  const lastPushByMachine = new Map<string, string>();

  // Browser preflight must clear BEFORE the auth gate — an OPTIONS preflight
  // carries no Authorization header, so the auth middleware would 401 it. Only
  // mounted when the embedding shell supplied origins; absent ⇒ no CORS, the
  // pre-M3 behavior (overview §9). Auth is untouched: CORS governs the browser
  // preflight, not the auth check.
  const allowedOrigins = deps.allowedOrigins ?? [];
  if (allowedOrigins.length > 0) {
    app.use(
      "/api/*",
      cors({
        origin: allowedOrigins,
        // PUT: the console's Organization rename (#288). The CSRF guard below
        // still refuses a PUT from any origin outside the allowlist.
        allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allowHeaders: [
          "Authorization",
          "content-type",
          "x-maxprice-machine",
          "x-maxprice-protocol",
          "x-maxprice-hostname",
        ],
      }),
    );
  }

  // CSRF Origin guard (Finding #1): a default-open hub (auth.ts returns true
  // when no password is set) binds loopback + tailnet, so a web page the
  // operator merely visits could fire CORS-simple cross-origin POSTs at a
  // mutating route that needs no custom header (POST /api/credentials,
  // /api/password, /api/samples — none preflight-shielded). Reject any
  // STATE-CHANGING request carrying a browser `Origin` NOT in the operator
  // allowlist. A request with NO Origin passes: every non-browser fleet client
  // (server-side fetch) and the sidecar auto-heal POST /api/credentials
  // (x-maxprice-machine, no Origin). The operator console's own origin is in
  // `allowedOrigins`. GET/HEAD/OPTIONS are never guarded — OPTIONS is the CORS
  // preflight (already handled above) and reads carry no side effect. Runs
  // before auth so a cross-origin attempt is a clean 403 whatever the gate.
  // The sidecar carries the same guard (#72, the ADR-0077 copy precedent);
  // ADR-0086 records the layering both servers rely on.
  const STATE_CHANGING = new Set(["POST", "PUT", "DELETE", "PATCH"]);
  app.use("/api/*", async (c, next) => {
    const origin = c.req.header("origin");
    if (
      origin !== undefined &&
      STATE_CHANGING.has(c.req.method) &&
      !allowedOrigins.includes(origin)
    ) {
      const body: ErrorResponse = { error: "cross-origin request rejected" };
      return c.json(body, 403);
    }
    return next();
  });

  app.get("/healthz", (c) => c.json({ ok: true, service: "maxprice-hub" }));

  // The Hub page (ADR-0124), outside /api/*: none of the /api/* middleware
  // (CSRF, password, protocol, readiness, roster) runs for it; it has its own
  // loopback-peer guard and awaits `ready` for its view alone. Its clients
  // count is the Popout's: live clients only.
  if (deps.page !== undefined) {
    mountHubPage(app, {
      ...deps.page,
      status: () => deps.fanout.getStatus(),
      liveClients: () => liveClientCount(registry.list()),
      ready: deps.ready,
    });
  }

  // Optional-password auth on everything else (ADR-0037; see auth.ts): open
  // hub ⇒ every request passes, presented credentials ignored; protected hub ⇒
  // Bearer <password> or the operator secret (the console's, or a Headless
  // Hub's operator-token on Linux).
  app.use("/api/*", async (c, next) => {
    if (!(await deps.auth.verify(c.req.header("authorization")))) {
      const body: ErrorResponse = { error: "unauthorized" };
      return c.json(body, 401);
    }
    return next();
  });

  app.use("/api/*", async (c, next) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(c.req.method) &&
      c.req.header("x-maxprice-protocol") !== String(HUB_PROTOCOL_VERSION)
    )
      return c.json(HUB_PROTOCOL_MISMATCH, 409);
    await next();
  });

  // Boot-readiness gate (F1): every authenticated /api/* handler — /api/status
  // included — parks here until the hub has loaded its history and seeded the
  // credential. This is what closes the auto-heal race: the seed's credstore
  // read (inside `ready`) always precedes any heal POST's credential write,
  // because that POST cannot enter its handler until `ready` resolves. Mounted
  // only when serve() supplies `ready`; absent ⇒ no gate (tests, remote
  // sidecars). `ready` never rejects (index.ts wraps it), so this never throws.
  const ready = deps.ready;
  if (ready !== undefined) {
    app.use("/api/*", async (_c, next) => {
      await ready;
      return next();
    });
  }

  // Complete interrupted directory work before serving archive mutations. The
  // receipt identifies the original deletion; newer contributions survive.
  let recoveredActions = false;
  app.use("/api/*", async (_c, next) => {
    if (!recoveredActions && fleetEvents !== undefined && eventsUsable() && !identityDegraded()) {
      try {
        for (const operation of fleetEvents.pendingOperations()) {
          if (!operation.scope.startsWith("machine:")) continue;
          const id = operation.scope.slice("machine:".length);
          identityDirectory?.removeMachine(id);
          if (machineDirectory?.has(id)) machineDirectory.remove(id);
          fleetEvents.completeOperation(operation.id);
        }
        recoveredActions = true;
      } catch (error) {
        actionRecoveryFailed = true;
        deps.fanout.patchStatus({ events: undefined });
        console.error(
          "[hub] pending deletion completion failed; archive mutations disabled:",
          error,
        );
      }
    }
    return next();
  });

  // Record every AUTHENTICATED /api/* request that identifies its machine (this
  // runs after the auth guard, so only valid clients enter the roster). A
  // fleet client is defined by its x-maxprice-machine id; a header-less request —
  // the operator console's own loopback calls, or an ad-hoc curl — is
  // authenticated but is NOT a fleet member, so it never enters the roster. The
  // x-maxprice-hostname label and the socket IP are best-effort. ADR-0036.
  app.use("/api/*", async (c, next) => {
    const machineId = c.req.header("x-maxprice-machine");
    if (machineId) {
      const hostname = c.req.header("x-maxprice-hostname") ?? null;
      registry.recordRequest(machineId, hostname, socketPeerAddress(c));
      // Implicit directory registration (ADR-0041): any authenticated contact
      // from an unknown machine writes an entry — name frozen at first sight.
      // Only a NEW registration pokes (the directory is otherwise unchanged).
      if (deps.machineDirectory?.ensureRegistered(machineId, hostname) === true) {
        deps.fanout.emitMachinesPoke();
      }
    }
    return next();
  });

  app.onError((err, c) => {
    console.error("[hub] route error:", err);
    const body: ErrorResponse = { error: "internal" };
    return c.json(body, 500);
  });

  app.get("/api/status", (c) => c.json(deps.fanout.getStatus()));

  // Connected-clients roster (ADR-0036) — bearer-gated like every /api/*. live
  // first, then most-recently-seen (the registry sorts; the console re-sorts).
  app.get("/api/clients", (c) => {
    const body: HubClientsResponse = { clients: registry.list() };
    return c.json(body);
  });

  // Set / clear the hub password (ADR-0037). Gated like every /api/* route: on
  // an open hub anyone who can reach it can set a password (tailnet-trust, the
  // same as every other write); on a protected hub the current password or the
  // operator secret is required. The console is the intended writer; the value
  // is write-only — status only ever reports passwordProtected.
  app.post("/api/password", async (c) => {
    const raw: unknown = await c.req.json().catch(() => null);
    const parsed = hubPasswordSetRequestSchema.safeParse(raw);
    if (!parsed.success) {
      const body: ErrorResponse = { error: "invalid password payload" };
      return c.json(body, 400);
    }
    await deps.setPassword(parsed.data.password);
    return c.json({ ok: true } satisfies CredentialAck);
  });

  // Backfill: every sample strictly after `since` (capturedAt), ascending;
  // with no `since`, the whole history (a cursorless sample exchange, ADR-0139 §8).
  // The store keeps its array sorted, so this is a filter, not a sort.
  app.get("/api/samples", (c) => {
    const since = c.req.query("since");
    if (since !== undefined && Number.isNaN(Date.parse(since))) {
      const body: ErrorResponse = { error: `invalid since (expected ISO timestamp): ${since}` };
      return c.json(body, 400);
    }
    const all = deps.samples();
    // capturedAt is canonical ISO-8601 UTC and the store keeps the array sorted
    // by it, so a lexicographic compare is order-equivalent to a numeric one —
    // without re-parsing every sample on each backfill. But `since` may arrive
    // in a non-canonical-but-valid form (an offset like 22:00+02:00 == 20:00Z),
    // which would compare WRONG lexicographically, so canonicalize it to the
    // same toISOString() shape first (a no-op for already-canonical input) (F15).
    const canonical = since === undefined ? undefined : new Date(since).toISOString();
    // The store's own array, never copied: `c.json` only serializes it.
    const body: HubSamplesResponse = {
      samples:
        canonical === undefined
          ? (all as HistorySample[])
          : all.filter((s) => s.capturedAt > canonical),
    };
    return c.json(body);
  });

  // Push-up merge (ADR-0035 M2): the client's half of the two-way sync, and
  // of its cursorless sample exchange (ADR-0139 §8). The store keys a sample
  // by (accountUuid, organizationUuid, capturedAt), a stamped copy superseding
  // a less-stamped one, so replays and overlaps are harmless; a copy that gives
  // a held sample its Account moves `samplesStampedAt` (createMergeSamples).
  // Deliberately NOT fanned out to live SSE clients: pushed batches are
  // historical (each machine's own fallback samples cover the same wall-clock
  // period its peers covered for themselves), and a large seed push would blow
  // the SSE write-chain bound. Other replicas converge on coverage, not on
  // byte-identical sample sets.
  app.post("/api/samples", async (c) => {
    const raw: unknown = await c.req.json().catch(() => null);
    const parsed = hubSamplesPushRequestSchema.safeParse(raw);
    if (!parsed.success) {
      const body: ErrorResponse = { error: "invalid samples payload" };
      return c.json(body, 400);
    }
    const body: HubSamplesPushResponse = { added: deps.mergeSamples(parsed.data.samples) };
    return c.json(body);
  });

  // A client's ChatGPT readings (ADR-0155 §5, #831): its homes' logins and
  // the Memberships it read, replacing its last report. Attributed by
  // x-maxprice-machine, as an event push is: its homes count while that
  // machine holds a live stream.
  const chatgpt = deps.chatgpt;
  if (chatgpt !== undefined) {
    app.post(HUB_CHATGPT_REPORT_PATH, async (c) => {
      const machineId = c.req.header("x-maxprice-machine");
      if (machineId === undefined || machineId === "") {
        const body: ErrorResponse = { error: "missing x-maxprice-machine header" };
        return c.json(body, 400);
      }
      const parsed = hubChatgptReportSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        const body: ErrorResponse = { error: "invalid ChatGPT report" };
        return c.json(body, 400);
      }
      chatgpt.report(machineId, parsed.data);
      return c.json({ ok: true } satisfies CredentialAck);
    });
  }

  // Fleet event sync (ADR-0041, M4): push/pull against the hub's archive of
  // record. Both routes exist only when serve() supplied the store — a
  // pre-event-sync-shaped hub (tests, degrade probes) 404s them.
  const fleetEvents = deps.fleetEvents;
  if (fleetEvents !== undefined) {
    // Push: ≤1000 NATIVE rows in; the hub mints seq + machineId at the accept
    // point (a client structurally cannot mis-attribute rows), acks only
    // after fsync (the store's contract), losers stamped with the incumbent's
    // seq. The status patch + SSE poke fire post-flush and only when the
    // store actually grew (mirrors mergeSamples' added>0 gate).
    app.post("/api/events", async (c) => {
      if (!eventsUsable()) return c.json(ARCHIVE_UNAVAILABLE, 503);
      const machineId = c.req.header("x-maxprice-machine");
      if (machineId === undefined || machineId === "") {
        const body: ErrorResponse = {
          error: "missing x-maxprice-machine header (the hub mints machineId from it)",
        };
        return c.json(body, 400);
      }
      const raw: unknown = await c.req.json().catch(() => null);
      const parsed = hubEventsPushRequestSchema.safeParse(raw);
      if (!parsed.success) {
        const body: ErrorResponse = { error: "invalid events payload" };
        return c.json(body, 400);
      }
      let ack;
      try {
        ack = await fleetEvents.push(parsed.data.events, machineId, parsed.data);
      } catch (error) {
        if (error instanceof FleetUploadConflict) return c.json({ error: error.message }, 409);
        throw error;
      }
      // Any successful ack proves this machine is sharing — losers included.
      // Of Claude usage, that is: the console's machine row, beside a Claude
      // event count, stays Claude's (ADR-0155 §7), so a push of Codex rows
      // alone leaves it as it was. An empty push stamps it as it always did.
      const events = parsed.data.events;
      if (events.length === 0 || events.some((row) => row.provider === undefined)) {
        lastPushByMachine.set(machineId, nowIso());
      }
      if (ack.added > 0) {
        deps.fanout.patchStatus({ events: fleetEventsStatus(fleetEvents) });
        deps.fanout.emitEventsPoke(fleetEvents.durableSeq());
        deps.onEventsAccepted?.();
      }
      return c.json(ack satisfies HubEventsPushResponse);
    });

    // Pull: one cursor-paged loop client-side — seq-ascending rows strictly
    // after `since`, up to the DURABLE watermark only, `limit` clamped.
    // Completion names a fixed change boundary; the epoch rides every envelope (the resync
    // sentinel).
    app.get("/api/events", (c) => {
      if (!eventsUsable()) return c.json(ARCHIVE_UNAVAILABLE, 503);
      const since = Number(c.req.query("since") ?? 0);
      const limit = Number(c.req.query("limit") ?? 100);
      const through = c.req.query("through");
      if (
        !Number.isSafeInteger(since) ||
        since < 0 ||
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        (through !== undefined && (!Number.isSafeInteger(Number(through)) || Number(through) < 0))
      )
        return c.json({ error: "invalid change cursor or limit" }, 400);
      if (c.req.query("epoch") !== fleetEvents.epoch())
        return c.json({ error: "archive changed" }, 410);
      try {
        return eventDownloadResponse(
          fleetEvents.changes(
            since,
            Math.min(limit, 100),
            through === undefined ? undefined : Number(through),
          ),
          c.req.header("accept-encoding"),
        );
      } catch (error) {
        if (error instanceof FleetRecoveryRequired) return c.json({ error: error.message }, 410);
        throw error;
      }
    });
    app.get("/api/events/snapshot", (c) => {
      if (!eventsUsable()) return c.json(ARCHIVE_UNAVAILABLE, 503);
      const offset = Number(c.req.query("offset") ?? 0);
      const limit = Number(c.req.query("limit") ?? EVENT_PULL_LIMIT_MAX);
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1)
        return c.json({ error: "invalid snapshot offset or limit" }, 400);
      try {
        return eventDownloadResponse(
          fleetEvents.snapshotPage(
            c.req.query("snapshot"),
            offset,
            Math.min(limit, EVENT_PULL_LIMIT_MAX),
          ),
          c.req.header("accept-encoding"),
        );
      } catch (error) {
        if (error instanceof FleetRecoveryRequired) return c.json({ error: error.message }, 410);
        throw error;
      }
    });

    // Client-initiated forgetting (ADR-0063): a machine drops its OWN rows for
    // sessions its local corpus no longer backs. The first archive mutation not
    // driven by the operator — deliberately here, beside push and pull, rather
    // than among the operator-token console routes under /api/machines.
    // Deliberately NOT gated on machineDirectory: forget mutates no directory
    // state, and a hub whose directory file failed to load should not 404 it.
    app.post("/api/events/forget", async (c) => {
      // (1) 503 before ANY work — rewrite() writes RAM's survivors over the log,
      //     so forgetting against a store that failed to load would truncate it.
      //     Identical hazard to DELETE /api/machines/:id and POST /api/store/compact.
      if (!eventsUsable()) return c.json(ARCHIVE_UNAVAILABLE, 503);
      // (2) attribution — mirrors POST /api/events. No directory-membership
      //     check: the recordRequest middleware implicitly registers any
      //     authenticated contact, so the caller is in the directory by
      //     construction (the purge's 404 exists because ITS :id is an
      //     arbitrary operator-supplied id, not a connection property).
      const machineId = c.req.header("x-maxprice-machine");
      if (machineId === undefined || machineId === "") {
        const body: ErrorResponse = {
          error: "missing x-maxprice-machine header (forget is scoped to the caller)",
        };
        return c.json(body, 400);
      }
      // (3) body. Over-cap is a schema failure ⇒ 400 with nothing rewritten,
      //     never a truncation of the caller's intent.
      const raw: unknown = await c.req.json().catch(() => null);
      const parsed = hubEventsForgetRequestSchema.safeParse(raw);
      if (!parsed.success) {
        const body: ErrorResponse = { error: "invalid forget payload" };
        return c.json(body, 400);
      }
      if (parsed.data.epoch !== fleetEvents.epoch())
        return c.json({ error: "archive changed; renew the deletion action" }, 409);
      // Pairs named whole, and the rows named by dedup key (#777, ADR-0149
      // §3). A named row goes whichever of the caller's pairs the Hub holds
      // it under: the Hub keeps one row per key, and a resumed session's
      // copy may have reached it under the original's pair.
      // Both are keyed with their Provider (ADR-0155 §13): a ref with none is
      // a Claude pair or row, so a Claude pair's forget never takes a Codex
      // row with the same project and session, nor a Codex ref a Claude row.
      const whole = new Set<string>();
      const rowKeys = new Set<string>();
      for (const s of parsed.data.sessions) {
        if (s.rows === undefined) whole.add(sessionPairKey(s.projectSlug, s.sessionId, s.provider));
        else
          for (const row of s.rows)
            rowKeys.add(fleetDedupKey(row.messageId, row.requestId, row.provider));
      }
      // A body naming whole pairs only keeps the scope it always had, so a
      // retried operation a Hub before `rows` recorded still matches it. A
      // Claude pair's key is what it always was; only a pair with a Provider
      // adds one.
      const pairs = [...whole].sort();
      const scope = JSON.stringify(
        rowKeys.size === 0 ? [machineId, pairs] : [machineId, pairs, [...rowKeys].sort()],
      );
      const matches = (row: FleetEvent): boolean =>
        row.machineId === machineId &&
        (whole.has(sessionPairKey(row.projectSlug, row.sessionId, row.provider)) ||
          rowKeys.has(fleetRowKey(row)));
      let receipt;
      try {
        receipt = await fleetEvents.remove(parsed.data.operationId, scope, matches);
      } catch (error) {
        if (!(error instanceof FleetUploadConflict)) throw error;
        // A Hub before `rows` recorded this operation as a whole-pair forget of
        // every pair the body names, and its response was lost before this
        // Hub replaced it: answer with that receipt, as any retry is answered.
        const legacy = JSON.stringify([
          machineId,
          [
            ...new Set(parsed.data.sessions.map((s) => sessionPairKey(s.projectSlug, s.sessionId))),
          ].sort(),
        ]);
        if (rowKeys.size === 0 || legacy === scope) return c.json({ error: error.message }, 409);
        try {
          receipt = await fleetEvents.remove(parsed.data.operationId, legacy, matches);
        } catch (legacyError) {
          if (legacyError instanceof FleetUploadConflict)
            return c.json({ error: legacyError.message }, 409);
          throw legacyError;
        }
      }
      fleetEvents.completeOperation(parsed.data.operationId);
      if (receipt.removed > 0) {
        deps.fanout.patchStatus({ events: fleetEventsStatus(fleetEvents) });
        deps.fanout.emitEventsPoke(fleetEvents.durableSeq());
      }
      return c.json(receipt satisfies HubEventsForgetResponse);
    });
  }

  // Machine directory (ADR-0041, M4): the fleet roster of record. Mounted only
  // when serve() supplied the directory — a pre-event-sync-shaped hub (tests,
  // degrade probes) 404s these, and implicit registration is likewise off.
  const machineDirectory = deps.machineDirectory;
  if (machineDirectory !== undefined) {
    // The directory view, joined (M7): directory ∪ roster (live/lastSeenAt) ∪
    // store aggregates (eventCount/lastEventAt) ∪ lastPushAt. One row per
    // directory entry; every join field is .optional() on hubMachineSchema so
    // an M4/M5 consumer parses unchanged. fleetEvents.all() returns internal
    // refs — read-only here, never mutated.
    //
    // The per-machine stats map is an O(archive) scan, and this route is hit
    // every 5s by the console AND by every sidecar on each hub:machines poke, so
    // memoize it (Finding #7) keyed on `${epoch}:${durableSeq}`. durableSeq
    // ALONE was wrong: it only moves when the TAIL changes, so any rewrite that
    // drops older rows and leaves the max-seq row standing served stale
    // eventCounts — the shipped purge whenever the purged machine was not the
    // latest pusher, and every ADR-0063 forget by a machine that is not (a
    // forget targets rows old enough to have lost their transcripts, so this is
    // the COMMON case, not the rare one). The composite key is correct for all
    // three mutations: a forget or purge that removes rows appends a deletion
    // change, which advances durableSeq and the Deletion generation but never
    // the epoch (bust); compact preserves epoch AND durableSeq and genuinely
    // leaves live rows untouched (valid). Only an archive's creation or a
    // restore changes the epoch (ADR-0130).
    // lastPushAt is joined LIVE below and is never part of this cached map.
    // The stats count a machine's Claude rows alone (ADR-0155 §7): the hub
    // tray app's Machines card reads them (a client's copy of the directory
    // keeps none of them, #848), and counts Claude's alone (Map 11 drew
    // ChatGPT's Accounts and logins, #801, not its rows per machine), so a
    // peer's Codex rows move neither its count nor its last event. Residual: in a fleet holding
    // Codex rows, a purge's confirmation counts the machine's Claude rows
    // while the purge removes its Codex rows too; it heals when the Machines
    // card counts ChatGPT's rows.
    let statsMemo: {
      key: string;
      stats: Map<string, { count: number; lastEventAt: string }>;
    } | null = null;
    app.get("/api/machines", (c) => {
      const roster = new Map(registry.list().map((r) => [r.machineId, r]));
      let stats = new Map<string, { count: number; lastEventAt: string }>();
      if (fleetEvents !== undefined) {
        const key = `${fleetEvents.epoch()}:${fleetEvents.durableSeq()}`;
        if (statsMemo === null || statsMemo.key !== key) {
          const rebuilt = new Map<string, { count: number; lastEventAt: string }>();
          for (const row of fleetEvents.all()) {
            if (row.provider !== undefined) continue;
            const s = rebuilt.get(row.machineId);
            if (s === undefined)
              rebuilt.set(row.machineId, { count: 1, lastEventAt: row.timestamp });
            else {
              s.count += 1;
              if (row.timestamp > s.lastEventAt) s.lastEventAt = row.timestamp;
            }
          }
          statsMemo = { key, stats: rebuilt };
        }
        stats = statsMemo.stats;
      }
      const body: HubMachinesResponse = {
        machines: machineDirectory.list().map((m) => {
          const r = roster.get(m.machineId);
          const s = stats.get(m.machineId);
          return {
            ...m,
            live: r?.live ?? false,
            lastSeenAt: r?.lastSeenAt ?? null,
            eventCount: s?.count ?? 0,
            lastEventAt: s?.lastEventAt ?? null,
            lastPushAt: lastPushByMachine.get(m.machineId) ?? null,
          };
        }),
      };
      return c.json(body);
    });

    // Self-update (ADR-0041, #261 item 2, ADR-0139 §6): a machine updates
    // only ITSELF — its name and its published Home memberships — and the hub
    // enforces :id = the connection's x-maxprice-machine (console rename-any
    // is M7's POST /api/machines/:id/name). Name uniqueness is write-time and
    // case-insensitive → 409 pinned envelope on collision, and a colliding
    // body applies nothing. The Home is stored verbatim and read only to list
    // its Account (ADR-0139 §2); an unchanged Home writes nothing and pokes no
    // one, because every client re-publishes on every connect. Not gated on
    // archive health: this is directory metadata a machine writes about
    // itself.
    app.put("/api/machines/:id", async (c) => {
      const machineId = c.req.header("x-maxprice-machine");
      const id = c.req.param("id");
      if (machineId === undefined || machineId === "" || machineId !== id) {
        const body: ErrorResponse = { error: "forbidden: not this connection's machine" };
        return c.json(body, 403);
      }
      const parsed = hubMachineSelfUpdateRequestSchema.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!parsed.success) {
        const body: ErrorResponse = { error: "invalid self-update payload" };
        return c.json(body, 400);
      }
      const { name: rawName, homeMemberships } = parsed.data;
      let changed = false;
      if (rawName !== undefined) {
        // Trim + empty/63-char ceiling via the shared helper (cleanHostname's
        // registration cap) — one source of truth with the console rename
        // POST. The wire schema stays a locked z.string().min(1); the ceiling
        // lives here.
        const name = cleanRenameName(rawName);
        if (name === null) {
          const body: ErrorResponse = { error: "invalid rename payload" };
          return c.json(body, 400);
        }
        const result = machineDirectory.rename(id, name);
        if (result === "collision") {
          const body: ErrorResponse = { error: `name already in use: ${name}` };
          return c.json(body, 409);
        }
        if (result === "unknown") {
          // Defensive — the registration middleware enrolled this machine on
          // this very request, so this is unreachable in practice.
          const body: ErrorResponse = { error: "unknown machine" };
          return c.json(body, 404);
        }
        changed = true;
      }
      if (homeMemberships !== undefined) {
        const result = machineDirectory.setHome(id, homeMemberships);
        if (result === "unknown") {
          // Defensive, as above.
          const body: ErrorResponse = { error: "unknown machine" };
          return c.json(body, 404);
        }
        if (result === "invalid") {
          // Defensive too: the body schema carries the directory's own field,
          // so a value it refuses never gets here. A name applied above still
          // pokes.
          if (changed) deps.fanout.emitMachinesPoke();
          const body: ErrorResponse = { error: "invalid self-update payload" };
          return c.json(body, 400);
        }
        if (result === "ok") {
          changed = true;
          deps.onAccountNamesChanged?.();
        }
      }
      if (changed) deps.fanout.emitMachinesPoke();
      return c.json({ ok: true } satisfies CredentialAck);
    });

    // Console rename (M7): rename ANY machine — the operator surface (the PUT
    // above stays the client SELF-update). Same validation ceiling.
    //
    // The M7 OPERATOR mutations below (rename, merge, and the purge/compact in
    // the next block) all 503 while the archive is unusable (F3): the console's
    // Machines card is a directory ∪ ARCHIVE join, so with no archive loaded the
    // operator would be acting on rows whose event counts all read zero. The M4
    // client self-update PUT above is deliberately NOT gated — it is directory
    // metadata a machine writes about itself, with no archive in the loop.
    app.post("/api/machines/:id/name", async (c) => {
      if (!eventsUsable()) return c.json(ARCHIVE_UNAVAILABLE, 503);
      const id = c.req.param("id");
      const name = parseRenameName(await c.req.json().catch(() => null));
      if (name === null) {
        const body: ErrorResponse = { error: "invalid rename payload" };
        return c.json(body, 400);
      }
      const result = machineDirectory.rename(id, name);
      if (result === "collision") {
        // Report the EXISTING conflicting name (the one actually in use), not
        // the submitted casing — uniqueness is case-insensitive, so a "STUDIO"
        // that clashes with "studio" should name "studio".
        const inUse =
          machineDirectory
            .list()
            .find((m) => m.machineId !== id && m.name.toLowerCase() === name.toLowerCase())?.name ??
          name;
        const body: ErrorResponse = { error: `name already in use: ${inUse}` };
        return c.json(body, 409);
      }
      if (result === "unknown") {
        const body: ErrorResponse = { error: "unknown machine" };
        return c.json(body, 404);
      }
      deps.fanout.emitMachinesPoke();
      return c.json({ ok: true } satisfies CredentialAck);
    });

    // Console merge (M7): mark :id an alias of `into` — metadata only, no event
    // is ever rewritten; resolution is transitive and renderer-side.
    app.post("/api/machines/:id/merge", async (c) => {
      if (!eventsUsable()) return c.json(ARCHIVE_UNAVAILABLE, 503);
      const id = c.req.param("id");
      const raw: unknown = await c.req.json().catch(() => null);
      const parsed = hubMachineMergeRequestSchema.safeParse(raw);
      if (!parsed.success) {
        const body: ErrorResponse = { error: "invalid merge payload" };
        return c.json(body, 400);
      }
      const result = machineDirectory.merge(id, parsed.data.into);
      if (result === "unknown-source" || result === "unknown-target") {
        const body: ErrorResponse = {
          error: `unknown machine: ${result === "unknown-source" ? id : parsed.data.into}`,
        };
        return c.json(body, 404);
      }
      if (result === "self") {
        const body: ErrorResponse = { error: "cannot merge a machine into itself" };
        return c.json(body, 400);
      }
      if (result === "cycle") {
        const body: ErrorResponse = { error: "merge would create an alias cycle" };
        return c.json(body, 409);
      }
      deps.fanout.emitMachinesPoke();
      return c.json({ ok: true } satisfies CredentialAck);
    });
  }

  // Identity directory (ADR-0062 §4): additive under protocol v1 — clients
  // 404-probe. GET returns the fleet union; POST accepts a machine's OWN rows
  // and assertions (attribution comes from the header, exactly like the events
  // push).
  const identityDirectory = deps.identityDirectory;
  if (identityDirectory !== undefined) {
    app.get(PROJECT_IDENTITY_PATH, (c) => {
      const body: HubProjectIdentityResponse = {
        rows: identityDirectory.list(),
        assertions: identityDirectory.listAssertions(),
      };
      return c.json(body);
    });

    app.post(PROJECT_IDENTITY_PATH, async (c) => {
      const machineId = c.req.header("x-maxprice-machine");
      if (machineId === undefined || machineId === "") {
        const body: ErrorResponse = {
          error: "missing x-maxprice-machine header (identity rows are attributed to the caller)",
        };
        return c.json(body, 400);
      }
      const raw: unknown = await c.req.json().catch(() => null);
      const parsed = hubProjectIdentityPushRequestSchema.safeParse(raw);
      if (!parsed.success) {
        const body: ErrorResponse = { error: "invalid identity payload" };
        return c.json(body, 400);
      }
      // Rows of machine M are authored only by M — foreign rows are dropped, not
      // an error (a client legitimately holds mirrored rows it must never push).
      const own = parsed.data.rows.filter((r) => r.machineId === machineId);
      const ownAssertions = parsed.data.assertions.filter(
        (assertion) => assertion.authorMachineId === machineId,
      );
      identityDirectory.upsert(own);
      identityDirectory.upsertAssertions(ownAssertions);
      return c.json({ merged: own.length + ownAssertions.length });
    });
  }

  // The Hub's roster as the console reads it (#294): what its key last listed,
  // then the Organizations only the directory names, each with its label and
  // Limits answer (organization-rows.ts). Mounted with or without a directory:
  // without one, nothing is renamed.
  const organizationRoster = deps.organizationRoster ?? (() => []);
  // Every ChatGPT workspace the Hub knows: the status's and its files' (#801).
  const knownWorkspaces = (): Set<string> => {
    const ids = new Set(deps.knownWorkspaces?.() ?? []);
    for (const account of hubOpenaiAccounts(deps.fanout.getStatus().accounts)) {
      for (const m of account.memberships) ids.add(m.organizationUuid);
    }
    return ids;
  };
  // A workspace's label is a Label directory entry like an Organization's
  // (ADR-0169 §1), but never an Organization row: a directory-only row the
  // Hub knows for a workspace is left out (#801).
  app.get(HUB_ORGANIZATIONS_PATH, (c) => {
    const workspaces = knownWorkspaces();
    const body: HubOrganizationsResponse = {
      organizations: hubOrganizationRows(
        organizationRoster(),
        deps.labelDirectory?.labels().organizations ?? {},
        LEGACY_KEY,
      ).filter((row) => row.listedBy.length > 0 || !workspaces.has(row.uuid)),
    };
    return c.json(body);
  });

  // Label directory (#288, ADR-0105 §8, ADR-0139 §7): the fleet's union of
  // Organization and Account labels, newest `editedAt` winning. Only a write
  // that changed the union pokes hub:labels, so a push of what is already held
  // echoes nowhere. An edit that would take the union of both maps past
  // LABEL_DIRECTORY_MAX is refused whole (409), so every answer fits the
  // wire's cap. Needs no machine header and no archive: labels are
  // user-authored presentation, fleet-wide whenever a Hub is configured.
  const labelDirectory = deps.labelDirectory;
  if (labelDirectory !== undefined) {
    const directoryBody = (): HubLabelDirectory => labelDirectory.labels();
    // The store restored the previous union before throwing.
    const writeFailed = (c: Context, error: unknown) => {
      console.error("[hub] label directory write failed:", error);
      const body: ErrorResponse = { error: "label directory write failed" };
      return c.json(body, 500);
    };
    // The edit would take the union past LABEL_DIRECTORY_MAX: refused whole,
    // nothing written, no poke.
    const directoryFull = (c: Context) => {
      const body: ErrorResponse = { error: LABEL_DIRECTORY_FULL };
      return c.json(body, 409);
    };
    // A write that changed the union: every client pulls, and the status
    // lists any Account a new account entry names (ADR-0139 §2).
    const changed = () => {
      deps.fanout.emitLabelsPoke();
      deps.onAccountNamesChanged?.();
    };
    // A rename body, parsed by its kind's shared schema (the sidecar's
    // matching route parses the same one), then trimmed and checked by the
    // shared label rules (checkedLabel), or the 400 that refuses it.
    const renameLabel = async (
      c: Context,
      what: "organization" | "account",
    ): Promise<{ label: string | null } | Response> => {
      const schema =
        what === "organization" ? organizationRenameRequestSchema : accountLabelRequestSchema;
      const parsed = schema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        const body: ErrorResponse = {
          error: `invalid ${what} rename`,
          issues: parsed.error.issues.map(({ code, path, message }) => ({ code, path, message })),
        };
        return c.json(body, 400);
      }
      if (parsed.data.label === null) return { label: null };
      const checked = checkedLabel(parsed.data.label);
      if ("error" in checked) {
        const body: ErrorResponse = { error: checked.error };
        return c.json(body, checked.status);
      }
      return checked;
    };
    // The rename itself, by the rules `maxprice-hub label`'s offline edit
    // shares (label-rename.ts): known, unique, within the cap.
    const rename = (c: Context, target: LabelTarget, label: string | null) => {
      let result: ReturnType<typeof applyLabelRename>;
      try {
        result = applyLabelRename(labelDirectory, target, label);
      } catch (error) {
        return writeFailed(c, error);
      }
      if (typeof result !== "string") {
        const body: ErrorResponse = { error: result.error };
        return c.json(body, result.status);
      }
      if (result === "ok") changed();
      return c.json(directoryBody());
    };

    app.get(LABEL_DIRECTORY_PATH, (c) => c.json(directoryBody()));

    // A client's push of its whole local maps. The answer is the union after
    // the merge, which the client adopts: push and pull in one round trip.
    app.post(LABEL_DIRECTORY_PATH, async (c) => {
      const parsed = hubLabelDirectorySchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        const body: ErrorResponse = {
          error: "invalid label directory",
          issues: parsed.error.issues.map(({ code, path, message }) => ({ code, path, message })),
        };
        return c.json(body, 400);
      }
      let result: ReturnType<LabelDirectory["merge"]>;
      try {
        result = labelDirectory.merge(parsed.data);
      } catch (error) {
        return writeFailed(c, error);
      }
      if (result === "full") return directoryFull(c);
      if (result === "ok") changed();
      return c.json(directoryBody());
    });

    // The operator's Organization rename (#294's console), with the sidecar's
    // rules and words (ADR-0105 §4). Uniqueness is checked here, on the
    // machine that edits, against every OTHER row GET /api/organizations
    // answers — each roster entry and each live directory label — resolved
    // from its label, else its roster hints, else its short id. A merge never
    // refuses a label. A ChatGPT workspace the Hub knows (`knownWorkspaces`)
    // takes a label in the same map (ADR-0169 §1, #801), unique among the
    // workspaces alone (§6).
    app.put(`${LABEL_DIRECTORY_PATH}/organizations/:uuid`, async (c) => {
      const renamed = await renameLabel(c, "organization");
      if (renamed instanceof Response) return renamed;
      const uuid = c.req.param("uuid");
      return rename(
        c,
        {
          kind: "organizations",
          uuid,
          roster: organizationRoster(),
          workspaces: [...knownWorkspaces()],
        },
        renamed.label,
      );
    });

    // The operator's Account rename (ADR-0136 §7, ADR-0139 §7). The key is an
    // account uuid (`accountUuidSchema`): a Pending key or an address is
    // refused before anything is read, so neither can enter the directory. An
    // Account is known when the status lists it or the directory holds its
    // entry, and its label is unique among the other Accounts' labels as the
    // Hub resolves them (`hubAccountLabel`), case-insensitively.
    app.put(`${LABEL_DIRECTORY_PATH}/accounts/:uuid`, async (c) => {
      const uuid = c.req.param("uuid");
      if (!accountUuidSchema.safeParse(uuid).success) {
        const body: ErrorResponse = { error: "not an account uuid" };
        return c.json(body, 400);
      }
      const renamed = await renameLabel(c, "account");
      if (renamed instanceof Response) return renamed;
      // Claude's Accounts alone: a ChatGPT Account takes no label (ADR-0169 §4).
      const accounts = hubAnthropicAccounts(deps.fanout.getStatus().accounts).flatMap((account) =>
        account.accountUuid === null ? [] : [account.accountUuid],
      );
      return rename(c, { kind: "accounts", uuid, accounts }, renamed.label);
    });
  }

  // Membership assertion directory (#310, ADR-0107 §11, ADR-0139 §7): the
  // fleet's union of Membership assertions, newest `editedAt` winning, the
  // entry whole — the Label directory's mechanics (above) without its
  // operator edit. Only a write that changed the union pokes
  // hub:membership-assertions, so a push of what is already held echoes
  // nowhere; a push that would take the union past
  // MEMBERSHIP_ASSERTION_DIRECTORY_MAX is refused whole (409). Needs no
  // machine header and no archive, and is gated on neither sharing toggle:
  // any machine may assert any session, fleet-wide whenever a Hub is
  // configured.
  const membershipAssertionDirectory = deps.membershipAssertionDirectory;
  if (membershipAssertionDirectory !== undefined) {
    const assertionDirectoryBody = (): HubMembershipAssertionDirectory => ({
      assertions: membershipAssertionDirectory.assertions(),
    });

    app.get(MEMBERSHIP_ASSERTION_DIRECTORY_PATH, (c) => c.json(assertionDirectoryBody()));

    // A client's push of its whole local map, answered with the union after
    // the merge, which the client adopts: push and pull in one round trip.
    app.post(MEMBERSHIP_ASSERTION_DIRECTORY_PATH, async (c) => {
      const parsed = hubMembershipAssertionDirectorySchema.safeParse(
        await c.req.json().catch(() => null),
      );
      if (!parsed.success) {
        const body: ErrorResponse = {
          error: "invalid membership assertion directory",
          issues: parsed.error.issues.map(({ code, path, message }) => ({ code, path, message })),
        };
        return c.json(body, 400);
      }
      let result: ReturnType<MembershipAssertionDirectory["merge"]>;
      try {
        result = membershipAssertionDirectory.merge(parsed.data.assertions);
      } catch (error) {
        // The store kept the previous union.
        console.error("[hub] membership assertion directory write failed:", error);
        const body: ErrorResponse = { error: "membership assertion directory write failed" };
        return c.json(body, 500);
      }
      if (result === "full") {
        const body: ErrorResponse = { error: "membership assertion directory is full" };
        return c.json(body, 409);
      }
      if (result === "ok") deps.fanout.emitMembershipAssertionsPoke();
      return c.json(assertionDirectoryBody());
    });
  }

  // Operator deletion commits exact keys plus a durable action receipt.
  // Directory cleanup finishes that receipt; compaction preserves replay history.
  if (fleetEvents !== undefined && machineDirectory !== undefined) {
    app.delete("/api/machines/:id", async (c) => {
      // 503 before ANY work (F3): rewrite() writes RAM's survivors over the log,
      // so a purge against a store that failed to load would truncate it.
      if (!eventsUsable()) return c.json(ARCHIVE_UNAVAILABLE, 503);
      const id = c.req.param("id");
      const parsed = hubPurgeRequestSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: "invalid purge operation" }, 400);
      const operationId = parsed.data.operationId;
      const scope = `machine:${id}`;
      if (!fleetEvents.hasOperation(operationId) && !machineDirectory.has(id))
        return c.json({ error: "unknown machine" }, 404);
      if (identityDegraded())
        return c.json({ error: "identity directory unavailable; purge is incomplete" }, 503);
      try {
        await fleetEvents.remove(operationId, scope, (row) => row.machineId === id);
      } catch (error) {
        if (error instanceof FleetUploadConflict) return c.json({ error: error.message }, 409);
        throw error;
      }
      if (!fleetEvents.operationComplete(operationId)) {
        identityDirectory?.removeMachine(id);
        if (machineDirectory.has(id)) machineDirectory.remove(id);
        fleetEvents.completeOperation(operationId);
      }
      deps.fanout.emitEventsPoke(fleetEvents.durableSeq());
      deps.fanout.patchStatus({ events: fleetEventsStatus(fleetEvents) });
      deps.fanout.emitMachinesPoke();
      // The purged machine's published Home names its Account no longer.
      deps.onAccountNamesChanged?.();
      return c.json({ ok: true } satisfies CredentialAck);
    });

    app.post("/api/store/compact", async (c) => {
      // Same truncation hazard as the purge above — refuse before rewriting.
      if (!eventsUsable()) return c.json(ARCHIVE_UNAVAILABLE, 503);
      const result = await fleetEvents.compact();
      deps.fanout.patchStatus({ events: fleetEventsStatus(fleetEvents) });
      return c.json({ freedBytes: result.freedBytes });
    });
  }

  // Key custody (ADR-0035, ADR-0126 §4, ADR-0139 §4): one key per Account.
  // The Hub reads the key's `/api/account` to learn its Account (dropping
  // the email), persists it under that uuid (on Linux the data dir's
  // secrets.json, elsewhere the OS keychain), then arms the poller. Every
  // push — the console's, the terminal's, or a client's heal — re-lists the
  // Organizations the key can see and polls them before the ack, for a fast
  // first sample (#283): nothing in the body decides what the Hub polls.
  // Write-only: the hub never serves a key back out. There is no clear-all
  // route: a key is removed by its Account, or the legacy one by name.
  const keys = deps.keys;
  if (keys !== undefined) {
    app.post(HUB_CREDENTIALS_PATH, async (c) => {
      // Strict (ADR-0104): the key alone. A body carrying `orgId`, a null
      // (v6's clear) or anything unparseable is a 400, and nothing changes.
      const parsed = usageCredentialSchema.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) {
        const body: ErrorResponse = { error: "invalid credential" };
        return c.json(body, 400);
      }
      const { sessionKey } = parsed.data;
      // Claude Code's OAuth token is named, never sent to claude.ai
      // (ADR-0126 §6).
      if (isClaudeCodeToken(sessionKey)) {
        const body: ErrorResponse = { error: CLAUDE_CODE_TOKEN_REFUSAL };
        return c.json(body, 400);
      }
      // Provenance (ADR-0036, overview §8): WHO set/healed the key. The
      // console's and the terminal's POST carry no machine header ⇒ "local"; a
      // sidecar auto-heal POST carries its machineId ⇒ that machine is the
      // healer. An empty header names no machine, as the client registry
      // reads it, and secrets.json refuses an empty source.
      const source = c.req.header("x-maxprice-machine") || "local";
      const result = await keys.add(sessionKey, source);
      if (!result.ok) {
        // `/api/account` refused the key, or claude.ai did not answer:
        // nothing was stored. Every surface that checks a key says the same.
        const body: ErrorResponse = { error: sessionKeyListingFailure(result.kind) };
        return c.json(body, result.kind === "expired" ? 400 : 503);
      }
      return c.json({ ok: true, accountUuid: result.accountUuid } satisfies HubCredentialAck);
    });

    // The legacy key (ADR-0139 §3), which has no Account to record a removal
    // time for: its entry simply goes. Before the uuid route, which would
    // otherwise read "legacy" as an Account.
    app.delete(`${HUB_CREDENTIALS_PATH}/${HUB_LEGACY_CREDENTIAL}`, async (c) => {
      if (!(await keys.removeLegacy())) {
        const body: ErrorResponse = { error: "no legacy session key" };
        return c.json(body, 404);
      }
      return c.json({ ok: true });
    });

    // One Account's key (ADR-0139 §4, §5): removed, its removal time
    // recorded, and its entry kept, `disconnected`.
    app.delete(`${HUB_CREDENTIALS_PATH}/:accountUuid`, async (c) => {
      const accountUuid = c.req.param("accountUuid");
      if (!isAccountUuid(accountUuid)) {
        const body: ErrorResponse = { error: "invalid account" };
        return c.json(body, 400);
      }
      if (!(await keys.remove(accountUuid))) {
        const body: ErrorResponse = { error: "no session key for that account" };
        return c.json(body, 404);
      }
      return c.json({ ok: true });
    });
  }

  // Gateways (ADR-0141 §7, §9), inside v7 with no bump. Connect is
  // write-only: the management key goes into the key store and never comes
  // back in any answer, status or line. A Connect whose check fails answers
  // 200 with `{ ok: false, failure }` (gatewayConnectResponseSchema): the
  // request was understood and the Gateway answered it so (unreachable,
  // unauthorized, error), and nothing was stored. A body that is not a
  // Connect request is a 400; a store write that fails is the 500 below.
  // Connecting a Gateway the Hub holds replaces its key. There is no
  // operator-only gate: like every write here it passes the password gate,
  // and a Gateway on the Hub is removed only at the Hub (§7) because no client
  // ever calls DELETE.
  const gateways = deps.gateways;
  if (gateways !== undefined) {
    app.post(HUB_GATEWAYS_PATH, async (c) => {
      const parsed = gatewayConnectRequestSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        // No issue list: an issue could echo part of the key.
        const body: ErrorResponse = { error: "invalid Gateway connect request" };
        return c.json(body, 400);
      }
      const body: GatewayConnectResponse = await gateways.connect(parsed.data);
      return c.json(body);
    });

    app.delete(`${HUB_GATEWAYS_PATH}/:id`, async (c) => {
      const id = c.req.param("id");
      if (!gatewayIdSchema.safeParse(id).success || !(await gateways.remove(id))) {
        const body: ErrorResponse = { error: "unknown Gateway" };
        return c.json(body, 404);
      }
      return c.json({ ok: true } satisfies CredentialAck);
    });

    // The 7-day feed, oldest first, a page at a time (gateway-records.ts): no
    // `since` from the start; a cursor this Hub cannot place (another epoch,
    // or not a cursor) from the start too, never a 400, so a client whose
    // Hub was reset or replaced simply replays and dedups.
    app.get(HUB_GATEWAY_RECORDS_PATH, (c) => {
      const body: GatewayRecordsFeed = gateways.feed(
        c.req.query(GATEWAY_RECORDS_SINCE_PARAM) ?? null,
      );
      return c.json(body);
    });

    // A client's push-up of records it drained in fallback (§5). The ack
    // names every executionId the client may drop; new records poke
    // hub:gateway-records. A write that fails acks nothing (the 500 below).
    app.post(HUB_GATEWAY_RECORDS_PATH, async (c) => {
      const parsed = gatewayRecordsPushSchema.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) {
        const body: ErrorResponse = { error: "invalid Gateway records push" };
        return c.json(body, 400);
      }
      const body: GatewayRecordsAck = gateways.push(parsed.data.records);
      return c.json(body);
    });
  }

  // Live stream — bounded write-chain SSE pump (shared with the sidecar). For an
  // identified fleet client the subscription lifetime is its "live" window in
  // the roster: markLive on open, markOffline in finally when the socket severs
  // (the recordRequest middleware already created its row before we get here). A
  // header-less subscriber — the operator console's own SSE — is not a fleet
  // member, so it never touches the roster (don't conjure an "unknown" row).
  app.get("/api/stream", (c) => {
    const machineId = c.req.header("x-maxprice-machine");
    return streamSSE(c, async (stream) => {
      if (machineId) {
        registry.markLive(machineId);
        deps.chatgpt?.rosterChanged(machineId);
      }
      try {
        await streamSSEPump(stream, deps.fanout.subscribe, HUB_SSE_EVENT.heartbeat);
      } finally {
        if (machineId) {
          registry.markOffline(machineId);
          deps.chatgpt?.rosterChanged(machineId);
        }
      }
    });
  });

  return app;
}
