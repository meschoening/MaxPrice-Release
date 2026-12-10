import { z } from "zod";
import { accountUuidSchema } from "./accounts";
import { editedAtSchema } from "./newest-wins";
import { chatgptWorkspaceFallback } from "./chatgpt-phrase";
import { OPENAI_PROVIDER, type Provider, providerSchema } from "./provider";
import type { SessionRow } from "./sessions";
import {
  orgLimitsAnswerSchema,
  windowStatesSchema,
  type OrganizationRosterHints,
} from "./usage-limits";

// GET /api/organizations — the Settings roster (#287): every Organization
// (GLOSSARY.md) this machine knows about, each with its Organization label as
// `resolveOrganizationLabel` below resolves it and the facts Settings shows
// beside it; the Home organization select (ADR-0098) is one of its readers.
// PUT /api/organizations/:uuid renames one. UUIDs, labels and plan words only:
// the upstream `name` of an Organization can embed the user's email address,
// so it is never carried (ADR-0098 §6), and no count of hidden usage rides
// here — the app must not acknowledge that usage outside the home exists.
export const ORGANIZATIONS_PATH = "/api/organizations";

// PUT target for one Organization's rename.
export function organizationPath(uuid: string): string {
  return `${ORGANIZATIONS_PATH}/${encodeURIComponent(uuid)}`;
}

// The Limits answer (GLOSSARY.md) the roster shows for an Organization.
export const organizationLimitsSchema = z.object({
  answer: orgLimitsAnswerSchema,
  // What the last successful poll said about each primary window (#384): the
  // per-window fact a "no limit" surface reads. null for a Connect seed, which
  // records the answer alone, and before any successful read.
  windowStates: windowStatesSchema.nullable(),
  // "poll": this machine's poller (or the Hub's map it mirrors) answered;
  // "connect": the roster's seed from the last Connect discovery ("(at connect)").
  source: z.enum(["poll", "connect"]),
  lastReadAt: z.string().nullable(),
  lastSampleAt: z.string().nullable(),
});
export type OrganizationLimits = z.infer<typeof organizationLimitsSchema>;

// `provider` (#827): absent for a claude.ai organization, `"openai"` for a
// ChatGPT workspace (`creator_account_id`), listed only while ChatGPT is a
// Tracked provider. A workspace's label is the user's, else the plan word of
// the newest plan this machine read for it, else `Workspace <first 8>`
// (`resolveWorkspaceLabel`, ADR-0169 §2): MaxPrice never reads its name
// (ADR-0152 §1). It has no current login, and its limits are on the status's
// ChatGPT entries.
export const organizationEntrySchema = z.object({
  uuid: z.string().min(1),
  provider: z.literal(OPENAI_PROVIDER).optional(),
  // Resolved, WITHOUT any collision suffix — `displayOrganizationLabels` adds
  // that at render time.
  label: z.string().min(1),
  // Whether `label` is the user's rename.
  renamed: z.boolean(),
  // The plan word, reported even when a rename hides it from `label`: a
  // word for either Provider (`Max plan`, `Pro plan`), never Codex's or
  // claude.ai's raw value.
  plan: z.string().nullable(),
  // Whether some watched root's login file names this Organization RIGHT NOW;
  // several can at once. Display only — the home is never read live from those
  // files (GLOSSARY.md).
  currentLogin: z.boolean(),
  // In the resolved tracked set (a null set excludes nothing, so every row).
  tracked: z.boolean(),
  // null: nothing has answered for it.
  limits: organizationLimitsSchema.nullable(),
  // Where this machine learned of it: usage walked, archived or replicated from
  // this machine, or a current login (`machine`); another machine's replicated
  // usage (`fleet`); Connect's discovery listing it for the key (`account`).
  seenOn: z.object({ machine: z.boolean(), fleet: z.boolean(), account: z.boolean() }),
  // When this machine's registry first recorded it (ISO). null for one recorded
  // before first-seen times were kept; a deleted registry loses the time, and
  // the Organization is re-stamped when next seen.
  firstSeenAt: z.string().nullable(),
  // A settings edit is re-walking its usage into the engine right now (#276).
  reingesting: z.boolean(),
});
export type OrganizationEntry = z.infer<typeof organizationEntrySchema>;

export const organizationsResponseSchema = z.object({
  // The organization the engine is showing: the persisted setting, else the
  // first-launch corpus seed (most sessions; boot login breaks ties or is the
  // fallback when none name an organization), else null (nothing excluded).
  home: z.string().nullable(),
  // Whether Claude Code attaches Remote Control to every interactive session
  // on this machine (ADR-0101) — the setting that makes each one write an
  // Owner record. Settings hints when false. Setup guidance only: no count and
  // no mention of hidden usage rides with it.
  remoteControlAtStartup: z.boolean(),
  organizations: z.array(organizationEntrySchema),
  // The Tracked providers (ADR-0153 §1), absent while they are Anthropic
  // alone, the default, so a Claude-only roster's bytes never move. While
  // Anthropic is excluded the roster lists no claude.ai organization and
  // `home` is null: nothing of Claude is read (#827).
  providers: z.array(providerSchema).optional(),
  // ChatGPT's Home membership's workspace (ADR-0153 §5), present only while
  // ChatGPT is tracked: null until a Codex thread names one.
  openaiHome: z.string().nullable().optional(),
  // Present only while ChatGPT is tracked: true while a settings change has
  // the Codex homes read again (a Provider, a tracked list or `codexPaths`),
  // so a command waiting on the change knows when its Home is picked.
  openaiReading: z.boolean().optional(),
});
export type OrganizationsResponse = z.infer<typeof organizationsResponseSchema>;

// The Organization a roster names as `provider`'s Home membership's: `home`
// for Claude's, `openaiHome` for ChatGPT's; null when it names none (#827).
export function rosterHomeOf(
  roster: Pick<OrganizationsResponse, "home" | "openaiHome">,
  provider: Provider,
): string | null {
  return provider === OPENAI_PROVIDER ? (roster.openaiHome ?? null) : roster.home;
}

// PUT /api/organizations/:uuid body: the new label, or null to clear the rename
// back to the resolved default. The sidecar trims and checks it
// (`checkLabel`, ./accounts.ts) and refuses one another Organization already uses.
export const organizationRenameRequestSchema = z.object({ label: z.string().nullable() });
export type OrganizationRenameRequest = z.infer<typeof organizationRenameRequestSchema>;

// Claude Code's `oauthAccount.organizationType` values, as a label. Unknown
// types yield null so the caller falls back to the short id.
const PLAN_LABELS: Readonly<Record<string, string>> = {
  claude_max: "Max plan",
  claude_pro: "Pro plan",
  claude_team: "Team",
  claude_enterprise: "Enterprise",
  claude_free: "Free plan",
};

// The rate-limit tier of claude.ai's Ultra plan, which it renamed from the 20x
// tier of the Max plan (#692): `claude_max` names both plans, and only this
// tier tells the Ultra plan from the Max plan. It is Claude Code's own test.
// Every other `default_claude_max*` tier is the Max plan.
export const ULTRA_RATE_LIMIT_TIER = "default_claude_max_20x";
const ULTRA_PLAN = "Ultra plan";

// An own key only: "toString" and the other prototype names are not plan words.
export function planLabel(organizationType: string | null | undefined): string | null {
  if (organizationType === null || organizationType === undefined) return null;
  if (!Object.hasOwn(PLAN_LABELS, organizationType)) return null;
  return PLAN_LABELS[organizationType] ?? null;
}

// A login file's plan as Claude Code writes it: `oauthAccount.organizationType`
// and `oauthAccount.organizationRateLimitTier`, raw, mapped only at render
// (#718). A null tier is one the login did not name, never the Max plan: a
// login on the Max plan names its own tier. A tier is kept only beside a type
// (`loginPlanOf`), since it names no plan on its own.
export type LoginPlan = {
  organizationType: string | null;
  organizationRateLimitTier: string | null;
};

// No plan: an Organization known only from usage, a listing or a legacy push.
export const NO_LOGIN_PLAN: LoginPlan = { organizationType: null, organizationRateLimitTier: null };

export function loginPlanOf(
  organizationType: string | null | undefined,
  organizationRateLimitTier: string | null | undefined,
): LoginPlan {
  const type = organizationType ?? null;
  return {
    organizationType: type,
    organizationRateLimitTier: type === null ? null : (organizationRateLimitTier ?? null),
  };
}

// `primary`, with what it does not name filled from `fallback`: the whole plan
// when `primary` names no type, and the tier when both name one type and only
// `fallback` names a tier. Two different types never mix.
export function fillLoginPlan(primary: LoginPlan, fallback: LoginPlan): LoginPlan {
  if (primary.organizationType === null) return fallback;
  if (
    primary.organizationRateLimitTier === null &&
    primary.organizationType === fallback.organizationType
  ) {
    return fallback;
  }
  return primary;
}

// A login plan as a plan word: `claude_max` with the Ultra tier is the Ultra
// plan, and every other type its `PLAN_LABELS` word.
export function loginPlanWord(login: LoginPlan): string | null {
  if (
    login.organizationType === "claude_max" &&
    login.organizationRateLimitTier === ULTRA_RATE_LIMIT_TIER
  ) {
    return ULTRA_PLAN;
  }
  return planLabel(login.organizationType);
}

// Connect's roster hints (usage-limits.ts) as a plan word, for an Organization
// no login file names. First match wins, and the table is total: every rule
// yields one of its own fixed words and anything unrecognised yields null, so
// no hint value ever becomes a label raw — `analyticsSubscriptionPlan` is not
// uniformly token-shaped (docs/research/organization-limits-probe). The Ultra
// tier comes first, since `claude_max` names the Max plan and Ultra alike (#718). The
// capabilities read are `SUBSCRIPTION_CAPS`'s vocabulary (usage-limits.ts)
// plus `raven_enterprise` and `api`. `billingType` maps nothing:
// `stripe_subscription*` names no plan. Nor is the Limits answer a hint:
// `forbidden` is also what a readable Organization answers to a key that
// cannot read it, so it names no plan either.
export function planFromHints(hints: OrganizationRosterHints | null | undefined): string | null {
  if (hints === null || hints === undefined) return null;
  const tier = hints.rateLimitTier;
  if (tier === ULTRA_RATE_LIMIT_TIER) return ULTRA_PLAN;
  // Exactly a PLAN_LABELS key, never a prefix or a case-fold.
  const analytics = planLabel(hints.analyticsSubscriptionPlan);
  if (analytics !== null) return analytics;
  if (hints.ravenType === "enterprise") return "Enterprise";
  const caps = hints.capabilities;
  if (caps.includes("claude_max")) return "Max plan";
  if (caps.includes("claude_pro")) return "Pro plan";
  if (caps.includes("raven_enterprise")) return "Enterprise";
  if (tier !== null && tier.startsWith("default_claude_max")) return "Max plan";
  if (tier === "default_raven_enterprise") return "Enterprise";
  if (caps.includes("api") && !caps.includes("chat")) return "API";
  return null;
}

// An Organization's plan word: a login file's beats a roster hint, except that
// a `claude_max` login naming no tier cannot tell the Max plan from Ultra, so a hint
// naming the Ultra plan names it (#718).
export function organizationPlan(input: {
  login: LoginPlan | null;
  hints: OrganizationRosterHints | null | undefined;
}): string | null {
  const hinted = planFromHints(input.hints);
  const login = input.login ?? NO_LOGIN_PLAN;
  const word = loginPlanWord(login);
  if (word === null) return hinted;
  const tierUnnamed =
    login.organizationType === "claude_max" && login.organizationRateLimitTier === null;
  return tierUnnamed && hinted === ULTRA_PLAN ? ULTRA_PLAN : word;
}

// The Organization label (GLOSSARY.md): the user's rename, else the plan word,
// else "Organization <first 8 of the uuid>" — never the upstream `name`.
// `plan` is reported beside a rename, which hides it from the label.
export type ResolvedOrganizationLabel = { label: string; renamed: boolean; plan: string | null };

export function resolveOrganizationLabel(input: {
  uuid: string;
  rename: string | null; // the user's label, null when none or cleared
  login: LoginPlan | null;
  hints: OrganizationRosterHints | null | undefined;
}): ResolvedOrganizationLabel {
  const plan = organizationPlan(input);
  return {
    label: input.rename ?? plan ?? `Organization ${input.uuid.slice(0, 8)}`,
    renamed: input.rename !== null,
    plan,
  };
}

// Codex's plan values as a ChatGPT workspace's plan word (ADR-0169 §2).
// `pro` and `prolite` share one, as ChatGPT sells both as Pro; `team` is
// the plan ChatGPT now sells as Business.
const CHATGPT_PLAN_WORDS: Readonly<Record<string, string>> = {
  free: "Free plan",
  go: "Go plan",
  plus: "Plus plan",
  pro: "Pro plan",
  prolite: "Pro plan",
  team: "Business plan",
  business: "Business plan",
  enterprise: "Enterprise plan",
  edu: "Edu plan",
};

// A plan Codex reports (`account/read`'s and the rate limits' `planType`, a
// Logged reading's `plan_type`) as its word, or null for any other value:
// exactly a key, never a case-fold, and an own key only.
export function chatgptPlanWord(plan: string | null | undefined): string | null {
  if (plan === null || plan === undefined || !Object.hasOwn(CHATGPT_PLAN_WORDS, plan)) return null;
  return CHATGPT_PLAN_WORDS[plan] ?? null;
}

// A ChatGPT workspace's label (ADR-0169 §1–§3), the one rule every surface
// that knows a plan names it by: the user's rename, else the plan word of the
// newest plan this machine read for it (`plan`, as Codex reports it), else
// `Workspace <first 8>`. `plan` comes back as its word, reported beside a
// rename as an Organization's is. A Hub is told no plan, so it names an
// unrenamed workspace `chatgptWorkspaceFallback`'s way.
export function resolveWorkspaceLabel(input: {
  uuid: string;
  rename: string | null;
  plan: string | null;
}): ResolvedOrganizationLabel {
  const plan = chatgptPlanWord(input.plan);
  return {
    label: input.rename ?? plan ?? chatgptWorkspaceFallback(input.uuid),
    renamed: input.rename !== null,
    plan,
  };
}

// uuid → the label to render. Labels that match case-insensitively (two
// Organizations on one plan word, say) ALL carry their first 8 of the uuid;
// every other label renders unchanged. Render time only — nothing is stored.
// Judged within one Provider (ADR-0169 §6): a Claude Organization's label is
// compared with Claude's alone and a ChatGPT workspace's (`provider`) with
// ChatGPT's, so each may hold a `Pro plan` with no suffix.
export function displayOrganizationLabels(
  entries: ReadonlyArray<{ uuid: string; label: string; provider?: Provider | undefined }>,
): Map<string, string> {
  const keyOf = (entry: { label: string; provider?: Provider | undefined }): string =>
    `${entry.provider ?? "anthropic"}\u0000${entry.label.toLowerCase()}`;
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const key = keyOf(entry);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return new Map(
    entries.map((entry) => [
      entry.uuid,
      (counts.get(keyOf(entry)) ?? 0) > 1
        ? `${entry.label}${COLLISION_SEPARATOR}${entry.uuid.slice(0, 8)}`
        : entry.label,
    ]),
  );
}

const COLLISION_SEPARATOR = " · ";
// The collision suffix of a rendered label: the separator and an organization
// UUID's first 8, which are lowercase hex. The separator has no regex syntax.
const COLLISION_SUFFIX = new RegExp(`^(.+)${COLLISION_SEPARATOR}([0-9a-f]{8})$`);

// A rendered Organization label in two parts: the label, and the first 8
// `displayOrganizationLabels` added to tell it from a namesake (null when it
// carries none). The suffix is the part that differs between two
// Organizations on one plan word, as two Accounts' personal Organizations on the Max plan are, so
// a surface that cuts a long name short cuts the label and keeps the suffix
// (#647). A rename that happens to end in ` · ` and 8 hex digits splits the
// same way, which changes only which part is cut first.
export function organizationLabelParts(label: string): { label: string; suffix: string | null } {
  const match = label.match(COLLISION_SUFFIX);
  return match === null ? { label, suffix: null } : { label: match[1]!, suffix: match[2]! };
}

// uuid → the label to render, collision-suffixed across the WHOLE roster, so
// the chip and every other surface that names an Organization agree.
export function organizationLabelMap(
  roster: ReadonlyArray<Pick<OrganizationEntry, "uuid" | "label" | "provider">>,
): Map<string, string> {
  return displayOrganizationLabels(roster);
}

// A uuid the roster has not listed renders the shared label resolution's
// answer for an Organization with no rename and no plan word, so the fallback
// is spelled in one place; the upstream name never appears.
export function organizationLabel(labels: ReadonlyMap<string, string>, uuid: string): string {
  return (
    labels.get(uuid) ??
    resolveOrganizationLabel({ uuid, rename: null, login: null, hints: null }).label
  );
}

// The Organization cells of the Sessions and Projects tables, shown only under
// All organizations. A session with no attributed Organization reads null —
// the cell renders an em dash rather than a label it cannot claim.
export function sessionOrganizationLabel(
  uuid: string | undefined,
  labels: ReadonlyMap<string, string>,
): string | null {
  return uuid === undefined ? null : organizationLabel(labels, uuid);
}

// A project's Organizations in first-seen order: none is null, one reads as its
// label, several as a count whose title lists every label in that order. One
// label is its own title, since a long one truncates in the cell.
export function projectOrganizationsCell(
  uuids: readonly string[],
  labels: ReadonlyMap<string, string>,
): { text: string; title: string } | null {
  const [only] = uuids;
  if (only === undefined) return null;
  if (uuids.length === 1) {
    const label = organizationLabel(labels, only);
    return { text: label, title: label };
  }
  return {
    text: `${uuids.length} organizations`,
    title: uuids.map((uuid) => organizationLabel(labels, uuid)).join(", "),
  };
}

export interface OrganizationCellLabels {
  // The line the cell leads with, which is also what the column sorts and
  // searches by: a partly owned session's owned half, else the row's
  // Organization; null for none (the em dash).
  label: string | null;
  // A partly owned session's owner-less half, read beneath.
  ownerlessLabel?: string;
}

// A session's Organization cell under All organizations: the Headless
// client's `sessions` report prints it (the Desktop's owner-less review
// searched by it until #639). A partly owned session leads with the Organization its Owner
// records name, never the row's own (its latest event's, which may be the
// owner-less half).
export function organizationCellLabels(
  row: SessionRow,
  labels: ReadonlyMap<string, string>,
): OrganizationCellLabels {
  const split = row.organizationSplit;
  if (split === undefined) return { label: sessionOrganizationLabel(row.organizationUuid, labels) };
  return {
    label: organizationLabel(labels, split.owned),
    ownerlessLabel: organizationLabel(labels, split.ownerless),
  };
}

// Where this machine learned of an Organization (`seenOn`), as the Desktop
// client's row facts and `maxprice org list`'s Seen on column both word it:
// the places in a fixed order, or an em dash for none.
export function seenOnText(seenOn: OrganizationEntry["seenOn"]): string {
  const places = [
    seenOn.machine ? "this machine" : null,
    seenOn.fleet ? "the fleet" : null,
    seenOn.account ? "your account" : null,
  ].filter((place) => place !== null);
  return places.length === 0 ? "—" : places.join(" · ");
}

// Home first, then the rest in their own order: how `maxprice org list`
// orders its rows, as the Desktop client's Organizations list did before
// Settings › Accounts replaced it (#639). A null Home, or one the entries lack, leaves the order
// as it is.
export function homeFirst<T extends { uuid: string }>(
  entries: readonly T[],
  home: string | null,
): T[] {
  return [
    ...entries.filter((entry) => entry.uuid === home),
    ...entries.filter((entry) => entry.uuid !== home),
  ];
}

// An Organization uuid as a key or field holds it: opaque, 1 to 64.
export const organizationUuidKeySchema = z.string().min(1).max(64);

// ── Organization assertions (#310, ADR-0107 §11) ──

// A session id as an Organization assertion keys it: opaque, non-empty and
// bounded. Real ids are Claude Code's session UUIDs (36 characters); fixtures
// use `sess-…`. Nothing checks that the session exists anywhere: archive-only
// history and other machines' sessions are legitimate targets (#306 item 6).
export const SESSION_ID_KEY_MAX = 128;
export const sessionIdKeySchema = z.string().min(1).max(SESSION_ID_KEY_MAX);

// One Membership assertion (ADR-0137 §5, ADR-0139 §7), as held by
// organization-assertions.json, the Hub's Membership assertion directory and
// the wire between them: the Organization a session's owner-less usage is
// claimed for and, optionally, the Account, or a null Organization for a
// cleared claim (a tombstone, so an older copy can never resurrect it). A
// claim made before Accounts names none and carries over unchanged, taking
// its Account by ADR-0137 §3 at query time. An Account without an
// Organization is refused: a tombstone names nothing. The Account is an
// account uuid (`accountUuidSchema`), never a Pending key or an address.
export const membershipAssertionEntrySchema = z
  .object({
    organizationUuid: organizationUuidKeySchema.nullable(),
    accountUuid: accountUuidSchema.optional(),
    editedAt: editedAtSchema,
  })
  .refine((entry) => entry.organizationUuid !== null || entry.accountUuid === undefined, {
    message: "a cleared claim names no Account",
    path: ["accountUuid"],
  });
export type MembershipAssertionEntry = z.infer<typeof membershipAssertionEntrySchema>;

// Bounds the fleet's union of assertions, tombstones included — a count of
// SESSIONS, not of Organizations. At the cap the compact file, like a push, is
// ~2.7 MB when every id is a 36-character UUID (137 bytes a live entry) and
// ~5.1 MB when every key is at its schema limit (257 bytes an entry); an
// Account adds at most 80 bytes an entry. The Hub refuses (409) a push whose
// merged union would pass it, and a local set that would grow the file past
// it is refused whole, so every answer fits the wire's cap. Declared here
// rather than in ./hub.ts because the sidecar's PUT body below is bounded by
// it too, and ./hub.ts imports this module.
export const MEMBERSHIP_ASSERTION_DIRECTORY_MAX = 20_000;

// GET /api/organization-assertions — this machine's resolved claims: live
// entries only, no tombstones, no edit times. `assertions` maps each claimed
// session to its Organization, and `accounts` each claim that names an Account
// (a Membership assertion, ADR-0137 §5) to that Account, so Settings ›
// Accounts' Unassign can undo to the very claims it cleared (#672). PUT sets
// or clears claims in bulk.
export const ORGANIZATION_ASSERTIONS_PATH = "/api/organization-assertions";

export const organizationAssertionsResponseSchema = z.object({
  assertions: z.record(sessionIdKeySchema, organizationUuidKeySchema),
  accounts: z.record(sessionIdKeySchema, accountUuidSchema),
});
export type OrganizationAssertionsResponse = z.infer<typeof organizationAssertionsResponseSchema>;

// PUT body: claim every listed session for `organizationUuid`, or clear each
// one's claim (`null`). Duplicates are allowed and collapse to one. A claim
// may name an Account too (ADR-0137 §5's Membership assertion), an account
// uuid as the Membership assertion directory holds it: Settings › Unattributed
// usage's Assign sends one (#639). A clear names none.
export const organizationAssertRequestSchema = z
  .object({
    sessionIds: z.array(sessionIdKeySchema).min(1).max(MEMBERSHIP_ASSERTION_DIRECTORY_MAX),
    organizationUuid: organizationUuidKeySchema.nullable(),
    accountUuid: accountUuidSchema.optional(),
  })
  .refine((body) => body.organizationUuid !== null || body.accountUuid === undefined, {
    message: "a cleared claim names no Account",
    path: ["accountUuid"],
  });
export type OrganizationAssertRequest = z.infer<typeof organizationAssertRequestSchema>;

// PUT 200 body: how many sessions' entries the request wrote — 0 when every
// session already held that claim (or, clearing, held none).
export const organizationAssertResponseSchema = z.object({
  changed: z.number().int().nonnegative(),
});
export type OrganizationAssertResponse = z.infer<typeof organizationAssertResponseSchema>;
