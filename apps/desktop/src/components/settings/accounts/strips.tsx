import { ChevronDown } from "lucide-react";
import { STALE_RECONNECT, type HomeSelectView, type StripView } from "@/lib/accounts-view";
import { SettingRow } from "../settings-rows";

// Settings › Accounts' notices and Home row (#621; ADR-0164 §3). The notices
// lead the section while something needs the user, each with the one button
// that fixes it (the expired legacy key, ADR-0138 §12; dead keys, §8; a
// hub-connected client, §7). The Home row sits in its Provider's Container,
// hidden at one Account (ADR-0136 §5). Pure.

export function AccountStrips({
  strips,
  legacyFlow,
  sendKeysBusy,
  sendKeysError,
  onLegacyReconnect,
  onReconnect,
  onSendKeys,
}: {
  strips: readonly StripView[];
  // The Connect flow opened from the legacy strip, under it; else null.
  legacyFlow: React.ReactNode;
  sendKeysBusy: boolean;
  sendKeysError: string | null;
  onLegacyReconnect: () => void;
  // Open that Account's Connect.
  onReconnect: (accountKey: string) => void;
  onSendKeys: (next: boolean) => void;
}): React.ReactElement | null {
  if (strips.length === 0 && (legacyFlow === null || legacyFlow === undefined)) return null;
  return (
    <div className="acct-strips">
      {strips.map((strip) => {
        switch (strip.kind) {
          case "legacy":
            return (
              <div key="legacy" className="acct-strip-group">
                <div className="acct-strip warn" role="note">
                  <span>
                    <b>{strip.lead}</b> {strip.rest}
                  </span>
                  {legacyFlow ? null : (
                    <button type="button" className="chip warn" onClick={onLegacyReconnect}>
                      {strip.action}
                    </button>
                  )}
                </div>
                {legacyFlow ? <div className="acct-flow">{legacyFlow}</div> : null}
              </div>
            );
          case "reconnect":
            return (
              <div key="reconnect" className="acct-strip warn" role="note">
                <span>
                  <b>{strip.headline}:</b>{" "}
                  {strip.accounts.map((a, i) => (
                    <span key={a.key}>
                      {i > 0 ? ", " : ""}
                      <button
                        type="button"
                        className="acct-link"
                        onClick={() => onReconnect(a.key)}
                      >
                        {a.label}
                      </button>
                    </span>
                  ))}
                  . {strip.tail}
                </span>
                {strip.accounts[0] !== undefined ? (
                  <button
                    type="button"
                    className="chip warn"
                    onClick={() => onReconnect(strip.accounts[0]!.key)}
                  >
                    {STALE_RECONNECT}
                  </button>
                ) : null}
              </div>
            );
          case "hub":
            return (
              <div key="hub" className="acct-strip-group">
                <div className="acct-strip" role="note">
                  <span>
                    {strip.lead}
                    <b>{strip.host}</b>
                    {strip.tail}
                    {strip.chatgpt}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={strip.sendKeys.on}
                    disabled={sendKeysBusy}
                    title={strip.sendKeys.title}
                    className="toggle"
                    onClick={() => onSendKeys(!strip.sendKeys.on)}
                  >
                    {strip.sendKeys.label}
                    <span className="track" aria-hidden />
                  </button>
                </div>
                {sendKeysError !== null ? <p className="err">{sendKeysError}</p> : null}
              </div>
            );
        }
      })}
      {/* The legacy flow outlives its strip: the strip goes once the new key
          replaces the legacy one, while the result step still shows. */}
      {legacyFlow && !strips.some((s) => s.kind === "legacy") ? (
        <div className="acct-flow">{legacyFlow}</div>
      ) : null}
    </div>
  );
}

// The option values pair the Organization and the Account.
function optionValue(o: { organizationUuid: string; accountUuid: string | null }): string {
  return `${o.organizationUuid}|${o.accountUuid ?? ""}`;
}

// A Provider's Home row: the select of its tracked Accounts' Memberships.
export function HomeRow({
  title,
  description,
  select,
  anchored = true,
  onPick,
}: {
  title: string;
  description: string;
  select: HomeSelectView;
  // Whether the row carries the Home membership's anchor: only the first
  // Provider's does, so two Providers' rows never share one.
  anchored?: boolean;
  onPick: (organizationUuid: string, accountUuid: string) => void;
}): React.ReactElement {
  const chosen = select.options.find((o) => o.selected);
  return (
    <SettingRow
      title={title}
      description={description}
      id={anchored ? undefined : null}
      control={
        <div className="select-wrap acct-home-select">
          <select
            className="input"
            aria-label={
              select.showMark ? `${select.providerName} Home membership` : "Home membership"
            }
            value={chosen === undefined ? "" : optionValue(chosen)}
            onChange={(e) => {
              const [organizationUuid, accountUuid] = e.target.value.split("|");
              if (organizationUuid && accountUuid) onPick(organizationUuid, accountUuid);
            }}
          >
            {chosen === undefined ? <option value="">Choose a Membership…</option> : null}
            {select.options.map((o) => (
              <option key={optionValue(o)} value={optionValue(o)}>
                {o.label}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden />
        </div>
      }
    />
  );
}
