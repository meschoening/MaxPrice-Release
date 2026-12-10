import type { SessionRow } from "@maxprice/shared";

// The Projects panel's session list (#640, ADR-0167 §4): the sessions of the
// chosen row, the costliest five or every one. Pure, so the rules are testable
// without the page's queries.
//
// A session is NOT a slice of its project's range stats. `/api/sessions`
// keeps a session when its LAST request falls in the range and reports the
// WHOLE session's cost (engine `sessions.ts`, whole-session windowing), while
// every ProjectRow stat answers only the range (ADR-0068). So the list never
// claims to sum to the project's cost; its count says only how many sessions
// end in range.
//
// Slugs: a session is filed under the project directory (`projectSlug`, the
// JSONL directory name) of its first event, and a ProjectRow's `slug` is that
// same directory name, so the two index into one another directly.

export const TOP_SESSIONS = 5;

// The Projects page's sessions by project slug, each list in the response's
// order.
export function indexSessionsBySlug(sessions: readonly SessionRow[]): Map<string, SessionRow[]> {
  const out = new Map<string, SessionRow[]>();
  for (const s of sessions) {
    const list = out.get(s.projectPath);
    if (list === undefined) out.set(s.projectPath, [s]);
    else list.push(s);
  }
  return out;
}

// Every session filed under any of `slugs`, costliest first. Ties go to the
// later last activity, then the id, so the order never depends on which
// member directory a session came from.
export function sessionsOfSlugs(
  index: ReadonlyMap<string, SessionRow[]>,
  slugs: readonly string[],
): SessionRow[] {
  const out: SessionRow[] = [];
  for (const slug of new Set(slugs)) out.push(...(index.get(slug) ?? []));
  return out.sort(
    (a, b) =>
      b.totalCost - a.totalCost ||
      b.lastActivity.localeCompare(a.lastActivity) ||
      a.sessionId.localeCompare(b.sessionId),
  );
}
