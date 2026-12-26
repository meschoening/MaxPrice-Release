import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { usageTone, type TimeDisplay } from "@maxprice/shared";
import { SETTINGS_ACCOUNTS_ANCHOR, settingsConnectPath } from "@/lib/connect-flow";
import {
  lastReadText,
  limitRowWords,
  passedWords,
  resetPhrase,
  restLink,
  topWindow,
  windowInTime,
  type CreditLine,
  type LimitArea,
  type LimitCard,
  type LimitRowWords,
  type LimitWindowView,
  type NameApart,
} from "@/lib/limit-area";
import { CODEX_LOGIN_COMMAND, CODEX_WAITING_EXPLAINED } from "@/lib/chatgpt-connection";
import { capitalized, cn } from "@/lib/utils";
import { MembershipNameView } from "./membership-name";
import { ProviderMark } from "./provider-mark";
import { StateLine } from "./state-lines";

// Live's Limits (ADR-0165 §3): one Container. Two or more Memberships are
// rows, most used first, each one line in columns the list shares (the
// Account, its plan word, a meter of its most used window, the percent, that
// window and its reset; #930) that opens in place to every window; four show,
// then a link opens the rest. One Membership has nothing to rank, so its name
// sits in the head and each of its windows is a row drawn as its stretch of
// time (ADR-0171). Every number is one Membership's own window, never a sum.
// The percent stays in the text colour; the meter alone turns amber or red
// (ADR-0161 §6). The rules are `lib/limit-area.ts`.
//
// ChatGPT's Memberships rank in the same rows, each led by its Provider's
// mark while both Providers show, and a Credits list sits under the rows (or
// under one Membership's windows) for every shown balance (#801, ADR-0168
// §4–§5).
export function LimitAreaView({
  area,
  nowMs,
  display,
  initiallyOpen = null,
  initiallyAll = false,
}: {
  area: LimitArea;
  nowMs: number;
  // One Membership's windows name their start and reset as clock times
  // (ADR-0171 §4), in the Time display and Timezone settings.
  display: TimeDisplay;
  // For static renders: the row open and the rest shown at mount.
  initiallyOpen?: string | null;
  initiallyAll?: boolean;
}): React.ReactElement {
  const many = area.kind === "rows" && area.cards.length > 1;
  const one = area.kind === "single" ? area.card : null;
  return (
    <section className="panel live-limits" aria-label="Limits">
      <div className="live-head">
        <h2>Limits</h2>
        {many ? <span className="live-cap">Most used first</span> : null}
        {one != null ? <SingleName card={one} /> : null}
      </div>
      {area.kind === "single" ? (
        area.card === undefined ? (
          <LimitsLoading />
        ) : area.card === null ? (
          // Something to connect: its sentence, its button at the right
          // (ADR-0166 §10).
          <StateLine
            reason="No Account is connected."
            action={
              <Link to={`/settings#${SETTINGS_ACCOUNTS_ANCHOR}`} className="chip">
                Connect
              </Link>
            }
          />
        ) : (
          <LimitSingle card={area.card} nowMs={nowMs} display={display} />
        )
      ) : (
        <LimitRows
          area={area}
          nowMs={nowMs}
          initiallyOpen={initiallyOpen}
          initiallyAll={initiallyAll}
        />
      )}
      {area.credits.length > 0 ? (
        <CreditsList lines={area.credits} marks={area.kind === "rows" && area.marks} />
      ) : null}
    </section>
  );
}

// Credits sit apart (ADR-0168 §5): a line per Membership with a shown
// balance, its mark, its name and the balance in whole credits. Not a limit,
// so no meter.
function CreditsList({
  lines,
  marks,
}: {
  lines: readonly CreditLine[];
  marks: boolean;
}): React.ReactElement {
  return (
    <div className="live-credits" role="group" aria-label="Credits">
      <h3>Credits</h3>
      {lines.map((line) => (
        <div key={line.key} className="live-credit">
          {marks ? <ProviderMark provider={line.provider} /> : null}
          <MembershipNameView name={line.name} />
          <b className="num">{line.balance}</b>
        </div>
      ))}
    </div>
  );
}

// While settings and the roster load: two quiet meter lines, so nothing
// claims there is nothing to read before they answer.
function LimitsLoading(): React.ReactElement {
  return (
    <div className="live-lloading" aria-busy="true" aria-label="Reading limits">
      <span className="skel" />
      <span className="skel" />
    </div>
  );
}

function LimitRows({
  area,
  nowMs,
  initiallyOpen,
  initiallyAll,
}: {
  area: Extract<LimitArea, { kind: "rows" }>;
  nowMs: number;
  initiallyOpen: string | null;
  initiallyAll: boolean;
}): React.ReactElement {
  const [open, setOpen] = useState<string | null>(initiallyOpen);
  const [all, setAll] = useState(initiallyAll);
  const shown = all ? area.cards : area.cards.slice(0, area.top);
  return (
    <>
      <div className="live-lrows">
        {shown.map((card) => (
          <LimitRow
            key={card.key}
            card={card}
            nowMs={nowMs}
            marks={area.marks}
            open={open === card.key}
            onToggle={() => setOpen(open === card.key ? null : card.key)}
          />
        ))}
      </div>
      {area.rest !== null ? (
        <button type="button" className="live-more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : restLink(area.rest)}
        </button>
      ) : null}
    </>
  );
}

function LimitRow({
  card,
  nowMs,
  marks,
  open,
  onToggle,
}: {
  card: LimitCard;
  nowMs: number;
  marks: boolean;
  open: boolean;
  onToggle: () => void;
}): React.ReactElement {
  const stale = card.state === "stale";
  const top = topWindow(card);
  return (
    <div className={cn("live-lr", open && "open")} data-state={card.state}>
      <button type="button" className="live-lh" aria-expanded={open} onClick={onToggle}>
        <span className="live-lid">
          {marks ? <ProviderMark provider={card.provider} /> : null}
          <b className="live-lacct" title={card.account}>
            {card.account}
          </b>
        </span>
        <PlanCell card={card} />
        <Meter window={top} stale={stale} />
        <b className="live-lp num">{pctText(card.state === "readable" || stale ? top : null)}</b>
        <RowWords words={limitRowWords(card, nowMs)} />
        <ChevronDown className="live-chev" aria-hidden />
      </button>
      {open ? (
        <div className="live-ld">
          <span>{accountLine(card)}</span>
          {card.windows.map((w) => (
            <div key={w.key} className="live-lw">
              <span>{w.label}</span>
              <Meter window={w} stale={stale} tick />
              {/* An em dash for a window with nothing open (ADR-0165 §3). */}
              <span className="num">{openedWords(w, nowMs)}</span>
            </div>
          ))}
          {card.noFiveHour ? <span>This plan has no 5-hour limit.</span> : null}
          <StateNote card={card} nowMs={nowMs} />
        </div>
      ) : null}
    </div>
  );
}

// The plan word, then the Organization's own name when it has one, which shows
// only where the card has room (globals.css). A row that needs telling apart
// keeps its name at every width, and with no plan known the name takes the
// plan's place. The title always holds both.
function PlanCell({ card }: { card: LimitCard }): React.ReactElement {
  const { plan, organization, apart } = card;
  if (plan === null) {
    const name = organization ?? card.organizationLabel;
    return (
      <span className={cn("live-lplan", apart !== null && "apart")} title={name}>
        <ApartName name={apart ?? { lead: "", rest: name }} />
      </span>
    );
  }
  const name = organization ?? (apart !== null ? apart.lead + apart.rest : null);
  return (
    <span
      className={cn("live-lplan", apart !== null && "apart")}
      title={name === null ? plan : `${plan} · ${name}`}
    >
      <span className="live-lpw">{plan}</span>
      {apart !== null ? (
        <>
          <span className="live-lsep"> · </span>
          <ApartName name={apart} />
        </>
      ) : name !== null ? (
        <span className="live-lorg">{` · ${name}`}</span>
      ) : null}
    </span>
  );
}

function ApartName({ name }: { name: NameApart }): React.ReactElement {
  return (
    <span className="live-lapart">
      {name.lead !== "" ? <span className="live-llead">{name.lead}</span> : null}
      {name.rest !== "" ? <span className="live-lrest">{name.rest}</span> : null}
    </span>
  );
}

// The limit and its reset, a column each, or a state's words across both.
// Where the card is short of room `resets in ` leaves the screen alone: the
// row's accessible name and the title still say it.
function RowWords({ words }: { words: LimitRowWords }): React.ReactElement {
  const note = words.note !== null ? <small>{words.note}</small> : null;
  if (words.kind === "state") {
    return (
      <span className="live-lcap">
        <span>{words.words}</span>
        {note}
      </span>
    );
  }
  const reset = words.reset === null ? null : `resets in ${words.reset}`;
  const title = [reset, words.note].filter((x) => x !== null).join(", ");
  return (
    <>
      <span className="live-llim">{words.limit}</span>
      <span className="live-lrst num" title={title === "" ? undefined : title}>
        {words.reset !== null ? (
          <>
            <span className="live-lrw">resets in </span>
            {words.reset}
          </>
        ) : null}
        {note}
      </span>
    </>
  );
}

// An opened row's words for one window: its percent and reset, a passed
// window's reset, or an em dash for one with nothing open.
function openedWords(w: LimitWindowView, nowMs: number): string {
  if (w.resetAgo != null) return capitalized(passedWords(w));
  if (w.pct === null) return "—, no window open";
  return [`${Math.round(w.pct)}% used`, resetPhrase(w, nowMs)].filter((x) => x !== null).join(", ");
}

// One Membership's name, in the head where rows say `Most used first`
// (ADR-0171 §1): its Organization's label, then its plan word, one run of
// text cut at its end.
function SingleName({ card }: { card: LimitCard }): React.ReactElement {
  // An Organization the user never renamed is its plan word already.
  const plan = card.organization === null ? null : card.plan;
  return (
    <span
      className="live-cap live-lwho"
      title={plan === null ? card.organizationLabel : `${card.organizationLabel}, ${plan}`}
    >
      <b>{card.organizationLabel}</b>
      {plan !== null ? <span>{`, ${plan}`}</span> : null}
    </span>
  );
}

// One Membership: nothing to rank, so each window is a row drawn as its
// stretch of time (ADR-0171 §2–§7), larger when it is the only one.
function LimitSingle({
  card,
  nowMs,
  display,
}: {
  card: LimitCard;
  nowMs: number;
  display: TimeDisplay;
}): React.ReactElement {
  const stale = card.state === "stale";
  return (
    <div className="live-lsingle" data-state={card.state}>
      {card.windows.length > 0 ? (
        <div className={cn("live-lt", card.windows.length === 1 && "live-lt-one")}>
          {card.windows.map((w) => (
            <WindowInTimeRow key={w.key} window={w} stale={stale} nowMs={nowMs} display={display} />
          ))}
        </div>
      ) : null}
      {card.noFiveHour ? <span className="live-note">This plan has no 5-hour limit.</span> : null}
      <StateNote card={card} nowMs={nowMs} />
    </div>
  );
}

// A window as its stretch of time (ADR-0171 §3–§4): its title over its
// percent, and a track from when it opened to its reset, the fill its percent
// used, the tick the clock, marks by the hour, day or week, and both ends
// named under it.
function WindowInTimeRow({
  window: w,
  stale,
  nowMs,
  display,
}: {
  window: LimitWindowView;
  stale: boolean;
  nowMs: number;
  display: TimeDisplay;
}): React.ReactElement {
  const time = windowInTime(w, nowMs, display);
  return (
    <div className="live-ltr">
      <div className="live-ltl">
        <span className="live-ltw">{w.label}</span>
        <b className={cn("live-ltp num", w.pct === null && "idle")}>{pctText(w)}</b>
      </div>
      <div className="live-ltt">
        <Meter window={w} stale={stale} tick>
          {time.marks.map((at) => (
            <s key={at} style={{ left: `${at * 100}%` }} aria-hidden />
          ))}
        </Meter>
        <div className="live-lta num">
          {time.start !== null ? <span>{time.start}</span> : null}
          {/* A reset is the right end's, with or without a start. */}
          <span className={w.pct !== null && w.resetAtMs !== null ? "reset" : undefined}>
            {time.end}
          </span>
        </div>
      </div>
    </div>
  );
}

// An opened row's first line: its Account, plan and Organization's own name,
// in full whatever the closed row cut or left out (#930).
function accountLine(card: LimitCard): string {
  const parts = [card.account, card.plan, card.organization].filter((x) => x !== null);
  return `${parts.join(", ")}.${card.home ? " The Home membership." : ""}`;
}

// What mends a row with no fresh percent, in words, with its link.
function StateNote({ card, nowMs }: { card: LimitCard; nowMs: number }): React.ReactElement | null {
  if (card.chatgpt !== null) return <ChatgptNote card={card} />;
  switch (card.state) {
    case "readable":
      return null;
    case "no-limits":
      return <span className="live-note">No usage limits reported.</span>;
    case "stale": {
      const read = lastReadText(card.lastReadAtMs, nowMs);
      return (
        <span className="live-note">
          Key expired.{read !== null ? ` ${read}.` : ""}{" "}
          <Link to={settingsConnectPath(card.accountKey)} className="live-link">
            Reconnect
          </Link>
        </span>
      );
    }
    case "not-connected":
      return (
        <span className="live-note">
          Not connected.{" "}
          <Link to={settingsConnectPath(card.accountKey)} className="live-link">
            Connect
          </Link>
        </span>
      );
    case "unreadable":
      return <span className="live-note">Not readable right now.</span>;
  }
}

function pctText(w: LimitWindowView | null): string {
  return w === null || w.pct === null ? "—" : `${Math.round(w.pct)}%`;
}

// A meter: the percent's fill, amber or red past the shared thresholds,
// greyed when stale; `tick` marks how far through the window the clock is;
// `children` are a track's marks (ADR-0171 §3).
function Meter({
  window: w,
  stale,
  tick = false,
  children,
}: {
  window: LimitWindowView | null;
  stale: boolean;
  tick?: boolean;
  children?: React.ReactNode;
}): React.ReactElement {
  const pct = w?.pct === null || w === null ? null : Math.round(w.pct);
  return (
    <span
      className="live-meter"
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct ?? 0}
      aria-label={w !== null ? `${w.label} limit used` : "No reading"}
      aria-valuetext={pct === null ? "no window open" : `${pct}%`}
    >
      {pct === null ? null : (
        <i
          data-tone={stale ? "stale" : (usageTone(pct) ?? undefined)}
          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
        />
      )}
      {tick && pct !== null && w?.through != null ? (
        <u style={{ left: `${w.through * 100}%` }} aria-hidden />
      ) : null}
      {children}
    </span>
  );
}

// What an opened ChatGPT row explains (ADR-0168 §4): the row never says a
// lost login, since its figure is still a real reading, so the opened row
// does, with Settings' link; then why a window or the workspace reads
// nothing new.
function ChatgptNote({ card }: { card: LimitCard }): React.ReactElement | null {
  const info = card.chatgpt;
  if (info === null) return null;
  const notes: React.ReactNode[] = [];
  const settings = (
    <Link to={`/settings#${SETTINGS_ACCOUNTS_ANCHOR}`} className="live-link">
      Open Settings
    </Link>
  );
  const last = info.noReading ? "" : ", so these are its last readings from Codex's logs";
  if (info.account === "signed-out") {
    notes.push(
      <span className="live-note" key="login">
        Codex is signed out on this machine{last}. Run <code>{CODEX_LOGIN_COMMAND}</code> in a
        terminal. {settings}
      </span>,
    );
  } else if (info.account === "waiting") {
    notes.push(
      <span className="live-note" key="login">
        {CODEX_WAITING_EXPLAINED} {settings}
      </span>,
    );
  } else if (info.account === "no-codex") {
    notes.push(
      <span className="live-note" key="login">
        There is no Codex on this machine to read limits with{last}. {settings}
      </span>,
    );
  } else if (info.account === "too-old") {
    notes.push(
      <span className="live-note" key="login">
        Codex on this machine is too old to read limits{last}. {settings}
      </span>,
    );
  }
  if (info.unreadable) {
    notes.push(
      <span className="live-note" key="unreadable">
        No Codex home on this machine has this workspace selected, so only Codex&apos;s logs report
        it.
      </span>,
    );
  }
  if (info.noReading) {
    notes.push(
      <span className="live-note" key="none">
        Nothing has been read of it yet. The next Codex session on any machine brings a reading.
      </span>,
    );
  } else if (card.state === "no-limits") {
    notes.push(
      <span className="live-note" key="no-limits">
        No usage limits reported.
      </span>,
    );
  } else if (card.windows.length > 0 && card.windows.every((w) => w.resetAgo != null)) {
    notes.push(
      <span className="live-note" key="passed">
        Nothing has been read since these windows reset. The next Codex session on any machine
        brings a new reading.
      </span>,
    );
  }
  return notes.length === 0 ? null : <>{notes}</>;
}
