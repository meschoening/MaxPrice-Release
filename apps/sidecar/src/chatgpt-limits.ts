import {
  byCodeUnit,
  CHATGPT_REPORT_HOMES_MAX,
  CHATGPT_REPORT_MEMBERSHIPS_MAX,
  CHATGPT_REPORT_WINDOWS_MAX,
  chatgptCarriedAnswerOf,
  chatgptMembershipKey,
  chatgptShownStatus,
  chatgptUserIdSchema,
  chatgptWorkspaceIdSchema,
  hubOpenaiReadability,
  type ChatgptConnection,
  type ChatgptMembershipRef as MembershipRef,
  type ChatgptMembershipStatus,
  type CodexKeychainStatus,
  type HomeMembership,
  type HubChatgptReport,
  type HubOpenaiAccount,
  type MembershipReadability,
} from "@maxprice/shared";
import { createChatgptReadings, type SampleStore } from "@maxprice/usage-core";
import type { CodexHomeRead } from "@maxprice/usage-core/codex-app-server";
import type { FiledReading } from "./engine/codex/feed";

const isMembership = (home: HomeMembership | null, m: MembershipRef): boolean =>
  home !== null &&
  home.accountUuid === m.accountUuid &&
  home.organizationUuid === m.organizationUuid;

// Map 10 (#829, #830) — the ChatGPT Memberships' limits, as this machine
// holds them: the reading model (`createChatgptReadings`) over the Usage
// history, fed by both readers (ADR-0152 §1): the Logged readings of every
// listed Codex home (§2), and each home's app-server read (§5); and its
// Tracked Memberships published on the status (`StatusSnapshot.chatgpt`).
//
//   - A reading is admitted as a Codex row is: while OpenAI is a Tracked
//     provider, and only for a Membership whose workspace and Account are in
//     ChatGPT's tracked sets (ADR-0153 §1). An Excluded one's reading is
//     neither shown nor kept, as its usage never enters the store.
//   - Nothing is recorded before the history has loaded, so a line's minute
//     is counted from the newest line the file holds.
//   - The status carries `chatgpt` only while ChatGPT is tracked: a
//     Claude-only install's status is as it was. ChatGPT's Home membership is
//     always listed while it is known, with no reading yet before its first.
//
// A ChatGPT Account's connection is its homes' logins (ADR-0152 §6): each
// home's last app-server answer says whether it is signed in, to which
// Account, in which workspace. A home the app-server cannot name an Account
// for (signed out, or no binary to ask) stands for the Account it last read,
// else the one its newest thread names (`CodexFeed.loginOf`). An Account
// several homes stand for takes the best of them (connected, then signed
// out, then no Codex); one no home stands for is known only from its logs:
// no connection, and its Memberships neither Readable nor Unreadable. A
// connected Account's Membership is Readable while a home signed in to it has
// that workspace selected, else Unreadable. A read that failed (no answer in
// time, a ChatGPT error) says nothing of the login: the home keeps its last.
//
// What names them (#801, ADR-0169 §2, §4), held in memory alone, never
// written to disk, put on the status or reported to the Hub: each home's
// login keeps the email its app-server last read for its Account, through a
// later sign-out, so an Account's email is the one a listed home standing for
// it last read (after a restart, a home still signed out has none); and each
// workspace's plan is the newest any reader read for it, by read time, a
// Logged reading's `plan_type` or an app-server read's. Both are kept while
// ChatGPT is tracked, whatever the tracked sets (an Excluded workspace is
// named in the Not tracked group too), and forgotten when it is excluded.
//
// What the status carries of each Membership is what every surface shows
// (#876, ADR-0173): its joined reading's shown items, the plan's own windows
// and the balance, and its Limits answer from them (`chatgptShownStatus`).
// The joined reading itself, every extra bucket's window and the Credit
// limit in it, stays whole in the reading model, the Usage history and the
// report to the Hub.
//
// This machine's Keychain homes (#893, ADR-0175 §3, §4), on the status as
// `codexKeychain`: each listed home whose read waits on Codex, with the
// Account it stands for, and each Account a Keychain home that answered
// signed out stands for. Neither is a login state: a waiting home keeps the
// login it last read, and neither the connection nor the report moves.
//
// The Hub's side (#831, ADR-0155 §5, §9–§12): `report` is what this machine
// tells its Hub after each read, and on each connect: every listed home's
// login, and every admitted Membership this process has read, with its Limits
// answer (null while only Logged readings read it). While the Hub owns live
// state (`remote`), each Membership it lists shows the Hub's reading, its
// Account's connection the Hub's (every connected machine's homes combined),
// and its readability derived from the workspaces those homes selected; a
// Membership or Account the Hub does not list yet shows this machine's own.

export type ChatgptLimitsDeps = {
  store: Pick<SampleStore, "append" | "latestChatgptByMembership" | "history" | "ready">;
  // Whether OpenAI is a Tracked provider now.
  tracked: () => boolean;
  // ChatGPT's Home membership in force, null while none is chosen.
  home: () => HomeMembership | null;
  // ChatGPT's tracked sets in force (`CodexBoot.scopeSets`).
  sets: () => { organizations: ReadonlySet<string>; accounts: ReadonlySet<string> };
  // The Codex homes listed now, and the Account a home's newest thread names
  // (`CodexFeed.homes`, `loginOf`). Absent: no home is ever read by the
  // app-server, and every Account is known from its logs alone.
  codexHomes?: {
    listed: () => readonly string[];
    loginOf: (home: string) => string | null;
  };
  // Puts the Memberships on the status; undefined takes them off.
  publish: (memberships: ChatgptMembershipStatus[] | undefined) => void;
  // Puts this machine's Keychain homes on the status (#893); undefined takes
  // them off. Called only when they change.
  publishKeychain?: (keychain: CodexKeychainStatus | undefined) => void;
  // A reader's reading was taken in (or the sets moved): the report to the
  // Hub may have changed (#831).
  changed?: () => void;
  // An Account's email or a workspace's plan changed (#801): the rosters
  // that name them may have.
  namesChanged?: () => void;
};

export type ChatgptLimits = {
  // Record a batch of readings once the history has loaded, then publish.
  // `whole`: every reading the homes hold (the feed's first take, or its
  // first after a reset), not a watcher's new readings alone.
  ingest: (readings: readonly FiledReading[], whole?: boolean) => Promise<void>;
  // One home's app-server answer (#830): its login's state, and its reading,
  // recorded once the history has loaded; then publish. `keychain`: the home
  // was a Keychain home when it was read (#893, ADR-0175 §1).
  appServerRead: (home: string, read: CodexHomeRead, keychain?: boolean) => Promise<void>;
  // A home's read began waiting on Codex, or that read ended (#893, ADR-0175
  // §3): the status says so, and nothing else moves.
  codexWaiting: (home: string, waiting: boolean) => void;
  // The tracked sets or the Provider moved: forget every reading joined so
  // far and publish what is left; the caller feeds every reading again.
  // Excluded, every home's login state goes too.
  reset: () => void;
  // This machine's report to its Hub (#831): null while ChatGPT has never been
  // tracked in this process, so a Claude-only client reports nothing; empty
  // once it is excluded again.
  report: () => HubChatgptReport | null;
  // The Hub's ChatGPT Accounts while it owns live state, else null: what
  // the status shows of each Membership the Hub lists.
  remote: (accounts: readonly HubOpenaiAccount[] | null) => void;
  // #801 (ADR-0169 §4): the email a listed home standing for this Account
  // last read, null with none. For GET /api/accounts alone.
  emailOf: (account: string) => string | null;
  // #801 (ADR-0169 §2): the newest plan read for this workspace, as Codex
  // reports it (`prolite`), null with none. For GET /api/organizations alone.
  planOf: (workspace: string) => string | null;
};

// One home's login as its app-server last answered (ADR-0152 §6).
type HomeLogin = {
  connection: ChatgptConnection;
  // The Account it last read, kept through a later sign-out.
  account: string | null;
  // The workspace selected in it, while connected.
  workspace: string | null;
  // The email its app-server last read for `account`, kept through a later
  // sign-out (#801).
  email: string | null;
  // Whether it was a Keychain home when it last answered (#893).
  keychain: boolean;
};

const CONNECTION_RANK: Readonly<Record<ChatgptConnection, number>> = {
  connected: 0,
  "signed-out": 1,
  "no-codex": 2,
};

export function createChatgptLimits(deps: ChatgptLimitsDeps): ChatgptLimits {
  const readings = createChatgptReadings({ store: deps.store });
  const logins = new Map<string, HomeLogin>();
  // Each workspace's newest plan read, and when (#801).
  const plans = new Map<string, { plan: string; readAt: string }>();
  // Note a plan read; whether it changed the one held.
  const notePlan = (workspace: string, plan: string | null, readAt: string): boolean => {
    if (plan === null) return false;
    const held = plans.get(workspace);
    if (held !== undefined && held.readAt > readAt) return false;
    plans.set(workspace, { plan, readAt });
    return held?.plan !== plan;
  };
  // Each Membership's newest app-server reading, kept only if admitted when
  // it arrived, recorded again after a reset once the logs are fed again
  // (the next `ingest`): a read near a Logged reading wrote no history line
  // to come back from. An app-server read reports every item it has, so the
  // newest one carries each item's newest value or its removal.
  const appServerReadings = new Map<string, FiledReading>();
  // Set by a reset, or by tracked sets that moved since the logs were last fed
  // whole (a settings edit admits at once, and resets only after its
  // rebuild), until they are fed whole under the sets in force: a reply
  // arriving meanwhile is only kept, and recorded by that feed after the
  // logs' older readings, so it never writes a newer history line ahead of
  // them. A watcher's feed of new readings alone, in between, releases none.
  let refeeding = false;
  const setsKey = (): string => {
    const { organizations, accounts } = deps.sets();
    return JSON.stringify([[...organizations].sort(), [...accounts].sort()]);
  };
  // The sets the logs were last fed whole under, as the feed marks a batch.
  let fedUnder: string | null = null;

  const admitted = (m: MembershipRef): boolean => {
    if (!deps.tracked()) return false;
    const sets = deps.sets();
    return sets.organizations.has(m.organizationUuid) && sets.accounts.has(m.accountUuid);
  };

  // Each listed home's login, with the Account it stands for.
  function homeLogins(): Array<HomeLogin & { account: string; home: string }> {
    const codex = deps.codexHomes;
    if (codex === undefined) return [];
    const out: Array<HomeLogin & { account: string; home: string }> = [];
    for (const home of codex.listed()) {
      const login = logins.get(home);
      if (login === undefined) continue;
      const account = login.account ?? codex.loginOf(home);
      if (account !== null) out.push({ ...login, account, home });
    }
    return out;
  }

  // The Hub's ChatGPT Accounts while it owns live state.
  let hub: readonly HubOpenaiAccount[] | null = null;
  // Whether ChatGPT was tracked at any point in this process (`report`).
  let everTracked = false;

  function memberships(): ChatgptMembershipStatus[] {
    if (!deps.tracked()) return [];
    const home = deps.home();
    const listed = readings.memberships().filter(admitted);
    const keys = new Set(listed.map(chatgptMembershipKey));
    const hubAccount = new Map((hub ?? []).map((a) => [a.accountUuid, a]));
    const hubMembership = new Map<string, HubOpenaiAccount["memberships"][number]>();
    for (const account of hub ?? []) {
      for (const m of account.memberships) {
        const ref = { accountUuid: account.accountUuid, organizationUuid: m.organizationUuid };
        const key = chatgptMembershipKey(ref);
        hubMembership.set(key, m);
        if (admitted(ref) && !keys.has(key)) {
          keys.add(key);
          listed.push(ref);
        }
      }
    }
    if (home?.accountUuid != null && !listed.some((m) => isMembership(home, m))) {
      listed.push({ accountUuid: home.accountUuid, organizationUuid: home.organizationUuid });
    }
    const isHome = (m: MembershipRef): boolean => isMembership(home, m);
    const byHome = homeLogins();
    const connectionOf = (account: string): ChatgptConnection | null =>
      byHome
        .filter((l) => l.account === account)
        .reduce<ChatgptConnection | null>(
          (best, l) =>
            best === null || CONNECTION_RANK[l.connection] < CONNECTION_RANK[best]
              ? l.connection
              : best,
          null,
        );
    const readabilityOf = (m: MembershipRef): MembershipReadability | null => {
      const remote = hubAccount.get(m.accountUuid);
      if (remote !== undefined) return hubOpenaiReadability(remote, m.organizationUuid);
      if (connectionOf(m.accountUuid) !== "connected") return null;
      const selected = byHome.some(
        (l) =>
          l.connection === "connected" &&
          l.account === m.accountUuid &&
          l.workspace === m.organizationUuid,
      );
      return selected ? "readable" : "unreadable";
    };
    return listed
      .sort(
        (a, b) =>
          Number(isHome(b)) - Number(isHome(a)) ||
          byCodeUnit(a.accountUuid, b.accountUuid) ||
          byCodeUnit(a.organizationUuid, b.organizationUuid),
      )
      .map((m) => {
        const remote = hubMembership.get(chatgptMembershipKey(m));
        const reading = remote !== undefined ? (remote.current ?? null) : readings.reading(m);
        const account = hubAccount.get(m.accountUuid);
        return {
          accountUuid: m.accountUuid,
          organizationUuid: m.organizationUuid,
          home: isHome(m),
          // The Hub's answer for a Membership it lists (ADR-0155 §10), else
          // this machine's, over the joined reading; both cut below to what
          // is shown.
          limits: remote !== undefined ? remote.limits : chatgptCarriedAnswerOf(reading),
          connection: account !== undefined ? account.connection : connectionOf(m.accountUuid),
          readability: readabilityOf(m),
          reading,
        };
      })
      .map(chatgptShownStatus);
  }

  // The report (`ChatgptLimits.report`). Ids the Hub's schema would refuse
  // (no ChatGPT user id, an over-long workspace) are left out, and each list
  // is cut to its bound, so one odd home never loses the whole report.
  function report(): HubChatgptReport | null {
    if (!deps.tracked()) return everTracked ? { homes: [], memberships: [] } : null;
    everTracked = true;
    const userId = (id: string): boolean => chatgptUserIdSchema.safeParse(id).success;
    const workspace = (id: string): boolean => chatgptWorkspaceIdSchema.safeParse(id).success;
    const homes = homeLogins()
      .filter((l) => userId(l.account))
      .map((l) => ({
        accountUuid: l.account,
        connection: l.connection,
        organizationUuid:
          l.connection === "connected" && l.workspace !== null && workspace(l.workspace)
            ? l.workspace
            : null,
      }))
      .slice(0, CHATGPT_REPORT_HOMES_MAX);
    const memberships = readings
      .recorded()
      .filter(
        ({ membership: m }) =>
          admitted(m) && userId(m.accountUuid) && workspace(m.organizationUuid),
      )
      .sort(
        (a, b) =>
          byCodeUnit(a.membership.accountUuid, b.membership.accountUuid) ||
          byCodeUnit(a.membership.organizationUuid, b.membership.organizationUuid),
      )
      .slice(0, CHATGPT_REPORT_MEMBERSHIPS_MAX)
      .map(({ membership, reading, cleared }) => ({
        accountUuid: membership.accountUuid,
        organizationUuid: membership.organizationUuid,
        limits: appServerReadings.has(chatgptMembershipKey(membership))
          ? chatgptCarriedAnswerOf(reading)
          : null,
        reading: { ...reading, windows: reading.windows.slice(0, CHATGPT_REPORT_WINDOWS_MAX) },
        ...(cleared.creditLimit === undefined && cleared.credits === undefined ? {} : { cleared }),
      }));
    return { homes, memberships };
  }

  // Whether the status carries `chatgpt` now: a machine that never tracked
  // ChatGPT publishes nothing at all, so its status frames are as they were.
  let onStatus = false;
  const publish = (): void => {
    if (deps.tracked()) {
      everTracked = true;
      onStatus = true;
      deps.publish(memberships());
    } else if (onStatus) {
      onStatus = false;
      deps.publish(undefined);
    }
    publishKeychain();
  };

  // A home's login after an answer, or undefined when the answer says
  // nothing of it.
  function loginAfter(home: string, read: CodexHomeRead, keychain: boolean): HomeLogin | undefined {
    const last = logins.get(home);
    const kept = {
      account: last?.account ?? null,
      workspace: null,
      email: last?.email ?? null,
      keychain,
    };
    switch (read.kind) {
      case "read":
        return {
          connection: "connected",
          account: read.userId,
          workspace: read.accountId,
          // A read that names no email keeps the one read for this Account.
          email: read.email ?? (last?.account === read.userId ? last.email : null),
          keychain,
        };
      case "signed-out":
        return { connection: "signed-out", ...kept };
      case "no-codex":
      case "too-old":
        return { connection: "no-codex", ...kept };
      case "failed":
        return undefined;
    }
  }

  // The homes whose read waits on Codex now (#893), listed or not: the
  // status names the listed ones.
  const waitingHomes = new Set<string>();
  // The homes whose last app-server read answered with limits (#893). A
  // home's login outlives a failed read, so `connected` alone does not say a
  // home still reads its Account.
  const answeredHomes = new Set<string>();
  const isUserId = (id: string | null): id is string =>
    id !== null && chatgptUserIdSchema.safeParse(id).success;
  function keychainStatus(): CodexKeychainStatus | undefined {
    const codex = deps.codexHomes;
    if (!deps.tracked() || codex === undefined) return undefined;
    const byHome = homeLogins();
    const waiting = codex
      .listed()
      .filter((home) => waitingHomes.has(home))
      .map((home) => {
        const account = logins.get(home)?.account ?? codex.loginOf(home);
        return {
          home,
          accountUuid: isUserId(account) ? account : null,
          // Another listed home, not waiting, whose last read answered
          // with this Account's limits.
          readElsewhere: byHome.some(
            (l) =>
              l.home !== home &&
              !waitingHomes.has(l.home) &&
              answeredHomes.has(l.home) &&
              l.account === account &&
              l.connection === "connected",
          ),
        };
      });
    const signedOut = [
      ...new Set(
        byHome
          .filter((l) => l.connection === "signed-out" && l.keychain)
          .map((l) => l.account)
          .filter(isUserId),
      ),
    ].sort(byCodeUnit);
    return waiting.length === 0 && signedOut.length === 0 ? undefined : { waiting, signedOut };
  }
  let keychainShown: string | undefined;
  const publishKeychain = (): void => {
    const now = keychainStatus();
    const key = now === undefined ? undefined : JSON.stringify(now);
    if (key === keychainShown) return;
    keychainShown = key;
    deps.publishKeychain?.(now);
  };

  function emailOf(account: string): string | null {
    const read = homeLogins().filter((l) => l.account === account && l.email !== null);
    // A connected home's first: its email is the newest read.
    return (read.find((l) => l.connection === "connected") ?? read[0])?.email ?? null;
  }
  // Every Account's email as the rosters name it, to tell a change.
  const emailsKey = (): string =>
    JSON.stringify(
      homeLogins()
        .map((l) => [l.account, emailOf(l.account)])
        .sort(),
    );

  return {
    ingest: async (batch, whole = false) => {
      if (!deps.tracked()) return publish();
      await deps.store.ready;
      let renamed = false;
      for (const { membership, input, plan } of batch) {
        if (notePlan(membership.organizationUuid, plan, input.readAt)) renamed = true;
        if (admitted(membership)) readings.record(membership, input);
      }
      if (renamed) deps.namesChanged?.();
      if (whole) fedUnder = setsKey();
      if (whole && refeeding && fedUnder === setsKey()) {
        refeeding = false;
        for (const { membership, input } of appServerReadings.values()) {
          if (admitted(membership)) readings.record(membership, input);
        }
      }
      publish();
      deps.changed?.();
    },
    appServerRead: async (home, read, keychain = false) => {
      if (!deps.tracked()) return;
      await deps.store.ready;
      // Excluded while the history loaded: the answer is dropped.
      if (!deps.tracked()) return;
      const emailsBefore = emailsKey();
      const login = loginAfter(home, read, keychain);
      if (login !== undefined) logins.set(home, login);
      if (read.kind === "read") answeredHomes.add(home);
      else answeredHomes.delete(home);
      const planMoved =
        read.kind === "read" && notePlan(read.accountId, read.plan, read.input.readAt);
      if (planMoved || emailsKey() !== emailsBefore) deps.namesChanged?.();
      if (read.kind === "read") {
        const membership = { accountUuid: read.userId, organizationUuid: read.accountId };
        if (fedUnder !== null && setsKey() !== fedUnder) refeeding = true;
        if (admitted(membership)) {
          if (!refeeding) readings.record(membership, read.input);
          appServerReadings.set(chatgptMembershipKey(membership), {
            membership,
            input: read.input,
            plan: read.plan,
          });
        }
      }
      publish();
      deps.changed?.();
    },
    codexWaiting: (home, waiting) => {
      if (waiting) waitingHomes.add(home);
      else waitingHomes.delete(home);
      publishKeychain();
    },
    reset: () => {
      readings.clear();
      if (!deps.tracked()) {
        logins.clear();
        plans.clear();
        appServerReadings.clear();
        waitingHomes.clear();
        answeredHomes.clear();
      }
      refeeding = deps.tracked();
      publish();
      deps.changed?.();
    },
    report,
    remote: (accounts) => {
      hub = accounts;
      publish();
    },
    emailOf,
    planOf: (workspace) => plans.get(workspace)?.plan ?? null,
  };
}
