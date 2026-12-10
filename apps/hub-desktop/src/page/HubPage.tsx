import type { UseQueryResult } from "@tanstack/react-query";
import {
  accessDot,
  accessShortLabel,
  hubClientsLine,
  hubDaemonDot,
  hubDaemonLabel,
  hubDaemonState,
  hubChatgptFact,
  hubDotPulse,
  HUB_CHATGPT_NAME,
  hubKeyRow,
  hubPageClientsNoun,
  isDeliberateLoopback,
  noFreshReading,
  PROVIDER_NAMES,
  type HubDaemonState,
  type HubPageView,
} from "@maxprice/shared";
import { dotVariant } from "@/lib/dot-variant";
import { useHubPageView } from "./use-hub-page-view";
import { useTab } from "./use-tab";
import { useVersionReload } from "./version-reload";

// The Hub page (ADR-0124, ADR-0163 §4): a read-only view of a Headless Hub,
// which has no tray. Its own state is one poll of the view; it shows Facts,
// a fixed title over each value, in the words of @maxprice/shared's
// hub-rows.ts, the ones the hub Popout and `maxprice-hub status` read, and
// nothing here re-derives one.
export function HubPage({ host }: { host: string }): React.ReactElement {
  const query = useHubPageView();
  const view = query.data;
  const daemon = pageDaemonState(query);
  useTab(daemon, view);
  useVersionReload(view?.version);
  return <HubPageLayout host={host} daemon={daemon} view={view} />;
}

// The Hub row's state from the page's one query. A browser has no firewall
// verdict and no exit record, the two shell facts the Popout adds, so the page
// never reads "Stopped": every failure is "Not responding" (ADR-0124 §6).
//
// And it stays "Not responding" until a poll succeeds. TanStack Query puts a
// query that holds no data back to `pending` whenever a fetch starts, so
// `isError` alone would turn a page whose polls have only ever failed back to
// "Starting…" at every poll, for as long as each poll takes. Starting… is for
// the first poll alone; `errorUpdateCount` remembers that one has failed. A
// page that holds a view keeps `isError` through the next fetch on its own.
export function pageDaemonState({
  data,
  isError,
  errorUpdateCount,
}: Pick<UseQueryResult<HubPageView>, "data" | "isError" | "errorUpdateCount">): HubDaemonState {
  const failed = isError || (data === undefined && errorUpdateCount > 0);
  return hubDaemonState(failed, data, undefined, false);
}

// The page's markup, props only (ADR-0163 §4): a header line on the page
// (the mark, the name, the host at the trailing edge), one Container holding
// a fact for the Hub, one per Provider that holds keys, ChatGPT's logins
// while the Hub knows a ChatGPT Account (ADR-0168 §8), Access and Machines,
// then the footer. The version is the view's, the Hub's own, absent until a
// view arrives; a failing poll keeps its last view, so the version stays
// while the facts that depend on a fresh reading dim.
export function HubPageLayout({
  host,
  daemon,
  view,
}: {
  // location.host, verbatim: the web server's name, or 127.0.0.1:<port>
  // through an SSH tunnel.
  host: string;
  daemon: HubDaemonState;
  view: HubPageView | undefined;
}): React.ReactElement {
  // No fresh reading while the daemon is starting or not responding: the
  // dependent facts dim to a soft dot and an em dash rather than stale claims.
  const dim = noFreshReading(daemon);
  const passworded = view?.passwordProtected ?? false;
  const clients = hubClientsLine(daemon, view?.liveClients ?? null);
  return (
    <div className="hub-page">
      <header className="hub-page-top">
        <span className="logo rack" aria-hidden />
        <h1 className="wordmark">MaxPrice Hub</h1>
        <span className="hub-page-host">{host}</span>
      </header>
      <main className="panel hub-page-card">
        <dl className="facts" aria-label="Hub status">
          <Fact
            title="Hub"
            dot={dotVariant(hubDaemonDot(daemon, isDeliberateLoopback(view)))}
            pulse={hubDotPulse(daemon)}
            value={hubDaemonLabel(daemon)}
          />
          {hubKeyRow(view?.keys ?? []).map((row) => (
            <Fact
              key={row.provider}
              title={PROVIDER_NAMES[row.provider]}
              dim={dim}
              dot={dim ? "soft" : dotVariant(row.dot)}
              value={dim ? "—" : row.words}
            />
          ))}
          {view?.chatgptLogins === undefined ? null : (
            <ChatgptFact dim={dim} logins={view.chatgptLogins} />
          )}
          <Fact
            title="Access"
            dim={dim}
            dot={dim ? "soft" : dotVariant(accessDot(passworded))}
            value={dim ? "—" : accessShortLabel(passworded)}
          />
          {/* The count is the shared clients line's; its value drops
              `connected` (`3 clients`) to hold one line beside four other
              facts at 1280 wide (#873). */}
          {clients === null ? null : (
            <Fact
              title="Machines"
              dim={clients.count === null}
              value={`${clients.count ?? "—"} ${hubPageClientsNoun(clients.count)}`}
            />
          )}
        </dl>
      </main>
      <p className="hub-page-foot">
        {`Read-only · refreshes every 5 s${view === undefined ? "" : ` · v${view.version}`}`}
      </p>
    </div>
  );
}

// ChatGPT's fact: its logins counted, never keys (`hubChatgptFact`); the Hub
// holds no ChatGPT key and reads nothing of ChatGPT itself (ADR-0155 §9).
function ChatgptFact({
  dim,
  logins,
}: {
  dim: boolean;
  logins: NonNullable<HubPageView["chatgptLogins"]>;
}): React.ReactElement {
  const fact = hubChatgptFact(logins);
  return (
    <Fact
      title={HUB_CHATGPT_NAME}
      dim={dim}
      dot={dim ? "soft" : dotVariant(fact.dot)}
      value={dim ? "—" : fact.words}
    />
  );
}

// One fact: a fixed title over its value, the value led by its dot where it
// has one.
function Fact({
  title,
  value,
  dot,
  dim = false,
  pulse = false,
}: {
  title: string;
  value: string;
  dot?: string;
  dim?: boolean;
  pulse?: boolean;
}): React.ReactElement {
  return (
    <div className={dim ? "fact dim" : "fact"}>
      <dt>{title}</dt>
      <dd>
        {dot === undefined ? null : (
          <span aria-hidden className={`dot ${dot}${pulse ? " pulse-anim" : ""}`} />
        )}
        {value}
      </dd>
    </div>
  );
}
