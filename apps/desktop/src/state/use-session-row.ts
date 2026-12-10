import type { ReportQueryInput, SessionRow } from "@maxprice/shared";
import { useAllMembershipsScope } from "./use-all-memberships-scope";
import { useSessions } from "./use-sessions";
import { useSettings } from "./use-settings";

// The ⌘K finder's haystack (ADR-0159 §4): every session and project of all
// time under every tracked Membership, with no filter and never the Account
// filter (#620's review, `lib/finder.ts`).
export function useAllTimeReportInput(): ReportQueryInput {
  const { data: settings } = useSettings();
  return {
    since: undefined,
    until: undefined,
    mode: settings?.costMode ?? "auto",
    tz: settings?.timezone,
    ...useAllMembershipsScope(),
    projects: [],
    models: [],
    machines: [],
  };
}

// The detail page's identity lookup. The session-events summary frame
// deliberately carries no project path (frozen wire, ADR-0012), but the
// strip and the page's heading want one. `/api/sessions` reports it
// (`SessionRow.path`, ADR-0009), so look the row up in the finder's haystack:
// all time and unfiltered, so a session the finder opens, however old, has its
// row (ADR-0159's consequence: Session detail looks its session up without a
// range), and the same cache entry, warm when opened from the finder.
export function useSessionRow(sessionId: string): SessionRow | undefined {
  const { data: settings } = useSettings();
  const query = useSessions(useAllTimeReportInput(), { enabled: settings !== undefined });
  return query.data?.sessions.find((s) => s.sessionId === sessionId);
}
