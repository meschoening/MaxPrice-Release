import { useSearchParams } from "react-router-dom";
import type { CostMode, ScopeQueryParams } from "@maxprice/shared";
import { useSettings } from "@/state/use-settings";
import { useScope } from "@/state/use-scope";
import { useAllMembershipsScope } from "@/state/use-all-memberships-scope";
import { useMachineAxis } from "@/state/use-machine-axis";
import { useSessionEvents } from "@/state/use-session-events";
import { isUnfilteredSession } from "@/lib/finder";
import { useModelFilter } from "./use-model-filter";

// The empty filter list, shared so an unfiltered page keeps one identity.
const NO_FILTER: string[] = [];

export interface SessionStreamInput {
  costMode: CostMode;
  scope: ScopeQueryParams;
  models: string[];
  machines: string[];
  // Whether the page was opened from Find, which shows the session whole.
  unfiltered: boolean;
}

// What Session detail's stream answers (ADR-0167 §11): the cost mode, and the
// Scope and the Model and Machine filters (ADR-0017, ADR-0041 M6, ADR-0106),
// unless Find opened the page, which ignores Filters and shows every tracked
// Membership (`finderSessionPath`, #640).
export function useSessionStreamInput(): SessionStreamInput {
  const { data: settings } = useSettings();
  const { params: filterScope } = useScope();
  const filterModels = useModelFilter();
  const machineAxis = useMachineAxis();
  const [searchParams] = useSearchParams();
  const unfiltered = isUnfilteredSession(searchParams);
  const allScope = useAllMembershipsScope();
  return {
    costMode: settings?.costMode ?? "auto",
    scope: unfiltered ? allScope : filterScope,
    models: unfiltered ? NO_FILTER : filterModels,
    machines: unfiltered ? NO_FILTER : machineAxis.machineParams,
    unfiltered,
  };
}

// The session's stream. The page and its head both read it; TanStack shares
// one query, so one stream feeds both.
export function useSessionStream(sessionId: string): ReturnType<typeof useSessionEvents> {
  const input = useSessionStreamInput();
  return useSessionEvents(sessionId, input.costMode, input.models, input.machines, input.scope);
}
