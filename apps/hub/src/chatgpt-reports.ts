import {
  byCodeUnit,
  chatgptCarriedAnswerOf,
  chatgptMembershipKey,
  chatgptUserIdSchema,
  joinChatgptReadings,
  type ChatgptCleared,
  type ChatgptConnection,
  type ChatgptLiveReading,
  type ChatgptMembershipRef,
  type HubChatgptHome,
  type HubChatgptReport,
  type HubChatgptReportMembership,
  type HubOpenaiAccount,
  type HubOpenaiMembership,
} from "@maxprice/shared";
import {
  createChatgptReadings,
  type FleetEventStore,
  type SampleStore,
} from "@maxprice/usage-core";

// The Hub's side of ChatGPT limits (ADR-0155 §5, §9–§12, ADR-0154 §8, #831):
// what its clients report of their ChatGPT readings, held in memory and
// served as the status's `openai` entries. The Hub never starts `codex` and
// holds no ChatGPT credential (ADR-0152 §5).
//
//   - Each machine's last report of its homes replaces its earlier one.
//   - Each Membership's reading is held once for the fleet, and every
//     report of it joins in, newest per item (`joinChatgptReadings`,
//     ADR-0154 §5): a report that does not carry an item never removes it,
//     so a client restarted with only its logs read yet, or one that excludes
//     ChatGPT and reports nothing, takes nothing away. Only a reading that
//     took a Credit limit or balance away removes it (`cleared`), whichever
//     machine read it.
//   - A ChatGPT Account's connection combines the homes of the machines in
//     the roster now (`live`): connected if any is, else signed out if any is,
//     else no Codex; null for an Account no such home reports, known only from
//     readings or logs. A machine's homes are forgotten when it leaves the
//     roster (`rosterChanged`); its readings stay.
//   - Its Limits answer is null while every report of it has been (Logged
//     readings alone), and while it is Unreadable, else the held reading's.
//   - No file of live state (§12): a Membership starts from what the Hub's
//     own Usage history holds of it, its lines joined as a client's restart
//     joins them (`createChatgptReadings`), with no Limits answer, and the
//     first report of it joins into that. Clients resend on each connect, so
//     live state and login states return within one reconnect.
//   - Unreadable is derived, never stored (§10): each Account carries the
//     workspaces its connected homes have selected (`selected`), and a
//     surface derives readability from them (`hubOpenaiReadability`).

export type HubChatgpt = {
  // A machine's report: its homes replace its last ones, and its readings
  // join each Membership's held reading.
  report: (machineId: string, report: HubChatgptReport) => void;
  // A machine's live streams changed: once it has none, its homes stop
  // counting and are forgotten.
  rosterChanged: (machineId: string) => void;
  // The status's `openai` entries, by Account, each Membership by workspace.
  accounts: () => HubOpenaiAccount[];
};

export type HubChatgptOptions = {
  // The Hub's Usage history: its ChatGPT lines fill a Membership no machine
  // has reported since boot.
  store: Pick<SampleStore, "append" | "latestChatgptByMembership" | "history">;
  // Whether a machine holds a live stream now (the client registry's roster).
  live: (machineId: string) => boolean;
  // Something the entries read moved.
  changed: () => void;
};

// The most Memberships the Hub holds a reading of: far above a fleet's, and a
// bound on what reports can make it keep. A report naming a new Membership
// past it adds none.
export const HUB_CHATGPT_MEMBERSHIPS_MAX = 1_024;

// One Membership's held reading: the readings joined so far, when a reading
// last took each removable item away, and whether an app-server ever
// answered for it.
type Held = {
  ref: ChatgptMembershipRef;
  reading: ChatgptLiveReading;
  cleared: ChatgptCleared;
  answered: boolean;
};

const CONNECTION_RANK: Readonly<Record<ChatgptConnection, number>> = {
  connected: 0,
  "signed-out": 1,
  "no-codex": 2,
};

export function createHubChatgpt(opts: HubChatgptOptions): HubChatgpt {
  const homes = new Map<string, readonly HubChatgptHome[]>();
  const held = new Map<string, Held>();
  // Never fed a reading: it only joins the history's lines (`reading`).
  const history = createChatgptReadings({ store: opts.store });

  function join(m: HubChatgptReportMembership): void {
    const key = chatgptMembershipKey(m);
    const before = held.get(key);
    if (before === undefined && held.size >= HUB_CHATGPT_MEMBERSHIPS_MAX) return;
    const ref = { accountUuid: m.accountUuid, organizationUuid: m.organizationUuid };
    const base = before ?? {
      ref,
      reading: history.reading(ref) ?? { windows: [] },
      cleared: {},
      answered: false,
    };
    const cleared = newestCleared(base.cleared, m.cleared);
    held.set(key, {
      ref: base.ref,
      reading: joinChatgptReadings([
        { reading: base.reading, cleared },
        { reading: m.reading, cleared },
      ]),
      cleared,
      answered: base.answered || m.limits !== null,
    });
  }

  function accounts(): HubOpenaiAccount[] {
    const liveHomes: HubChatgptHome[] = [];
    for (const [machineId, list] of homes) {
      if (opts.live(machineId)) liveHomes.push(...list);
    }
    // Every Account a home, a report or the history names, with its
    // workspaces.
    const workspaces = new Map<string, Set<string>>();
    const name = (account: string, organization?: string): void => {
      const of = workspaces.get(account) ?? new Set<string>();
      if (organization !== undefined) of.add(organization);
      workspaces.set(account, of);
    };
    for (const list of homes.values()) for (const home of list) name(home.accountUuid);
    for (const { ref } of held.values()) name(ref.accountUuid, ref.organizationUuid);
    // A history line is checked as a ChatGPT Account's id: the status
    // refuses any other, and one odd line must not break it for every client.
    for (const m of history.memberships()) {
      if (chatgptUserIdSchema.safeParse(m.accountUuid).success) {
        name(m.accountUuid, m.organizationUuid);
      }
    }

    const out: HubOpenaiAccount[] = [];
    for (const [account, organizations] of workspaces) {
      const own = liveHomes.filter((home) => home.accountUuid === account);
      const connection = own.reduce<ChatgptConnection | null>(
        (best, home) =>
          best === null || CONNECTION_RANK[home.connection] < CONNECTION_RANK[best]
            ? home.connection
            : best,
        null,
      );
      const selected = new Set<string>();
      for (const home of own) {
        if (home.connection === "connected" && home.organizationUuid !== null) {
          selected.add(home.organizationUuid);
        }
      }
      // A selected workspace is a Membership, with a reading or not yet.
      for (const organization of selected) organizations.add(organization);
      const memberships = [...organizations].sort(byCodeUnit).map((organization) => {
        const ref = { accountUuid: account, organizationUuid: organization };
        // An Unreadable membership shows its Logged readings, with no answer
        // (§10): its Account is connected and no home selects it.
        const unreadable = connection === "connected" && !selected.has(organization);
        return membershipOf(ref, held.get(chatgptMembershipKey(ref)), unreadable);
      });
      out.push({
        provider: "openai",
        accountUuid: account,
        connection,
        selected: [...selected].sort(byCodeUnit),
        memberships,
      });
    }
    return out.sort((a, b) => byCodeUnit(a.accountUuid, b.accountUuid));
  }

  function membershipOf(
    ref: ChatgptMembershipRef,
    of: Held | undefined,
    unreadable: boolean,
  ): HubOpenaiMembership {
    if (of === undefined) {
      const current = history.reading(ref);
      return {
        organizationUuid: ref.organizationUuid,
        limits: null,
        ...(current === null ? {} : { current }),
      };
    }
    return {
      organizationUuid: ref.organizationUuid,
      limits: of.answered && !unreadable ? chatgptCarriedAnswerOf(of.reading) : null,
      current: of.reading,
    };
  }

  return {
    report: (machineId, report) => {
      homes.set(machineId, report.homes);
      for (const m of report.memberships) join(m);
      opts.changed();
    },
    rosterChanged: (machineId) => {
      if (!opts.live(machineId)) homes.delete(machineId);
      opts.changed();
    },
    accounts,
  };
}

// The newer of each removal time.
function newestCleared(a: ChatgptCleared, b: ChatgptCleared | undefined): ChatgptCleared {
  const out: ChatgptCleared = { ...a };
  for (const item of ["creditLimit", "credits"] as const) {
    const at = b?.[item];
    if (at !== undefined && (out[item] === undefined || out[item]! < at)) out[item] = at;
  }
  return out;
}

// The ChatGPT workspaces the Hub's own files name (#801): its archive's Codex
// rows (absent: none) and its Usage history's ChatGPT lines, a line checked
// as a ChatGPT Account's as the status checks it. Beside the status's, they
// tell a workspace from a Claude Organization while no client has reported
// it since the Hub started.
export function hubFileWorkspaces(
  history: Pick<SampleStore, "latestChatgptByMembership">,
  archive: Pick<FleetEventStore, "codexOrganizations"> | undefined,
): Set<string> {
  const ids = new Set(archive?.codexOrganizations() ?? []);
  for (const line of history.latestChatgptByMembership()) {
    if (chatgptUserIdSchema.safeParse(line.accountUuid).success) ids.add(line.organizationUuid);
  }
  return ids;
}
