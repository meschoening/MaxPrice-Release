import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  matchAccountCard,
  type AccountCardView,
  type ProviderSectionView,
} from "@/lib/accounts-view";
import { ProviderMark } from "@/components/provider-mark";
import { StateLine } from "@/components/state-lines";
import { SettingsBox } from "../settings-rows";
import { AccountCard, type AccountCardActions } from "./account-card";
import { Pill, TrackSwitch } from "./atoms";

// One Provider's Container in Settings › Accounts (#621; ADR-0164 §3): its
// header with the Provider mark, its name and "+ Add account" (the Connect
// flow opens under it), its Home row, the filter past six Accounts, each
// tracked Account as a group of rows, and the "Not tracked · N" group, folded
// past two. The filter narrows both. `foot` closes the Container (the
// Model-limit row and the Remote Control hint, which Claude account carried).
//
// Its header carries the Provider's own Track switch (ADR-0168 §1): an
// Excluded provider's Container is its header and one line. ChatGPT's has no
// Add account, and with no Codex home found it holds ADR-0166 §10's unboxed
// trouble line, whose button adds a Codex data path (ADR-0168 §2).
// Pure: the page passes its fold map, the open flow and every action.

export function ProviderSection({
  section,
  open,
  onToggleOpen,
  flowFor,
  addFlow,
  notes,
  busyKey,
  onAdd,
  actions,
  home,
  foot,
  onToggleProvider,
  onTrouble,
  initialQuery = "",
  initialShowOff = false,
}: {
  section: ProviderSectionView;
  // Each Account's fold, where the user changed it; else its view's default.
  open: Readonly<Record<string, boolean>>;
  onToggleOpen: (key: string, next: boolean) => void;
  // The Connect flow open under an Account, else null.
  flowFor: (card: AccountCardView) => React.ReactNode;
  // The "+ Add account" flow, under the header; else null.
  addFlow: React.ReactNode;
  notes: Readonly<Record<string, string>>;
  // The Account whose Disconnect is out.
  busyKey: string | null;
  onAdd: () => void;
  actions: AccountCardActions;
  // The Home row, when the Provider has more than one Membership to choose.
  home?: React.ReactNode;
  foot?: React.ReactNode;
  // The Provider's switch, and the trouble line's button.
  onToggleProvider?: () => void;
  onTrouble?: () => void;
  initialQuery?: string;
  initialShowOff?: boolean;
}): React.ReactElement {
  const [query, setQuery] = useState(initialQuery);
  const [showOff, setShowOff] = useState(initialShowOff);
  // The Account hosting the open Connect flow stays whatever the filter says: a
  // Pending account's own key folds it into an Account the query may not
  // match, and the result step must stay on screen (Sol #639 round 2).
  const shown = (cards: readonly AccountCardView[]) =>
    cards.filter((c) => matchAccountCard(c, query) || flowFor(c) !== null);
  const tracked = shown(section.cards);
  const off = shown(section.notTracked?.cards ?? []);
  const flowIn = (cards: readonly AccountCardView[]) => cards.some((c) => flowFor(c) !== null);
  // The group stays open while it is short, while a filter runs, or while a
  // flow is open in one of its rows.
  const offOpen =
    showOff ||
    query.trim() !== "" ||
    section.notTracked?.foldedByDefault !== true ||
    flowIn(section.notTracked?.cards ?? []);

  const card = (c: AccountCardView, compact: boolean) => {
    const flow = flowFor(c);
    return (
      <AccountCard
        key={c.key}
        card={c}
        compact={compact}
        expanded={flow !== null || (open[c.key] ?? c.fold.openByDefault)}
        onToggleOpen={() => onToggleOpen(c.key, !(open[c.key] ?? c.fold.openByDefault))}
        flow={flow}
        note={notes[c.key] ?? null}
        busy={busyKey === c.key}
        actions={actions}
      />
    );
  };

  const tracking = (
    <span className="acct-provider-track">
      <span>{section.tracking.text}</span>
      <TrackSwitch
        on={section.tracking.on}
        canToggle={section.tracking.canToggle}
        title={section.tracking.title}
        label={`Track ${section.name}`}
        onToggle={() => onToggleProvider?.()}
      />
    </span>
  );
  const head = (
    <>
      {section.addAccount !== null ? (
        <button type="button" className="chip" onClick={onAdd} disabled={addFlow !== null}>
          {section.addAccount}
        </button>
      ) : null}
      {tracking}
    </>
  );

  if (section.excludedLine !== null) {
    return (
      <SettingsBox
        title={section.name}
        className="acct-box acct-box-off"
        mark={<ProviderMark provider={section.provider} />}
        action={head}
        description={section.excludedLine}
      >
        {null}
      </SettingsBox>
    );
  }

  return (
    <SettingsBox
      title={section.name}
      className="acct-box"
      mark={<ProviderMark provider={section.provider} />}
      action={head}
      description={section.description}
    >
      {section.trouble !== null ? (
        <StateLine
          tone="warn"
          title={section.trouble.title}
          reason={section.trouble.reason}
          action={
            <button type="button" className="chip active" onClick={() => onTrouble?.()}>
              {section.trouble.action}
            </button>
          }
        />
      ) : null}
      {addFlow !== null ? <div className="acct-flow">{addFlow}</div> : null}
      {home}
      {section.filterPlaceholder !== null ? (
        <input
          type="search"
          className="input acct-filter"
          placeholder={section.filterPlaceholder}
          aria-label={section.filterPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      ) : null}
      {tracked.length > 0 ? (
        <div className="acct-list">{tracked.map((c) => card(c, false))}</div>
      ) : null}
      {section.notTracked !== null && (off.length > 0 || query.trim() === "") ? (
        <div className="acct-off">
          <button
            type="button"
            className="acct-off-head"
            aria-expanded={offOpen}
            onClick={() => setShowOff(!offOpen)}
          >
            {offOpen ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
            <b>{section.notTracked.title}</b>
            {section.notTracked.hasNew ? <Pill tone="new">New</Pill> : null}
            <span className="acct-fact">{section.notTracked.hint}</span>
          </button>
          {offOpen ? off.map((c) => card(c, true)) : null}
        </div>
      ) : null}
      {query.trim() !== "" && tracked.length === 0 && off.length === 0 ? (
        <p className="hint-line acct-nomatch">No Account matches “{query.trim()}”.</p>
      ) : null}
      {foot}
    </SettingsBox>
  );
}
