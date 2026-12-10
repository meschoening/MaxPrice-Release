import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { hubAppStatus, type HubAppStatus } from "@maxprice/shared";
import { fetchHubStatus, hubStatusQueryKey } from "@/lib/hub-api";

// The query's options, apart from the hook for their test: the two load-bearing
// flags below are what keep the hidden popout writing the tray.
export function hubStatusQueryOptions() {
  return {
    queryKey: hubStatusQueryKey(),
    queryFn: ({ signal }: { signal?: AbortSignal }) => fetchHubStatus(signal),
    refetchInterval: 30_000, // backstop if the SSE channel drops
    // LOAD-BEARING, do not strip (ADR-0049, re-aimed by ADR-0050). Both hub
    // windows are hidden as their NORMAL state — the console closes to tray,
    // the popout only ever hides — and the hidden popout is the tray tooltip's
    // one writer, composed from THIS query; it must also open already showing
    // current chips. TanStack gates its interval fetch on
    // `refetchIntervalInBackground || focusManager.isFocused()`, and
    // `isFocused()` is `document.visibilityState !== "hidden"`; without this
    // flag the poll would stop exactly in the fault case, freezing `status` /
    // `isError` and pinning the tooltip on a stale reading (in either
    // direction). It is a loopback GET, so polling while hidden costs nothing.
    //
    // The console shares this hook, so a hidden console also keeps polling —
    // no reader, and it is deliberately NOT gated behind an option. The cost is
    // one loopback GET per 30s per hidden webview, on top of an SSE-driven
    // refetch that already fires about once a minute; nothing expensive hangs
    // off it (the `netsh` firewall check is `useFirewallCheck`, which is
    // focus-driven with no interval). An accepted no-op, and the same flag is
    // what keeps the popout's rows warm before it is ever shown.
    //
    // Honest caveat: hidden-page timer throttling can stretch the interval, so
    // this bounds staleness in practice rather than guaranteeing 30s — fast
    // detection comes from `useHubStream`'s `onDisconnect` invalidation.
    refetchIntervalInBackground: true,
    // LOAD-BEARING for the same reason (Map 9, #757): no retry. TanStack's
    // retryer holds a retry until the page is visible again (`canContinue`
    // asks `focusManager.isFocused()`), so in the hidden popout a failed fetch
    // never reached `isError`: a dead daemon left the tray reading online until
    // someone opened the popout. Seen on macOS, whose hidden popout reports
    // `hidden`. The 30s interval, and the stream's `onDisconnect`
    // invalidation, are the retry. A loopback fetch fails only when the daemon
    // isn't answering, and `getHubUrl` already waits out its start. Windows
    // takes it too, as does the console: one failed fetch now reads Not
    // responding at once, where the client default's one retry absorbed it.
    retry: false,
  } as const;
}

// The status with its Accounts split by Provider (`hubAppStatus`, ADR-0168
// §8): every card, the Popout's rows and the tray tooltip read it here,
// Claude's in `accounts` and ChatGPT's in `chatgpt`.
export function useHubStatus(): UseQueryResult<HubAppStatus> {
  return useQuery({ ...hubStatusQueryOptions(), select: hubAppStatus });
}
