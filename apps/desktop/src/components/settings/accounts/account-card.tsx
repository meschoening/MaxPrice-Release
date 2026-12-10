import { useRef, useState } from "react";
import { ChevronDown, ChevronRight, Ellipsis } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  accountCardId,
  accountMenu,
  STALE_RECONNECT,
  UNASSIGN,
  type AccountCardView,
  type MembershipRowView,
} from "@/lib/accounts-view";
import { cn } from "@/lib/utils";
import {
  AccountAvatar,
  ChatgptFixLine,
  ConnectionState,
  HomeBadge,
  LabelField,
  Pill,
  TrackSwitch,
} from "./atoms";

// One Account in its Provider's Container in Settings › Accounts (#621;
// ADR-0136 §3–§7, ADR-0138 §3–§8, ADR-0141 §8; ADR-0164 §3): a group of rows,
// not a card inside the Container. Its head shows the avatar, the title over
// its sub line and its key facts ("key set ‹date›", the local key's fact),
// then its connection state, Connect or Reconnect, a menu button holding
// Rename (or Label) and Disconnect, and the Account's Track switch. Then its
// "Seen through" line and its Memberships, indented, each with the
// Organization's own Track switch and, while sessions are assigned to it,
// "N sessions assigned · Unassign" (#672). Past six Accounts it folds to one
// line behind a chevron. A Not tracked row is compact: its head, no
// Memberships or key facts. The Connect flow opens inside it, in place of its
// Memberships. A ChatGPT Account (#801, ADR-0168 §2) is the same rows with its
// Codex connection's words, no Connect, no menu, and under a signed-out
// Codex its fix line, always in view, folded or not. Pure: the view and every
// action come in, so static rendering tests it.

export interface AccountCardActions {
  // Open this Account's Connect (its Connect, Reconnect, or a stale reading's
  // Reconnect).
  onConnect: (card: AccountCardView) => void;
  onToggleAccount: (card: AccountCardView) => void;
  onToggleOrganization: (card: AccountCardView, membership: MembershipRowView) => void;
  // Resolve null once saved, else the refusal to show under the input.
  onLabel: (card: AccountCardView, label: string | null) => Promise<string | null>;
  onRenameOrganization: (uuid: string, label: string | null) => Promise<string | null>;
  onDisconnect: (card: AccountCardView) => void;
  // Clear every session's assignment to this row's Organization (#672), and
  // whether that write is out for an Organization.
  onUnassign: (membership: MembershipRowView) => void;
  unassigning: (organizationUuid: string) => boolean;
}

export function AccountCard({
  card,
  expanded,
  compact = false,
  onToggleOpen,
  flow,
  note,
  busy = false,
  actions,
  initialEditing,
}: {
  card: AccountCardView;
  // Unfolded: its key facts and Memberships show.
  expanded: boolean;
  compact?: boolean;
  onToggleOpen: () => void;
  // The Connect flow open under this Account, else null.
  flow: React.ReactNode;
  // The note after a Disconnect while the Hub holds a key.
  note: string | null;
  // A Disconnect is out.
  busy?: boolean;
  actions: AccountCardActions;
  // Seeds the editor for static rendering: "label" or an Organization uuid.
  initialEditing?: string;
}): React.ReactElement {
  const [editing, setEditing] = useState<string | null>(initialEditing ?? null);
  const folded = card.fold.foldable && !expanded;
  const open = compact || !folded;
  const flowOpen = flow !== null && flow !== undefined && flow !== false;

  const facts = compact ? [] : [card.tools.keySet, card.tools.localKey].filter((f) => f !== null);

  return (
    <div
      id={accountCardId(card.key)}
      className={cn("acct", compact && "compact", folded && "folded", !card.track.on && "off")}
      role="group"
      aria-label={card.title}
    >
      <div className="acct-head">
        {card.fold.foldable && !compact ? (
          <button
            type="button"
            className="acct-fold"
            aria-expanded={expanded}
            aria-label={expanded ? `Fold ${card.title}` : `Unfold ${card.title}`}
            onClick={onToggleOpen}
          >
            {expanded ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
          </button>
        ) : null}
        <AccountAvatar avatar={card.avatar} compact={compact} />
        <span className="acct-who">
          {editing === "label" ? (
            <LabelField
              current={card.userLabel}
              placeholder={card.userLabel === null ? card.title : (card.email ?? card.title)}
              ariaLabel="Account label"
              onSave={(label) => actions.onLabel(card, label)}
              onDone={() => setEditing(null)}
            />
          ) : folded ? (
            <span className="acct-line">{card.fold.line}</span>
          ) : (
            <>
              <b className="acct-title">{card.title}</b>
              {card.sub !== null || facts.length > 0 ? (
                <span className="acct-sub">
                  {card.sub !== null ? <span>{card.sub}</span> : null}
                  {facts.map((fact) => (
                    <span key={fact} className="acct-fact">
                      {fact}
                    </span>
                  ))}
                </span>
              ) : null}
            </>
          )}
        </span>
        <span className="acct-right">
          {card.connection !== null ? (
            <ConnectionState text={card.connection.text} tone={card.connection.tone} />
          ) : null}
          {card.action !== null && !flowOpen ? (
            <button
              type="button"
              className={cn("chip", card.action === "Reconnect" && "warn")}
              onClick={() => actions.onConnect(card)}
            >
              {card.action}
            </button>
          ) : null}
          <AccountMenu
            card={card}
            compact={compact}
            busy={busy}
            onLabel={() => setEditing("label")}
            onDisconnect={() => actions.onDisconnect(card)}
          />
          <TrackSwitch
            on={card.track.on}
            canToggle={card.track.canToggle}
            title={card.track.title}
            label={`Track ${card.title}`}
            onToggle={() => actions.onToggleAccount(card)}
          />
        </span>
      </div>

      {open && !compact && card.seenThrough !== null ? (
        <p className="acct-seen">{card.seenThrough}</p>
      ) : null}
      {note !== null ? (
        <p className="acct-note" role="status">
          {note}
        </p>
      ) : null}
      {flowOpen ? <div className="acct-flow">{flow}</div> : null}
      {open && !compact && !flowOpen && card.memberships.length > 0 ? (
        <ul className="acct-mems" aria-label={`${card.title}'s Organizations`}>
          {card.memberships.map((m) => (
            <MembershipRow
              key={m.organizationUuid}
              card={card}
              m={m}
              editing={editing === m.organizationUuid}
              onEdit={() => setEditing(m.organizationUuid)}
              onEditDone={() =>
                setEditing((current) => (current === m.organizationUuid ? null : current))
              }
              actions={actions}
            />
          ))}
        </ul>
      ) : null}
      {card.fix !== null ? <ChatgptFixLine fix={card.fix} /> : null}
    </div>
  );
}

function AccountMenu({
  card,
  compact,
  busy,
  onLabel,
  onDisconnect,
}: {
  card: AccountCardView;
  compact: boolean;
  busy: boolean;
  onLabel: () => void;
  onDisconnect: () => void;
}): React.ReactElement | null {
  const [open, setOpen] = useState(false);
  // Label opens an editor that takes focus; closing must not hand it back to
  // the menu button.
  const keepFocus = useRef(false);
  const items = accountMenu(card, compact);
  if (items === null) return null;
  const choose = (act: () => void, editor: boolean) => () => {
    keepFocus.current = editor;
    // A new editor takes focus as it mounts (autoFocus); one already open,
    // its refusal showing, takes it here.
    if (editor) {
      document
        .getElementById(accountCardId(card.key))
        ?.querySelector<HTMLInputElement>('input[aria-label="Account label"]')
        ?.focus();
    }
    setOpen(false);
    act();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className="chip icon-chip ghost-btn acct-menu-btn"
        aria-label={`More for ${card.title}`}
        title="More"
      >
        <Ellipsis aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        className="menu w-auto min-w-[150px] gap-0 p-[5px] ring-0"
        onCloseAutoFocus={(e) => {
          if (keepFocus.current) e.preventDefault();
          keepFocus.current = false;
        }}
      >
        <AccountMenuItems
          rename={items.rename}
          disconnect={items.disconnect}
          busy={busy}
          onLabel={choose(onLabel, true)}
          onDisconnect={choose(onDisconnect, false)}
        />
      </PopoverContent>
    </Popover>
  );
}

// The menu's items: plain buttons, reached by Tab (no menu role, so no
// arrow-key promise), apart from the Popover so static rendering tests them.
// Actions carry no mark; Disconnect, destructive, sits below a separator in
// the danger colour (ADR-0166 §4).
export function AccountMenuItems({
  rename,
  disconnect,
  busy,
  onLabel,
  onDisconnect,
}: {
  rename: "Rename" | "Label" | null;
  disconnect: boolean;
  busy: boolean;
  onLabel: () => void;
  onDisconnect: () => void;
}): React.ReactElement {
  return (
    <div className="flex flex-col">
      {rename !== null ? (
        <button type="button" className="opt w-full" onClick={onLabel}>
          {rename}
        </button>
      ) : null}
      {rename !== null && disconnect ? <div className="opt-sep" aria-hidden /> : null}
      {disconnect ? (
        <button type="button" className="opt danger w-full" disabled={busy} onClick={onDisconnect}>
          Disconnect
        </button>
      ) : null}
    </div>
  );
}

function MembershipRow({
  card,
  m,
  editing,
  onEdit,
  onEditDone,
  actions,
}: {
  card: AccountCardView;
  m: MembershipRowView;
  editing: boolean;
  onEdit: () => void;
  onEditDone: () => void;
  actions: AccountCardActions;
}): React.ReactElement {
  return (
    <li className={cn("acct-mem", !m.track.on && "off")}>
      <span className="acct-org">
        {editing ? (
          <LabelField
            current={m.renamed ? m.bareLabel : null}
            placeholder={m.defaultLabel}
            ariaLabel="Organization label"
            onSave={(label) => actions.onRenameOrganization(m.organizationUuid, label)}
            onDone={onEditDone}
          />
        ) : (
          <button type="button" className="acct-org-name" title="Rename" onClick={onEdit}>
            {m.label}
          </button>
        )}
        {m.plan !== null && m.plan !== m.label ? <span className="acct-fact">{m.plan}</span> : null}
        {m.isNew ? <Pill tone="new">New</Pill> : null}
        {m.also !== null ? (
          <span className="acct-fact" title="One Organization: its tracking is shared">
            {m.also}
          </span>
        ) : null}
        {m.assigned !== null ? (
          <span className="acct-fact acct-assigned">
            {m.assigned}
            {" · "}
            <button
              type="button"
              className="acct-link"
              title={UNASSIGN.title}
              disabled={actions.unassigning(m.organizationUuid)}
              onClick={() => actions.onUnassign(m)}
            >
              {UNASSIGN.label}
            </button>
          </span>
        ) : null}
      </span>
      <span className="acct-right">
        {m.read === null ? null : m.read.kind === "unreadable" ? (
          <Pill tone="warn" title={m.read.title ?? undefined}>
            {m.read.text}
          </Pill>
        ) : (
          <span className="acct-fact stale">
            {m.read.text}
            {m.read.reconnect ? (
              <>
                {" · "}
                <button type="button" className="acct-link" onClick={() => actions.onConnect(card)}>
                  {STALE_RECONNECT}
                </button>
              </>
            ) : null}
          </span>
        )}
        {m.home ? <HomeBadge /> : null}
        <TrackSwitch
          on={m.track.on}
          canToggle={m.track.canToggle}
          title={m.track.title}
          label={`Track ${m.label}`}
          onToggle={() => actions.onToggleOrganization(card, m)}
        />
      </span>
    </li>
  );
}
