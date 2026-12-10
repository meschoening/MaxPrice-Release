import { Fragment, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, ChevronRight, Info, Search, UserRound } from "lucide-react";
import { formatCost, PROVIDER_NAMES, usageTone } from "@maxprice/shared";
import {
  foldLine,
  matchAccount,
  MENU_FOLD_AFTER,
  MENU_TOP,
  rankAccounts,
  readoutLine,
  usageText,
  type AccountMenuModel,
  type AccountsListMode,
  type MenuAccount,
  type MenuMembership,
  type MenuOrder,
} from "@/lib/account-menu";
import { HIDDEN_SELECTION_NOTE } from "@/lib/organization-scope-view";
import { nextOptionIndex } from "@/lib/option-keys";
import { cn } from "@/lib/utils";
import { OptBox } from "@/components/ui/menu-marks";
import { ProviderMark } from "@/components/provider-mark";
import type { ProviderChoice } from "@/lib/provider-scope-view";
import type { AccountsFilter } from "@/state/use-accounts-filter";
import { useProviderChoice } from "@/state/use-provider-choice";
import { SETTINGS_ACCOUNTS_ANCHOR } from "@/lib/connect-flow";
import { useFiltersPanel } from "@/state/use-set-filters";

// The Accounts list in Filters (ADR-0162 §4; #613 §3, #620 items 1–8, #637):
// the tracked Accounts, ranked, each with its Memberships nested, writing the
// Scope (`settings.scope`). Shown whenever there is more than one Membership
// to choose from (`accountsListMode`). The model and every rule are
// `lib/account-menu.ts`; the pieces here render it.

export function AccountAvatar({ account }: { account: MenuAccount }): React.ReactElement {
  if (account.unknown) {
    // [proposed, #637] No Account, so no letter: a neutral mark.
    return (
      <span className="am-av unknown" aria-hidden>
        <UserRound />
      </span>
    );
  }
  if (account.pending) {
    return (
      <span className="am-av pending" aria-hidden title="Pending account: known by email only">
        @
      </span>
    );
  }
  return (
    <span className="am-av" aria-hidden>
      {account.mark}
    </span>
  );
}

interface RowHandlers {
  onToggle: (tokens: readonly string[]) => void;
  onOnly: (tokens: readonly string[]) => void;
}

function MembershipRow({ m, ...h }: { m: MenuMembership } & RowHandlers): React.ReactElement {
  return (
    <div className={cn("opt am-row am-nested", m.selected && "checked")}>
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={m.selected}
        data-account-option
        className="am-hit"
        onClick={() => h.onToggle([m.token])}
      >
        <OptBox />
        <span className="am-name">
          <span>{m.label}</span>
        </span>
        {m.home ? <em>⌂ Home</em> : null}
      </button>
      <span className="am-metrics">
        <b className="num">{formatCost(m.costUSD)}</b>
      </span>
      <button
        type="button"
        className="am-only"
        aria-label={`Only ${m.label}`}
        onClick={() => h.onOnly([m.token])}
      >
        only
      </button>
    </div>
  );
}

function AccountRow({
  account,
  order,
  open,
  pinnedOpen = false,
  shown,
  onOpen,
  ...h
}: {
  account: MenuAccount;
  order: MenuOrder;
  open: boolean;
  // Always open (a one-Account list's Organizations): no chevron to close it.
  pinnedOpen?: boolean;
  // While searching, the Memberships an Organization match opened.
  shown: ReadonlySet<string> | undefined;
  onOpen: () => void;
} & RowHandlers): React.ReactElement {
  const tokens = account.memberships.map((m) => m.token);
  const on = account.memberships.filter((m) => m.selected).length;
  const all = on > 0 && on === account.memberships.length;
  const partial = on > 0 && !all;
  const several = account.memberships.length > 1;
  const tone = usageTone(account.usePct);
  const nested =
    shown && shown.size > 0
      ? account.memberships.filter((m) => shown.has(m.token))
      : account.memberships;
  return (
    <div className="am-acct">
      <div className={cn("opt am-row", all && "checked", partial && "half")}>
        <button
          type="button"
          role="menuitemcheckbox"
          aria-checked={all ? true : partial ? "mixed" : false}
          data-account-option
          className="am-hit"
          onClick={() => h.onToggle(tokens)}
        >
          <OptBox mixed={partial} />
          <AccountAvatar account={account} />
          <span className="am-name">
            <b>{account.label}</b>
            {account.sub !== null ? <span className="am-sub">{account.sub}</span> : null}
          </span>
        </button>
        <span className="am-metrics">
          {account.unknown ? null : (
            <span className={cn("num am-use", tone)}>{usageText(account.usePct, order)}</span>
          )}
          <b className="num">{formatCost(account.costUSD)}</b>
        </span>
        <button
          type="button"
          className="am-only"
          aria-label={`Only ${account.label}`}
          onClick={() => h.onOnly(tokens)}
        >
          only
        </button>
        {account.memberships.length > 0 && !pinnedOpen ? (
          <button
            type="button"
            className="am-chev"
            aria-expanded={open}
            aria-label={
              open ? `Hide ${account.label}'s Memberships` : `Show ${account.label}'s Memberships`
            }
            onClick={onOpen}
          >
            {several ? <span className="num">{`${on}/${account.memberships.length}`}</span> : null}
            {open ? <ChevronDown /> : <ChevronRight />}
          </button>
        ) : null}
      </div>
      {open ? nested.map((m) => <MembershipRow key={m.token} m={m} {...h} />) : null}
    </div>
  );
}

export interface AccountMenuContentProps extends RowHandlers {
  model: AccountMenuModel;
  // "organizations": one Account in several Organizations, listed open, with
  // no Account-not-known row, since its Organization-axis Scope holds that
  // usage with the Account's (`accountsListMode`).
  mode?: AccountsListMode;
  provider: ProviderChoice;
  order: MenuOrder;
  query: string;
  // The fold is open.
  expanded: boolean;
  // Accounts the user opened.
  opened: ReadonlySet<string>;
  onQuery: (q: string) => void;
  onOrder: (o: MenuOrder) => void;
  onExpand: (e: boolean) => void;
  onOpen: (key: string) => void;
  onClear: () => void;
  onManage: () => void;
}

// The menu itself, pure: search past six Accounts, the selection pinned under
// "Selected · ‹N›" with Clear, the rest ranked under "Others" (or "All
// accounts"), folded after the top five past six, the "Account not known" row
// last, and the footer. Arrow keys move between the checkbox rows
// (`nextOptionIndex`); Tab reaches each row's "only" and chevron.
export function AccountMenuContent(props: AccountMenuContentProps): React.ReactElement {
  const { model, provider, order, query } = props;
  const organizations = props.mode === "organizations";
  const inProvider = (a: MenuAccount): boolean => provider === "all" || a.provider === provider;
  const accounts = model.accounts.filter(inProvider);
  const unknown =
    !organizations && model.unknown !== null && inProvider(model.unknown) ? model.unknown : null;
  const many = accounts.length > MENU_FOLD_AFTER;
  const searching = many && query.trim() !== "";
  const ranked = rankAccounts(accounts, order);
  const touched = (a: MenuAccount): boolean => a.memberships.some((m) => m.selected);
  const pinned = !model.isAll && !organizations;
  const chosen = pinned
    ? [...ranked.filter(touched), ...(unknown && touched(unknown) ? [unknown] : [])]
    : [];
  const rest = ranked.filter((a) => !chosen.includes(a));
  const restUnknown = unknown && !chosen.includes(unknown) ? unknown : null;
  const matches = (a: MenuAccount) => matchAccount(a, searching ? query : "");
  const shown = searching
    ? rest.filter((a) => matches(a).matches)
    : many && !props.expanded
      ? rest.slice(0, MENU_TOP)
      : rest;
  const showUnknown =
    restUnknown !== null && (!searching || matches(restUnknown).matches) ? restUnknown : null;
  const row = (a: MenuAccount): React.ReactElement => {
    const m = matches(a);
    const orgHit = searching && m.memberships.size > 0;
    return (
      <AccountRow
        key={a.key}
        account={a}
        order={order}
        open={organizations || orgHit || props.opened.has(a.key)}
        pinnedOpen={organizations}
        shown={searching ? m.memberships : undefined}
        onOpen={() => props.onOpen(a.key)}
        onToggle={props.onToggle}
        onOnly={props.onOnly}
      />
    );
  };
  // Both Providers listed (the switch on All): each Provider's Accounts under
  // its mark and name, in the Providers' order, ranked within it (#801,
  // ADR-0168's Filters).
  const grouped = provider === "all" && model.providers.length > 1;
  const rows = (list: readonly MenuAccount[]): React.ReactNode =>
    grouped
      ? PROVIDER_ORDER.filter((p) => list.some((a) => a.provider === p)).map((p) => (
          <Fragment key={p}>
            <div className="am-provider">
              <ProviderMark provider={p} />
              <span>{PROVIDER_NAMES[p]}</span>
            </div>
            {list.filter((a) => a.provider === p).map(row)}
          </Fragment>
        ))
      : list.map(row);
  const matchCount = shown.length + (showUnknown ? 1 : 0);
  return (
    <>
      {many ? (
        <label className="search-field am-search">
          <Search aria-hidden />
          <input
            className="input"
            type="search"
            value={query}
            placeholder="Find an Account or Organization"
            aria-label="Find an Account or Organization"
            onChange={(e) => props.onQuery(e.target.value)}
          />
        </label>
      ) : null}
      <div
        className="am-scroll"
        role="menu"
        aria-label="Accounts"
        onKeyDown={(event) => {
          const rows = [
            ...event.currentTarget.querySelectorAll<HTMLElement>("[data-account-option]"),
          ];
          const next = nextOptionIndex(
            event.key,
            rows.indexOf(document.activeElement as HTMLElement),
            rows.length,
          );
          if (next === null) return;
          event.preventDefault();
          rows[next]?.focus();
        }}
      >
        {chosen.length > 0 ? (
          <>
            <div className="menu-head am-head">
              <span>Selected · {chosen.length}</span>
              <button type="button" className="am-headbtn" onClick={props.onClear}>
                Clear
              </button>
            </div>
            {rows(chosen)}
            <div className="opt-sep" />
          </>
        ) : null}
        <div className="menu-head am-head">
          <span>
            {searching
              ? `Matching · ${matchCount}`
              : organizations
                ? "Organizations"
                : chosen.length > 0
                  ? "Others"
                  : "All accounts"}
          </span>
          {searching || organizations ? null : (
            <span className="am-order" role="group" aria-label="Rank by">
              {(["used", "free"] as const).map((o) => (
                <button
                  key={o}
                  type="button"
                  className={cn(order === o && "active")}
                  aria-pressed={order === o}
                  onClick={() => props.onOrder(o)}
                >
                  {o === "used" ? "Most used" : "Most free"}
                </button>
              ))}
            </span>
          )}
        </div>
        {rows(shown)}
        {many && !searching && rest.length > MENU_TOP ? (
          <button
            type="button"
            className="opt am-more"
            aria-expanded={props.expanded}
            onClick={() => props.onExpand(!props.expanded)}
          >
            {props.expanded ? `Show the top ${MENU_TOP}` : foldLine(rest.slice(MENU_TOP), order)}
          </button>
        ) : null}
        {showUnknown ? row(showUnknown) : null}
        {searching && matchCount === 0 ? (
          <div className="menu-none">No Account or Organization matches “{query.trim()}”</div>
        ) : null}
      </div>
      <div className="am-foot">
        <span>
          {model.untrackedCount > 0
            ? `${model.untrackedCount} not tracked, so not here.`
            : "Every Account seen is tracked."}
        </span>
        <button type="button" onClick={props.onManage}>
          Manage Accounts ›
        </button>
      </div>
    </>
  );
}

// The Providers in the order Filters groups them.
const PROVIDER_ORDER = ["anthropic", "openai"] as const;

// The Accounts column of Filters.
export function AccountsColumn({ filter }: { filter: AccountsFilter }): React.ReactElement {
  const navigate = useNavigate();
  const setFiltersOpen = useFiltersPanel((s) => s.setOpen);
  const provider = useProviderChoice((s) => s.provider);
  const [order, setOrder] = useState<MenuOrder>("used");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const { model } = filter;
  // A choice whose Provider no tracked Account has any more reads All.
  const shownProvider = provider === "all" || model.providers.includes(provider) ? provider : "all";
  return (
    <div className="am-column">
      {filter.hiddenSelection ? (
        <p className="am-note" role="note">
          <Info aria-hidden />
          {HIDDEN_SELECTION_NOTE}
        </p>
      ) : null}
      <AccountMenuContent
        model={model}
        mode={filter.mode}
        provider={shownProvider}
        order={order}
        query={query}
        expanded={expanded}
        opened={opened}
        onQuery={setQuery}
        onOrder={setOrder}
        onExpand={setExpanded}
        onOpen={(key) => {
          const next = new Set(opened);
          if (!next.delete(key)) next.add(key);
          setOpened(next);
        }}
        onToggle={filter.toggle}
        onOnly={filter.only}
        onClear={filter.clear}
        onManage={() => {
          // Settings › Accounts, where they are tracked (#639). Filters closes
          // first: the top bar, and the panel with it, stay across routes.
          setFiltersOpen(false);
          void navigate(`/settings#${SETTINGS_ACCOUNTS_ANCHOR}`);
        }}
      />
      {filter.mode === "accounts" ? <div className="readout num">{readoutLine(model)}</div> : null}
    </div>
  );
}
