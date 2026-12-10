import {
  deriveProjectName,
  deriveProjectPath,
  groupChildren,
  hasDisclosableChildren,
  type ProjectGroup,
  type ProjectRow,
  type SessionRow,
} from "@maxprice/shared";

// The Projects list (ADR-0167 §3, §5): which lines it draws for the folded
// projects, the sort, the search text and the projects the reader opened.
// Pure, so the rules are testable without the page's queries.

export type ProjectSortKey = "name" | "cost" | "last";
export type ProjectSort = { key: ProjectSortKey; dir: "asc" | "desc" };

// Costliest first (ADR-0167 §3).
export const DEFAULT_PROJECT_SORT: ProjectSort = { key: "cost", dir: "desc" };

// A column title clicked: the same column flips, another starts at its own
// natural order, names A to Z and figures largest first.
export function nextProjectSort(current: ProjectSort, key: ProjectSortKey): ProjectSort {
  if (current.key === key) return { key, dir: current.dir === "desc" ? "asc" : "desc" };
  return { key, dir: key === "name" ? "asc" : "desc" };
}

function compare(a: ProjectRow, b: ProjectRow, sort: ProjectSort): number {
  const nameOrder = deriveProjectName(a.path).localeCompare(deriveProjectName(b.path));
  const by =
    sort.key === "name"
      ? nameOrder
      : sort.key === "cost"
        ? a.costRange - b.costRange
        : a.lastActivity.localeCompare(b.lastActivity);
  return (sort.dir === "asc" ? by : -by) || nameOrder || a.slug.localeCompare(b.slug);
}

// A folder's row id. A project's own folder carries the project's slug, and a
// list needs one id per line, so a folder's id is prefixed and a project's
// stays its bare slug: the id `?selected=` holds and Open in Live reads.
export function folderRowId(slug: string): string {
  return `wt:${slug}`;
}

// Session ids are matched from this many characters: a shorter needle would
// list a session under nearly every project.
export const SESSION_MATCH_MIN = 3;

export type ProjectListLine =
  | {
      kind: "project";
      id: string;
      group: ProjectGroup;
      // Whether the row has folders to open (`hasDisclosableChildren`).
      folders: boolean;
      open: boolean;
      // The sessions whose id the search matched, listed under the row.
      sessions: SessionRow[];
    }
  | { kind: "folder"; id: string; parentId: string; row: ProjectRow };

export type ProjectListView = {
  lines: ProjectListLine[];
  // The projects listed.
  count: number;
};

const matches = (needle: string, row: ProjectRow): boolean =>
  row.path.toLowerCase().includes(needle) ||
  deriveProjectName(row.path).toLowerCase().includes(needle) ||
  deriveProjectPath(row.path).toLowerCase().includes(needle);

// The list's lines (ADR-0167 §5). The search matches a project's name or path,
// a folder's name or path, and a session id. A project matched by a folder
// alone opens to the matching folders; a matching session id is listed under
// its project. With no search, a project shows its folders when opened.
// `closed` holds the projects the reader closed while a search held them open.
export function projectListView(opts: {
  groups: readonly ProjectGroup[];
  sort: ProjectSort;
  search: string;
  opened: ReadonlySet<string>;
  closed?: ReadonlySet<string>;
  sessionsBySlug: ReadonlyMap<string, readonly SessionRow[]>;
}): ProjectListView {
  const needle = opts.search.trim().toLowerCase();
  const lines: ProjectListLine[] = [];
  let count = 0;
  const sorted = [...opts.groups].sort((a, b) => compare(a.row, b.row, opts.sort));
  for (const group of sorted) {
    const children = groupChildren(group);
    const folders = hasDisclosableChildren(children);
    const all = [...children.lead, ...[...children.rest].sort((a, b) => compare(a, b, opts.sort))];
    const id = group.row.slug;
    let shown = all;
    let open = folders && opts.opened.has(id);
    let sessions: SessionRow[] = [];
    if (needle !== "") {
      const own = matches(needle, group.row);
      const hitFolders = folders ? all.filter((m) => matches(needle, m)) : [];
      if (needle.length >= SESSION_MATCH_MIN) {
        sessions = group.members
          .flatMap((m) => opts.sessionsBySlug.get(m.slug) ?? [])
          .filter((s) => s.sessionId.toLowerCase().includes(needle))
          .sort((a, b) => b.totalCost - a.totalCost || a.sessionId.localeCompare(b.sessionId));
      }
      if (!own && hitFolders.length === 0 && sessions.length === 0) continue;
      if (!own && hitFolders.length > 0 && !open && opts.closed?.has(id) !== true) {
        open = true;
        shown = hitFolders;
      }
    }
    count += 1;
    lines.push({ kind: "project", id, group, folders, open, sessions });
    if (open) {
      for (const row of shown) {
        lines.push({ kind: "folder", id: folderRowId(row.slug), parentId: id, row });
      }
    }
  }
  return { lines, count };
}
