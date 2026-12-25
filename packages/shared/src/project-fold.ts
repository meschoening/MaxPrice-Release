import type { DailyRow } from "./daily";
import { compareRepresentatives, type IdentityIndex } from "./project-identity-index";
import { parentProjectPath, parentProjectSlug, slugToPath } from "./project-path";
import type { ProjectRow } from "./projects";
import { ANTHROPIC_PROVIDER, canonicalProviders } from "./provider";
import { mergeBreakdowns, mergeRows, unionInOrder } from "./rollup";

// ADR-0061 — the client-side project-identity toolbox (ADR-0118): a repository and every
// Claude Code worktree beneath it are ONE project.
//
// The engine and the wire stay slug-exact — a worktree keeps its own slug, its
// own row, and its own events — exactly as the machine axis stays id-exact with
// all alias resolution client-side (ADR-0041). Everything that decides what a
// user sees as one project lives here.
//
// The membership rule itself is in `project-path.ts` (`parentProjectSlug`),
// because the sidecar's `project=` predicate has to agree with it byte for byte:
// selecting a folded group sends the parent slug, and the store widens it to the
// same members this module rolled up. If the two ever disagreed, a group's
// displayed total and its filtered drill-down would silently differ.
//
// ADR-0062 adds a SECOND stage above that fold: parents sharing a Repo
// identity (the same repo checked out in two places, usually on two machines)
// merge into one group. Stage 2 sees PARENT slugs only — worktrees have
// already folded — and an absent context degenerates to stage-1 behavior
// exactly, which is what keeps the golden suites provably inert. ADR-0178 has the
// index place T3 Code worktrees in that second stage, from their paths.

// The fold takes `project-identity-index.ts`'s IdentityIndex directly (ADR-0062
// §5 — answered for PARENT slugs only). A narrower local echo of it lived here
// first, to keep the fold directory-agnostic, but `membersOf` — which
// `canonicalGroupSlug` needs in order to key a group on its representative even
// when only ONE member was observed — had to be added to it, at which point the
// two declarations were character-identical and the narrowness the comment
// claimed no longer existed. A duplicate that cannot diverge is only a second
// place to edit. `project-identity-index.ts` imports nothing from this module, so
// depending on it directly costs no cycle.

// A group is KEYED on a slug picked from the directory's FULL membership
// (`compareRepresentatives`), never from what one payload happened to observe, so
// rows, series, options and the machine × project grid all key one group alike.
// That is the twin-chips guarantee for the machine × project cross: each
// machine's nested map usually observes only ITS checkout, and downstream the
// maps join by slug. A merge target the user picked is that slug
// (`IdentityIndex.representativeOf`); with no members listed it is the best
// observed one.
//
// The PATH is the keyed directory's own, or the best observed one's where the
// range has no usage in it. A group with T3 Code worktrees differs: the index
// names it whole, so no range or filter can put a worktree's name on it
// (ADR-0178).
//
// Generic over the ITEM so a caller picks the anchor OBJECT in one step, and
// `readonly [T, ...T[]]` makes the non-empty precondition the type system's.
function pickRepresentative<T>(
  items: readonly [T, ...T[]],
  slugOf: (item: T) => string,
  identity: IdentityIndex,
): T {
  const [head, ...tail] = items;
  return tail.reduce(
    (a, b) => (compareRepresentatives(slugOf(b), slugOf(a), identity) < 0 ? b : a),
    head,
  );
}

const itself = (s: string): string => s;

// A folded group's slug and path, and the observed member that anchors it (its
// row seeds the sum and its directory leads the list).
function nameGroup<T>(
  key: string,
  observed: readonly [T, ...T[]],
  slugOf: (item: T) => string,
  pathOf: (item: T) => string,
  identity: IdentityIndex,
): { anchor: T; slug: string; path: string } {
  const best = pickRepresentative(observed, slugOf, identity);
  const named = identity.representativeOf(key);
  const [first, ...more] = identity.membersOf(key);
  const slug =
    named?.anchor ??
    (first === undefined ? slugOf(best) : pickRepresentative([first, ...more], itself, identity));
  const keyed = observed.find((item) => slugOf(item) === slug);
  const anchor = keyed ?? best;
  const fixed = named !== null && (keyed === undefined || identity.hasT3Worktrees(key));
  return { anchor, slug, path: fixed ? named.path : pathOf(anchor) };
}

// The directory to display for a group SEEDED by a worktree row — a repository
// worked in only through worktrees, or whose own activity falls outside the
// date range.
//
// Two shapes of `path` reach a worktree row and they need OPPOSITE treatment,
// so the discriminator is path PROVENANCE, never "did stripping shorten it":
//
//   - A real `cwd` (`D:\git\MaxPrice\.claude\worktrees\t8`) — strip the marker.
//   - The sidecar's no-`cwd` fallback, `slugToPath(slug)`
//     (`D//git/MaxPrice//claude/worktrees/t8`): every "." became "-" on the way
//     into the slug and comes back as "/", so `/.claude/worktrees/` simply is
//     not there, `parentProjectPath` returns the string whole, and the group
//     would be displayed and named after the worktree LEAF. Decode the parent
//     slug instead — exact for this shape, since the leaf is all that differs.
//
// "Didn't shorten" cannot tell those apart, because a third shape is common and
// already correct: a worktree bucket whose capture never latched `exact` keeps
// its FIRST `cwd`, routinely the parent repo's REAL path (see the sidecar's
// `engine/project-path.ts`). `parentProjectPath` rightly returns it unchanged,
// and a did-it-shorten rule would swap that real path for a lossy one.
//
// The equality test is provably inert on both real-path shapes: `slugToPath`
// output contains no ".", "\" or ":", while every real worktree path contains
// `.claude` and every real parent path is a genuine cwd.
function worktreeGroupPath(slug: string, path: string, parent: string): string {
  return path === slugToPath(slug) ? slugToPath(parent) : parentProjectPath(path);
}

// One project as the UI understands it: the folded total, plus the directories
// it was folded from.
export type ProjectGroup = {
  // The group's own row — parent slug, parent directory, everything summed.
  // Carries the same shape as any ProjectRow so every existing cell renderer
  // works on it unchanged.
  row: ProjectRow;
  // The rows this was folded from, the project's OWN directory first and its
  // worktrees after (ADR-0061: the own row is the anchor the others branched
  // from, not a peer, so it does not move under sorting).
  //
  // A `members.length === 1` group is an ordinary project with no worktrees. It
  // must render exactly as it did before this existed — no disclosure control,
  // no child, no name repeated beneath itself.
  members: ProjectRow[];
  // The members that are T3 Code worktrees, by slug; absent when none is. Only
  // the fold can tell: their slugs do not show it (ADR-0178).
  t3Worktrees?: ReadonlySet<string>;
};

// Whether a member is a directory of its own rather than a worktree of either
// layout.
function isCheckout(g: Pick<ProjectGroup, "t3Worktrees">, m: ProjectRow): boolean {
  return parentProjectSlug(m.slug) === m.slug && g.t3Worktrees?.has(m.slug) !== true;
}

// A group's parent slug, as `pickRepresentative`'s `slugOf`.
const groupSlug = (g: ProjectGroup): string => g.row.slug;

function minDefined(a: string | undefined, b: string | undefined): string | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return a < b ? a : b;
}

function maxStr(a: string, b: string): string {
  return a > b ? a : b;
}

// Sum a member into a group's accumulating row. Every field folds by the rule
// its meaning demands: counts and money add, activity dates take their extreme,
// label arrays union, per-model breakdowns merge.
//
// `sessions` adds rather than deduping because sessions are partitioned BY slug
// upstream — one session belongs to exactly one project directory — so the
// counts are over disjoint sets and summing them is exact, not an estimate.
function absorb(into: ProjectRow, m: ProjectRow): ProjectRow {
  return {
    ...into,
    costRange: into.costRange + m.costRange,
    totalTokens: into.totalTokens + m.totalTokens,
    inputTokens: into.inputTokens + m.inputTokens,
    outputTokens: into.outputTokens + m.outputTokens,
    cacheCreationTokens: into.cacheCreationTokens + m.cacheCreationTokens,
    cacheReadTokens: into.cacheReadTokens + m.cacheReadTokens,
    modelsUsed: unionInOrder(into.modelsUsed, m.modelsUsed),
    machines: unionInOrder(into.machines, m.machines),
    organizations: unionInOrder(into.organizations, m.organizations),
    modelBreakdowns: mergeBreakdowns(into.modelBreakdowns, m.modelBreakdowns),
    lastActivity: maxStr(into.lastActivity, m.lastActivity),
    sessions: into.sessions + m.sessions,
    ...(minDefined(into.firstActivity, m.firstActivity) !== undefined
      ? { firstActivity: minDefined(into.firstActivity, m.firstActivity) }
      : {}),
    ...foldedProviders(into, m),
  };
}

// The Providers of two folded rows (ADR-0156 §6): a row with none is all
// Claude's, and the union stays absent while it is Claude's alone.
function foldedProviders(a: ProjectRow, b: ProjectRow): Pick<ProjectRow, "providers"> {
  if (a.providers === undefined && b.providers === undefined) return {};
  const union = canonicalProviders([
    ...(a.providers ?? [ANTHROPIC_PROVIDER]),
    ...(b.providers ?? [ANTHROPIC_PROVIDER]),
  ]);
  return union.length === 1 && union[0] === ANTHROPIC_PROVIDER ? {} : { providers: union };
}

// Fold a project list so each repository appears once, carrying its worktrees'
// spend. Groups come back in first-appearance order of their parent slug;
// callers sort (the tables by column, Filters' Projects list by cost). With
// an identity context, a second stage then merges parents sharing a Repo
// identity (ADR-0062); `undefined` is exactly today's stage-1 behavior.
export function foldProjectRows(
  rows: readonly ProjectRow[],
  identity?: IdentityIndex,
): ProjectGroup[] {
  const byParent = new Map<string, ProjectGroup>();

  for (const r of rows) {
    const parent = parentProjectSlug(r.slug);
    const isOwn = parent === r.slug;
    const existing = byParent.get(parent);

    if (!existing) {
      byParent.set(parent, {
        // Seed from this member, then re-key onto the parent. When the seed IS
        // a worktree — a repository worked in only through worktrees, or whose
        // own activity falls outside the date range — the group's directory is
        // derived from the worktree's path by `worktreeGroupPath`, which is
        // where the two path provenances part company.
        //
        // For a REAL path that derivation is exact rather than a guess:
        // `slugFromPath(parentProjectPath(p))` is provably the same string as
        // `parentProjectSlug(slugFromPath(p))` (pinned in packages/shared).
        // That commute is scoped to real paths deliberately — it demonstrably
        // fails for a slug-DECODED one, which is the whole reason
        // `worktreeGroupPath` branches on provenance instead.
        row: {
          ...r,
          slug: parent,
          path: isOwn ? r.path : worktreeGroupPath(r.slug, r.path, parent),
        },
        members: [r],
      });
      continue;
    }

    existing.row = absorb(existing.row, r);
    if (isOwn) {
      // The own row also supplies the group's real directory, replacing any
      // path derived from a worktree that happened to be seen first.
      existing.row.path = r.path;
      existing.members.unshift(r);
    } else {
      existing.members.push(r);
    }
  }

  if (identity === undefined) return [...byParent.values()];

  // Stage 2 (ADR-0062 §5, ADR-0178): merge parent groups sharing a key.
  //
  // `[ProjectGroup, ...ProjectGroup[]]`, not `ProjectGroup[]`: the literal at
  // the `set` site is what proves each list non-empty to the type checker, so
  // the anchor pick below needs no cast and no runtime guard.
  const byKey = new Map<string, [ProjectGroup, ...ProjectGroup[]]>();
  for (const g of byParent.values()) {
    const key = identity.keyOf(g.row.slug);
    const list = byKey.get(key);
    if (list) list.push(g);
    else byKey.set(key, [g]);
  }
  const out: ProjectGroup[] = [];
  for (const [key, list] of byKey) {
    const { anchor, slug, path } = nameGroup(key, list, groupSlug, (g) => g.row.path, identity);
    const rest = list.filter((g) => g !== anchor);
    // `absorb` spreads `into` first, so the anchor's fields survive the summing.
    let row = anchor.row;
    for (const g of rest) row = absorb(row, g.row);
    if (row.slug !== slug || row.path !== path) row = { ...row, slug, path };
    const t3Worktrees = new Set(list.map(groupSlug).filter((s) => identity.isT3Worktree(s)));
    const marked = t3Worktrees.size > 0 ? { t3Worktrees } : {};
    // Members: every checkout-own row leads (the anchor's first, the others by
    // slug), then all worktrees in the same checkout order.
    const owns = [anchor, ...rest.sort((a, b) => (a.row.slug < b.row.slug ? -1 : 1))];
    const all = owns.flatMap((g) => g.members);
    const members = [
      ...all.filter((m) => isCheckout(marked, m)),
      ...all.filter((m) => !isCheckout(marked, m)),
    ];
    out.push({ row, members, ...marked });
  }
  return out;
}

// A group's members split the way a tree table wants them: checkout-own
// directories lead and never sort (the representative's first — the order
// `members` already carries), worktrees follow and do. Generalized from one
// pinned own row to N by ADR-0062: a merged group leads with EVERY checkout's
// own directory.
//
// Worktrees are both layouts': `.claude/worktrees` ones and T3 Code's.
//
// The lead is empty for a group with no own row — a repository worked in only
// through worktrees. Nothing is invented to stand in for it; there simply is no
// spend outside the worktrees to show.
export function groupChildren(g: ProjectGroup): { lead: ProjectRow[]; rest: ProjectRow[] } {
  return {
    lead: g.members.filter((m) => isCheckout(g, m)),
    rest: g.members.filter((m) => !isCheckout(g, m)),
  };
}

// Whether a row has enough children to be worth disclosing. The single source
// of this rule: the Desktop's Projects list (`projects-list.ts`) decides
// whether a row has folders to open and so draws a chevron, and the
// Headless client's `projects` report decides whether to print child
// lines, and they MUST agree — disagreement renders either a control that
// opens nothing or children with no control to close them.
//
// Two invariants live in the ">1", and both are load-bearing:
//   - A project whose only member is its own directory is not a tree. It must
//     render exactly as it did before trees existed: no control, no child row
//     repeating its own name beneath it.
//   - The count is of the FULL child set, never the search-filtered one.
//     "This project has no worktrees" is a property of the project, not of what
//     the current search happened to match. Counting the filtered set was a
//     bug of the Desktop's retired tree table: a search matching exactly one
//     worktree left one child, looked identical to a worktree-less project, and
//     shut the row on the very search that should have opened it.
export function hasDisclosableChildren(children: {
  lead: readonly unknown[];
  rest: readonly unknown[];
}): boolean {
  return children.lead.length + children.rest.length > 1;
}

// --- chart series ------------------------------------------------------------

// The per-project series shape both chart paths normalize to before composing:
// `/api/daily-by-project`'s instances map and `/api/intraday`'s `byProject`
// entries alike.
export type ProjectSeriesEntry = { path: string; rows: DailyRow[] };

// A series entry with its slug carried alongside — the record shape the
// identity stage buckets, so its anchor pick works on objects rather than on
// slugs it would then have to look back up. Local to this module: nothing
// outside it ever sees a series as anything but a keyed record.
type SeriesPair = readonly [slug: string, entry: ProjectSeriesEntry];

const pairSlug = (p: SeriesPair): string => p[0];

// Fold per-project chart series onto their repositories — and, with an
// identity context, onto their Repo identities (ADR-0062): a second pass
// merges parents sharing `keyOf`, keyed on the representative parent slug,
// which is what collapses the twin legend chips.
//
// This runs BEFORE top-N ranking, which is the point rather than an
// implementation detail: unfolded, one repository's dozen worktrees competed for
// the top-N slots individually and could crowd every other project out of the
// chart while each looking too small to matter.
export function foldProjectSeries(
  entries: Record<string, ProjectSeriesEntry>,
  identity?: IdentityIndex,
): Record<string, ProjectSeriesEntry> {
  const out: Record<string, ProjectSeriesEntry> = {};
  for (const [slug, entry] of Object.entries(entries)) {
    const parent = parentProjectSlug(slug);
    const isOwn = parent === slug;
    const existing = out[parent];
    if (!existing) {
      out[parent] = {
        // Same seed rule, and same provenance branch, as the row fold's — the
        // two must name a worktree-only group identically or a legend chip and
        // its table row would disagree.
        path: isOwn ? entry.path : worktreeGroupPath(slug, entry.path, parent),
        rows: entry.rows.map((r) => ({ ...r })),
      };
      continue;
    }
    out[parent] = {
      // Prefer the project's own directory over one derived from a worktree.
      path: isOwn ? entry.path : existing.path,
      rows: mergeRows(existing.rows, entry.rows),
    };
  }
  if (identity === undefined) return out;

  // Stage 2: parents sharing a key merge under the group's own slug and path,
  // by the same rule as foldProjectRows (`nameGroup`), so a chart series and its
  // table row always agree about both. Neither depends on which members this map
  // observed: two machines' nested maps, each holding only its own checkout,
  // still key one repo identically, which is what joins them into one project
  // value (and one legend chip) downstream.
  //
  // The buckets hold [slug, entry] PAIRS rather than slugs, for the same reason
  // the row fold's hold groups: the anchor is picked as an object, and the tuple
  // element type proves non-emptiness at the `set` site.
  const byKey = new Map<string, [SeriesPair, ...SeriesPair[]]>();
  for (const [slug, entry] of Object.entries(out)) {
    const key = identity.keyOf(slug);
    const list = byKey.get(key);
    if (list) list.push([slug, entry]);
    else byKey.set(key, [[slug, entry]]);
  }
  const folded: Record<string, ProjectSeriesEntry> = {};
  for (const [key, list] of byKey) {
    const { anchor, slug, path } = nameGroup(key, list, pairSlug, (p) => p[1].path, identity);
    let rows = anchor[1].rows;
    for (const pair of list) if (pair !== anchor) rows = mergeRows(rows, pair[1].rows);
    folded[slug] = { path, rows };
  }
  return folded;
}

// Fold the per-project sub-maps nested inside per-machine series entries — the
// machine × project cross. The machine level is untouched; only each machine's
// project map folds (worktrees AND, given a context, Repo identities), so a
// machine's spend on any checkout of a repository lands on that machine's row
// for the repository rather than on a series of its own.
export function foldMachineProjectSeries<
  T extends { projects?: Record<string, ProjectSeriesEntry> },
>(entries: Record<string, T>, identity?: IdentityIndex): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [id, entry] of Object.entries(entries)) {
    out[id] = entry.projects
      ? { ...entry, projects: foldProjectSeries(entry.projects, identity) }
      : entry;
  }
  return out;
}
