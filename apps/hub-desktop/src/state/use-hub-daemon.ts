import { hubDaemonState, type HubAppStatus, type HubDaemonState } from "@maxprice/shared";
import { useFirewallCheck } from "@/state/use-firewall";
import { useHubDaemonExited } from "@/state/use-hub-daemon-exited";
import { useHubStatus } from "@/state/use-hub-status";

// The Hub's state as the console's header and Needs attention read it
// (`hubDaemonState`), with the status the cards draw from. One derivation, so
// a card never disagrees with the header about whether its rows are fresh.
//
// A daemon that has never answered stays failed while the next poll runs:
// TanStack Query puts a query that holds no data back to `pending` whenever a
// fetch starts, so `isError` alone would bring back Starting… and drop
// Restart hub at each poll; `errorUpdateCount` remembers a failure, as the
// Hub page's `pageDaemonState` does.
export function useHubDaemon(): { daemon: HubDaemonState; status: HubAppStatus | undefined } {
  const { data: status, isError, errorUpdateCount } = useHubStatus();
  const failed = isError || (status === undefined && errorUpdateCount > 0);
  const { data: firewall } = useFirewallCheck();
  const exited = useHubDaemonExited(failed);
  return { daemon: hubDaemonState(failed, status, firewall, exited), status };
}

// What a daemon-backed card draws (#873): nothing of its own until the daemon
// has answered (`waiting`: a quiet line, as Machines says Loading…), its
// rows as they are once it has, and those rows greyed while it is not
// responding (`stale`), its last answer and no longer a fresh one. A stopped
// daemon keeps its cards as they were: Restart hub leads Needs attention.
export type CardLook = "waiting" | "stale" | "live";

export function cardLook(daemon: HubDaemonState, status: HubAppStatus | undefined): CardLook {
  if (status === undefined) return "waiting";
  return daemon === "not-responding" ? "stale" : "live";
}
