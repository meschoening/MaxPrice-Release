import { AccountsCard } from "@/components/AccountsCard";
import { ClaudeAccountCard } from "@/components/ClaudeAccountCard";
import { AccessCard } from "@/components/AccessCard";
import { AppearanceCard } from "@/components/AppearanceCard";
import { ClientsRosterCard } from "@/components/ClientsRosterCard";
import { MachinesCard } from "@/components/MachinesCard";
import { GatewaysCard } from "@/components/GatewaysCard";
import { NeedsAttentionCard } from "@/components/NeedsAttentionCard";
import { StorageCard } from "@/components/StorageCard";
import { UpdatesCard } from "@/components/UpdatesCard";
import { ToastHost } from "@/components/toast";
import { ConsoleIntentProvider } from "@/state/use-console-intent";
import { useHubDaemon } from "@/state/use-hub-daemon";
import { useHubMachines } from "@/state/use-hub-machines";
import { useHubStatus } from "@/state/use-hub-status";
import { useHubStream } from "@/state/use-hub-stream";
import { useHubUrl } from "@/state/use-hub-url";
import { NowTickProvider, useNowTick } from "@/state/use-now-tick";
import { hubDaemonDot, hubDaemonLabel, isDeliberateLoopback } from "@maxprice/shared";
import { dotVariant } from "@/lib/dot-variant";
import { formatUptime } from "@/lib/relative-time";
import { formatListening, todayAccountLook } from "@/lib/presentation";

// The hub console (ADR-0163 §3), Board: the Hub's state rides the header, and
// Needs attention leads while anything needs doing. Then, in order, Accounts,
// Machines, Gateways, Access, Storage, Appearance and App info. One column
// below about 700px; from there Accounts and Machines sit beside the other
// Containers, which form a narrower column; from about 1500px Accounts and
// Machines sit side by side and the rest form a third column (globals.css's
// `.board`). The window still opens at 420 × 640.
//
// The tray tooltip is NOT driven from here (ADR-0050, amending ADR-0049): the
// popout webview owns it, as the always-alive tray surface, so one writer
// keeps the string coherent. Popout.tsx's TrayStatus carries it.
export function App(): React.ReactElement {
  useHubStream();
  const machines = useHubMachines();
  const { data: status } = useHubStatus();
  return (
    <NowTickProvider>
      <ConsoleIntentProvider>
        <HubHeader />
        <main className="board">
          <div className="board-top">
            <NeedsAttentionCard />
          </div>
          <div className="board-main">
            {/* Today's Claude account card until the Hub knows more than one
                Account or Membership; then the Accounts card (#614 §1, §7). */}
            {todayAccountLook(status?.accounts, status?.chatgpt) ? (
              <ClaudeAccountCard />
            ) : (
              <AccountsCard />
            )}
            {machines.data === null ? <ClientsRosterCard /> : <MachinesCard />}
          </div>
          <div className="board-side">
            <GatewaysCard />
            <AccessCard />
            <StorageCard />
            <AppearanceCard />
            <UpdatesCard />
          </div>
        </main>
        <ToastHost />
      </ConsoleIntentProvider>
    </NowTickProvider>
  );
}

// The header strip (ADR-0163 §3): the lens orb and the name, and at the
// trailing edge the Hub's state, its dot and word; from about 560px wide the
// address clients join and the uptime too. The state is the daemon's
// (ADR-0049): reachable, serving the network, serving event sync. The address
// is also the Access card's at every width, since a 420-wide window hides it
// here.
function HubHeader(): React.ReactElement {
  const { daemon, status } = useHubDaemon();
  const { data: hubUrl } = useHubUrl();
  const now = useNowTick();
  const startedAt = status?.startedAt ?? null;
  return (
    <header className="hub-header">
      <span className="logo rack" aria-hidden />
      <span className="wordmark">MaxPrice Hub</span>
      <span className="hdr-facts">
        <span className="hdr-state">
          <span
            aria-hidden
            className={`dot ${dotVariant(hubDaemonDot(daemon, isDeliberateLoopback(status)))}`}
          />
          {hubDaemonLabel(daemon)}
        </span>
        {status === undefined ? null : (
          <>
            <span className="hdr-more" title="The address other machines join this Hub at">
              {formatListening(status.bindHosts, hubUrl)}
            </span>
            {startedAt === null ? null : (
              <span className="hdr-more">{formatUptime(Date.parse(startedAt), now)}</span>
            )}
          </>
        )}
      </span>
    </header>
  );
}
