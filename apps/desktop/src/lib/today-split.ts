import {
  abbreviate,
  ACCOUNT_NOT_KNOWN,
  accountLabel,
  apportionCents,
  displayedCents,
  formatCost,
  machineColor,
  machineName,
  organizationLabel,
  PROVIDER_NAMES,
  PROVIDERS,
  resolveMachineTarget,
  TOKEN_CATEGORIES,
  TOKEN_CATEGORY_LABELS,
  TOKEN_COLORS,
  type DailyRow,
  type FoldedMachine,
  type MachineDirectoryEntry,
  type MembershipTotal,
  type Provider,
} from "@maxprice/shared";
import { familyShares } from "./live-lists";
import type { SplitRule } from "./money-split";
import type { TodayHalf } from "@/state/filters";

// The Today tile's lower half (ADR-0165 §2), as pure data; `today-tile.tsx`
// draws it. One split of the day, a thin stacked bar over its key, chosen on
// the tile: Token types (the default) splits the tokens; Accounts, Machines and
// Models split the cost, and Providers does while the Scope spans both
// Providers (#801, ADR-0168 §6).
//
// The tile's figure is never computed here: it stays the day row's exact
// total (ADR-0020). A cost half's key prints the tile's displayed cents
// apportioned by largest remainder, so its amounts always sum to the figure
// to the cent; its bar's widths are the exact values.

export const TODAY_HALVES: ReadonlyArray<{ half: TodayHalf; label: string }> = [
  { half: "tokens", label: "Token types" },
  { half: "accounts", label: "Accounts" },
  { half: "machines", label: "Machines" },
  { half: "models", label: "Models" },
  { half: "providers", label: "Providers" },
];

// The key names this many parts once there are more than one past it; the
// rest fold into one `N more` line with their sum (ADR-0165 §2).
export const KEY_TOP = 3;

export type SplitPart = {
  key: string;
  label: string;
  // A CSS colour; the folded rest and the not-known part draw neutral.
  color: string;
  // The bar's width: exact dollars, or tokens.
  value: number;
  // What the key prints.
  text: string;
  title?: string;
  kind?: "rest" | "unknown";
};

// The halves the tile offers (ADR-0165 §2): a choice with one value is left
// out. Token types and Models are always offered; Accounts and Machines while
// their split of the day has two or more parts.
// Providers while the Scope spans both Providers, the Provider switch on All
// (ADR-0168 §6).
export function offeredHalves(input: {
  accounts: number;
  machines: number;
  providers?: boolean;
}): TodayHalf[] {
  return TODAY_HALVES.map((h) => h.half).filter((half) => {
    if (half === "accounts") return input.accounts > 1;
    if (half === "machines") return input.machines > 1;
    if (half === "providers") return input.providers === true;
    return true;
  });
}

// A remembered choice that is no longer offered shows Token types.
export function resolveHalf(chosen: TodayHalf, offered: readonly TodayHalf[]): TodayHalf {
  return offered.includes(chosen) ? chosen : "tokens";
}

export function halfLabel(half: TodayHalf): string {
  return TODAY_HALVES.find((h) => h.half === half)?.label ?? "";
}

// The day's tokens by type, in the chart's legend order.
export function tokenParts(row: DailyRow | null): SplitPart[] {
  if (row === null) return [];
  const count: Record<(typeof TOKEN_CATEGORIES)[number], number> = {
    output: row.outputTokens,
    input: row.inputTokens,
    cacheCreate: row.cacheCreationTokens,
    cacheRead: row.cacheReadTokens,
  };
  return fold(
    TOKEN_CATEGORIES.filter((c) => count[c] > 0).map((c) => ({
      key: c,
      label: TOKEN_CATEGORY_LABELS[c],
      color: TOKEN_COLORS[c],
      value: count[c],
      text: abbreviate(count[c]),
    })),
    (sum) => abbreviate(sum),
  );
}

// A cost split's part before apportioning; `kind` for one with no colour of
// its own (an Account or Organization not known).
type CostPart = {
  key: string;
  label: string;
  color: string;
  usd: number;
  kind?: SplitPart["kind"];
};

// A cost split's parts, most first, with the tile's displayed cents
// apportioned across them by largest remainder, so the key sums to the figure
// to the cent; more than four fold to the three largest and `N more`, a part
// not known ranked like any other. The bar's widths are the exact values, and
// each part's title carries its exact figure.
function costParts(totalUsd: number, parts: readonly CostPart[]): SplitPart[] {
  const totalCents = displayedCents(totalUsd);
  const ranked = parts
    .filter((p) => p.usd > 0)
    .sort(
      (a, b) =>
        b.usd - a.usd ||
        // At equal cost a part not known goes after the named ones.
        Number(a.kind === "unknown") - Number(b.kind === "unknown") ||
        a.label.localeCompare(b.label) ||
        a.key.localeCompare(b.key),
    );
  if (totalCents <= 0 || ranked.length === 0) return [];
  const cents = apportionCents(
    totalCents,
    ranked.map((p) => p.usd),
  );
  const split: SplitPart[] = ranked.map((p, i) => ({
    key: p.key,
    label: p.label,
    color: p.color,
    value: p.usd,
    text: formatCost(cents[i]! / 100),
    title: `${p.label}: ${formatCost(cents[i]! / 100)} (exact ${exactText(p.usd)})`,
    ...(p.kind !== undefined ? { kind: p.kind } : {}),
  }));
  return fold(split, (_sum, folded) =>
    formatCost(folded.reduce((sum, p) => sum + cents[split.indexOf(p)]!, 0) / 100),
  );
}

// The exact dollars, unrounded, for a part's title.
export function exactText(usd: number): string {
  const text = String(usd);
  return `$${/e/i.test(text) ? usd.toFixed(12) : text}`;
}

// The day's cost by Model family, most first. A model no family names reads
// as `Other models`, last.
export function modelParts(row: DailyRow | null): SplitPart[] {
  if (row === null) return [];
  return costParts(
    row.totalCost,
    familyShares(row.modelBreakdowns).map((f) => ({
      key: f.family,
      label: f.family === "Unknown" ? "Other models" : f.family,
      color: f.color,
      usd: f.usd,
    })),
  );
}

// One machine's share of the day (the fleet's machines, folded through the
// directory by the caller).
export type MachineDay = { key: string; label: string; color: string; usd: number };

export function machineParts(totalUsd: number, machines: readonly MachineDay[]): SplitPart[] {
  return costParts(totalUsd, machines);
}

// The day per machine from `/api/daily-by-machine`'s entries: each id folded
// into the machine it was merged into (ADR-0041), named and coloured from the
// directory as the chart's machine axis is.
export function machineDays(
  entries: Readonly<Record<string, { rows: readonly DailyRow[] }>>,
  directory: MachineDirectoryEntry[],
  folded: FoldedMachine[],
): MachineDay[] {
  const byTarget = new Map<string, MachineDay>();
  for (const [id, entry] of Object.entries(entries)) {
    const usd = entry.rows.reduce((s, r) => s + r.totalCost, 0);
    if (usd <= 0) continue;
    const target = resolveMachineTarget(id, directory);
    const day = byTarget.get(target);
    if (day !== undefined) day.usd += usd;
    else
      byTarget.set(target, {
        key: target,
        label: machineName(target, directory),
        color: machineColor(target, folded, directory),
        usd,
      });
  }
  return [...byTarget.values()];
}

// The Providers half (ADR-0168 §6): two flat parts in the marks' own colours,
// orange for Claude and the text colour for ChatGPT, in the Providers' order,
// each named and priced. `usd` is each Provider's share of the day as the
// sidecar sums it under that Provider's share of the Scope; the tile's
// displayed cents are apportioned across them by largest remainder, so the
// two always sum to the figure to the cent (ADR-0020). A Provider with no
// cost today draws no part. While either Provider's figure is not in
// (`undefined`: loading, or its request failed) there are no parts, the
// half's loading state as the other halves show theirs: only a loaded 0 is
// no cost, never a figure still to come.
export const PROVIDER_PART_COLORS: Readonly<Record<Provider, string>> = {
  anthropic: "var(--mark-claude)",
  openai: "var(--text)",
};

export function providerParts(
  totalUsd: number,
  usd: Readonly<Record<Provider, number | undefined>>,
): SplitPart[] {
  const totalCents = displayedCents(totalUsd);
  if (PROVIDERS.some((p) => usd[p] === undefined)) return [];
  const loaded = usd as Readonly<Record<Provider, number>>;
  const shown = PROVIDERS.filter((p) => loaded[p] > 0);
  if (totalCents <= 0 || shown.length === 0) return [];
  const cents = apportionCents(
    totalCents,
    shown.map((p) => loaded[p]),
  );
  return shown.map((p, i) => ({
    key: p,
    label: PROVIDER_NAMES[p],
    color: PROVIDER_PART_COLORS[p],
    value: loaded[p],
    text: formatCost(cents[i]! / 100),
    title: `${PROVIDER_NAMES[p]}: ${formatCost(cents[i]! / 100)} (exact ${exactText(loaded[p])})`,
  }));
}

// The palette a Membership split walks, by rank (the approved prototype's).
const MEMBERSHIP_COLORS = ["var(--proj-3)", "var(--proj-6)", "var(--proj-2)", "var(--proj-4)"];

// The words for usage that resolves to no Organization (only a machine with
// no Home holds it).
export const ORGANIZATION_NOT_KNOWN = "Organization not known";

// The Accounts half: the day's cost, a part per Membership (ADR-0165 §2),
// from `/api/membership-totals`. A part is named by its Organization, and by
// its Account too while the Scope's Memberships span Accounts (`rule`
// "account"), as Limits' rows are; usage with no Account or no Organization
// known is a part of its own, hatched.
export function membershipParts(
  rows: readonly MembershipTotal[] | undefined,
  totalUsd: number,
  names: {
    rule: SplitRule;
    accounts: readonly { key: string; label: string }[];
    organizationLabels: ReadonlyMap<string, string>;
  },
): SplitPart[] {
  if (names.rule === "none" || rows === undefined) return [];
  const accountLabels = new Map(names.accounts.map((a) => [a.key, a.label]));
  const byMembership = new Map<string, CostPart>();
  for (const row of rows) {
    const key = `${row.organizationUuid ?? "-"}~${row.accountUuid ?? "-"}`;
    const part = byMembership.get(key);
    if (part !== undefined) {
      part.usd += row.costUSD;
      continue;
    }
    const org =
      row.organizationUuid === null
        ? ORGANIZATION_NOT_KNOWN
        : organizationLabel(names.organizationLabels, row.organizationUuid);
    const account =
      row.accountUuid === null
        ? ACCOUNT_NOT_KNOWN
        : (accountLabels.get(row.accountUuid) ?? accountLabel(row.accountUuid, null));
    const unknown = row.organizationUuid === null || row.accountUuid === null;
    byMembership.set(key, {
      key,
      label: names.rule === "account" ? `${org} · ${account}` : org,
      color: "",
      usd: row.costUSD,
      ...(unknown ? { kind: "unknown" as const } : {}),
    });
  }
  // Colours by rank among the known parts, so the largest takes the first.
  const known = [...byMembership.values()]
    .filter((p) => p.kind === undefined && p.usd > 0)
    .sort((a, b) => b.usd - a.usd);
  known.forEach((p, rank) => {
    p.color = MEMBERSHIP_COLORS[rank % MEMBERSHIP_COLORS.length]!;
  });
  return costParts(totalUsd, [...byMembership.values()]);
}

// More than four parts show the three largest and the rest as one line.
function fold(
  parts: SplitPart[],
  restText: (sum: number, folded: SplitPart[]) => string,
): SplitPart[] {
  if (parts.length <= KEY_TOP + 1) return parts;
  const rest = parts.slice(KEY_TOP);
  const sum = rest.reduce((s, p) => s + p.value, 0);
  return [
    ...parts.slice(0, KEY_TOP),
    {
      key: "more",
      label: `${rest.length} more`,
      color: "",
      value: sum,
      text: restText(sum, rest),
      kind: "rest",
    },
  ];
}
