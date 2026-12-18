import {
  type AccountEntry,
  ACCOUNTS_PATH,
  accountsResponseSchema,
  ANTHROPIC_PROVIDER,
  buildReportUrl,
  type ChatgptMembershipStatus,
  buildUsageCurrentUrl,
  corpusIsEmpty,
  type DailyResponse,
  dailyResponseSchema,
  isoFromYmd,
  normalize,
  OPENAI_PROVIDER,
  ORGANIZATIONS_PATH,
  type OrganizationEntry,
  organizationLabel,
  organizationLabelMap,
  organizationsResponseSchema,
  popoutQueryInputs,
  type StatusSnapshot,
  statusSnapshotSchema,
  usageCurrentSchema,
} from "@maxprice/shared";
import { connect, type Daemon } from "../daemon-client";
import { EXIT } from "../exit";
import type { Io, Parsed } from "../main";
import type { Env } from "../paths";
import { chatgptRows } from "../render/chatgpt-limits";
import { type LiveReport, renderLive, renderRankedLive } from "../render/live";
import { rankedMembershipRows } from "../render/membership-limits";
import { terminalOutput } from "../render/table";
import {
  parseReportFlags,
  resolveScopeRequest,
  type ScopeRequest,
  waitForUsageHistory,
} from "../report-request";
import { readSettings } from "../settings";

// `maxprice live`: one snapshot of what the tray popout reads, the limits
// first (ADR-0142 §2, §7). It asks the popout's own questions: Today's
// /api/daily under the scope (`popoutQueryInputs`), and, while the Scope's
// multi-Membership set is empty, as on every one-Account install, the Head
// membership's usage current. It prints `Limits · <Organization> (<plan>)`, a
// line per window the plan reports, then Today; under `--json`, the two
// answers verbatim, `{"usage":…,"today":…}`. `--account` and `--org` are its
// only filters, as the popout has no filter rail.
//
// While the Scope holds one or more of the Memberships the Desktop's ranked
// Popout lists (`scopeMembershipSet`: two or more tracked Accounts), it asks
// that Popout's questions instead (#638, #763): every Membership's reading
// off /api/accounts, which the Scope's resolution has read, and Today's
// /api/daily, but no usage current. With two or more it prints a Limits line
// per Membership, most used first, none folded (ADR-0140 §3), then Today;
// with one, the panel above filled from that Membership's own entry, its
// reading, connection and Limits answer, as the Popout's head reads it
// (`popoutSource`'s `membership`), never its Organization's projection,
// which reads the Home Account's. Under `--json` either prints
// `{"accounts":…,"today":…}`.
//
// While settings.json tracks ChatGPT (#829), either form also prints a line
// per Tracked ChatGPT Membership before Today, off the ready status's
// `chatgpt` entries, and its `--json` gains `"chatgpt":[…]`, those entries:
// each Membership's shown reading, its plan's windows and its balance (no
// extra bucket's window and no Credit limit, ADR-0173). A
// Claude-only install asks and prints exactly what it did before.

export const LIVE_HELP_REF = "maxprice live --help";

const READY_POLL_MS = 100;

// The status once the engine's answers are final. Every report route waits
// for the engine's readiness, but `ready` is patched as that settles, so a
// status read just after the reports can still say false; it is read again
// until it says true. Like the scan wait, Ctrl-C ends this wait.
async function readyStatus(daemon: Daemon): Promise<StatusSnapshot> {
  for (;;) {
    const { data } = await daemon.request("/api/status", statusSnapshotSchema);
    if (data.ready) return data;
    await Bun.sleep(READY_POLL_MS);
  }
}

// Today's cost and tokens: the row whose date is today, never merely the
// first, as the popout picks it. The wire `date` is dashed YYYY-MM-DD,
// `todayYmd` dashless.
function todayOf(daily: DailyResponse, todayYmd: string) {
  const row = daily.daily.find((r) => r.date === isoFromYmd(todayYmd));
  return { cost: row?.totalCost ?? 0, tokens: row?.totalTokens ?? 0 };
}

// The roster the ChatGPT rows are named over: the Scope's when it read one,
// else read here, but only where a row is named by its workspace.
async function chatgptRoster(
  daemon: Daemon,
  scope: ScopeRequest,
  memberships: readonly ChatgptMembershipStatus[] | undefined,
): Promise<readonly OrganizationEntry[]> {
  if (scope.roster.length > 0 || (memberships?.length ?? 0) < 2) return scope.roster;
  return (await daemon.request(ORGANIZATIONS_PATH, organizationsResponseSchema)).data.organizations;
}

// The Accounts that name the ChatGPT lines (#801, ADR-0169 §5): read only
// while the lines span two or more Accounts, the only time a line names one,
// from the Scope's read when it made one.
async function chatgptAccounts(
  daemon: Daemon,
  scope: ScopeRequest,
  memberships: readonly ChatgptMembershipStatus[] | undefined,
): Promise<readonly AccountEntry[]> {
  if (new Set((memberships ?? []).map((m) => m.accountUuid)).size < 2) return [];
  if (scope.accounts !== null) return scope.accounts.accounts;
  return (await daemon.request(ACCOUNTS_PATH, accountsResponseSchema)).data.accounts;
}

export async function live(
  parsed: Parsed,
  io: Io,
  env: Env = process.env,
  now?: number,
): Promise<number> {
  const flags = parseReportFlags(parsed.values, LIVE_HELP_REF);
  const daemon = await connect({ env, report: true, stderr: io.stderr });
  const settings = readSettings(env);
  const scope = await resolveScopeRequest(flags, daemon, settings);
  await waitForUsageHistory(daemon, io.stderr);
  // Today is the day the requests are asked on; the panel is dated below,
  // once the answers are final, since a report can first wait out the scan.
  const inputs = popoutQueryInputs({
    mode: settings.costMode,
    tz: settings.timezone,
    scope: scope.params,
    now: now ?? Date.now(),
  });
  const todayUrl = buildReportUrl("/api/daily", normalize(inputs.today));
  const display = { tz: settings.timezone, timeFormat: settings.timeFormat };
  // Each Provider's limits print while the flags select it and the Scope's
  // names leave its share standing (#828): Claude's panel, and the ChatGPT
  // lines while ChatGPT is tracked.
  const claudeInScope = scope.shares.includes(ANTHROPIC_PROVIDER);
  const chatgptShown =
    settings.trackedProviders.includes(OPENAI_PROVIDER) && scope.shares.includes(OPENAI_PROVIDER);
  // `--json`'s ChatGPT member, off the ready status, while its lines print.
  const chatgptMember = async (): Promise<string> =>
    chatgptShown ? `,"chatgpt":${JSON.stringify((await readyStatus(daemon)).chatgpt ?? [])}` : "";
  const chatgptLines = async (status: StatusSnapshot, at: number) =>
    chatgptShown
      ? chatgptRows(
          status.chatgpt,
          await chatgptRoster(daemon, scope, status.chatgpt),
          at,
          await chatgptAccounts(daemon, scope, status.chatgpt),
          status.codexKeychain,
        )
      : [];

  if (scope.memberships.length > 0) {
    const today = await daemon.request(todayUrl, dailyResponseSchema);
    if (flags.json) {
      const chatgpt = await chatgptMember();
      io.stdout.write(`{"accounts":${scope.accountsText},"today":${today.text}${chatgpt}}`);
      return EXIT.OK;
    }
    const status = await readyStatus(daemon);
    const at = now ?? Date.now();
    if (scope.memberships.length === 1) {
      // Its reading is fresh while it is Readable, as the Popout's head
      // reads it (`membershipReadability`), whatever the poll last said.
      const row = rankedMembershipRows(
        scope.memberships,
        scope.accounts?.accounts ?? [],
        new Map(),
        at,
      )[0]!;
      const report: LiveReport = {
        noData: corpusIsEmpty(status.ready, status.hasData),
        organization: await organizationOf(daemon, scope, row.organizationUuid),
        reading: row.reading,
        connected: row.state === "readable",
        membership: row.state,
        today: { label: todayLabel(scope), ...todayOf(today.data, inputs.todayYmd) },
        chatgpt: await chatgptLines(status, at),
        now: at,
        display,
      };
      io.stdout.write(renderLive(report, terminalOutput(io.stdout, env)));
      return EXIT.OK;
    }
    io.stdout.write(
      renderRankedLive(
        {
          noData: corpusIsEmpty(status.ready, status.hasData),
          rows: rankedMembershipRows(
            scope.memberships,
            scope.accounts?.accounts ?? [],
            organizationLabelMap(scope.roster),
            at,
          ),
          roster: scope.roster,
          scopeLabel: scope.scopeLabel,
          today: todayOf(today.data, inputs.todayYmd),
          chatgpt: await chatgptLines(status, at),
          now: at,
          display,
        },
        terminalOutput(io.stdout, env),
      ),
    );
    return EXIT.OK;
  }

  // A Scope with no Claude share reads no Claude limit: Today and the
  // ChatGPT lines alone.
  if (!claudeInScope) {
    const today = await daemon.request(todayUrl, dailyResponseSchema);
    if (flags.json) {
      io.stdout.write(`{"today":${today.text}${await chatgptMember()}}`);
      return EXIT.OK;
    }
    const status = await readyStatus(daemon);
    const at = now ?? Date.now();
    const report: LiveReport = {
      noData: corpusIsEmpty(status.ready, status.hasData),
      organization: null,
      reading: null,
      connected: false,
      today: { label: todayLabel(scope), ...todayOf(today.data, inputs.todayYmd) },
      chatgpt: await chatgptLines(status, at),
      now: at,
      display,
      claude: false,
    };
    io.stdout.write(renderLive(report, terminalOutput(io.stdout, env)));
    return EXIT.OK;
  }

  const [today, usage] = await Promise.all([
    daemon.request(todayUrl, dailyResponseSchema),
    daemon.request(buildUsageCurrentUrl("", scope.quotaOrganization), usageCurrentSchema),
  ]);
  if (flags.json) {
    // No one route answers `live`, so its JSON is the two answers it read,
    // each as the daemon sent it, and the ChatGPT entries while tracked.
    const chatgpt = await chatgptMember();
    io.stdout.write(`{"usage":${usage.text},"today":${today.text}${chatgpt}}`);
    return EXIT.OK;
  }

  const status = await readyStatus(daemon);
  const at = now ?? Date.now();
  const report: LiveReport = {
    noData: corpusIsEmpty(status.ready, status.hasData),
    organization:
      scope.quotaOrganization === undefined
        ? null
        : await organizationOf(daemon, scope, scope.quotaOrganization),
    reading: usage.data.sample,
    connected: status.usageConnection === "connected",
    today: { label: todayLabel(scope), ...todayOf(today.data, inputs.todayYmd) },
    chatgpt: await chatgptLines(status, at),
    now: at,
    display,
  };
  io.stdout.write(renderLive(report, terminalOutput(io.stdout, env)));
  return EXIT.OK;
}

// Today's key in the one-Membership panel: under All organizations, every
// tracked Organization's day, `Today · all`; while the Scope spans both
// Providers, named as the report headers name it (ADR-0156 §5).
function todayLabel(scope: ScopeRequest): string {
  if (scope.providers.length >= 2 && scope.scopeLabel !== null) {
    return `Today · ${scope.scopeLabel}`;
  }
  return scope.isAll ? "Today · all" : "Today";
}

// The Organization the panel's header names, the Head membership's or the
// set's one Membership's: its label over the whole roster, its plan word and
// its Window states. The roster is read here when the Scope's resolution did
// not need it.
async function organizationOf(
  daemon: Daemon,
  scope: ScopeRequest,
  uuid: string,
): Promise<LiveReport["organization"]> {
  const roster: readonly OrganizationEntry[] =
    scope.roster.length > 0
      ? scope.roster
      : (await daemon.request(ORGANIZATIONS_PATH, organizationsResponseSchema)).data.organizations;
  const entry = roster.find((o) => o.uuid === uuid);
  return {
    uuid,
    label: organizationLabel(organizationLabelMap(roster), uuid),
    plan: entry?.plan ?? null,
    windowStates: entry?.limits?.windowStates ?? null,
  };
}
