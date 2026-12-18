import { useMemo } from "react";
import { scopeStateOf, trackedScopeMemberships } from "@maxprice/shared";
import { limitArea, limitAreaHead, type LimitArea } from "@/lib/limit-area";
import { rosterWindowState } from "@/lib/organization-scope-view";
import { loneChatgptMembership } from "@/lib/provider-scope-view";
import { useLiveStatus } from "./use-live-status";
import { useOrganizationLabels, useOrganizations } from "./use-organizations";
import { useProviderChoice } from "./use-provider-choice";
import { useScope } from "./use-scope";
import { useScopeMemberships } from "./use-scope-memberships";
import { useSettings } from "./use-settings";

// Live's limit area over the Scope's Memberships (#637 D7, ADR-0142 §2):
// `limitArea` over `/api/accounts`' readings, the Organization labels, the
// roster's plan words and Window states. `kind: "single"` while the Scope
// holds one Membership: the head Membership's card, undefined until settings
// and `/api/accounts` answer. ChatGPT's Memberships read their limits and
// connections off the status (`chatgpt`, `codexBinary`; #801), and this
// machine's Keychain homes (`codexKeychain`; #893).
export function useLimitArea(nowMs: number): LimitArea {
  const { memberships, accounts } = useScopeMemberships();
  const { data: settings } = useSettings();
  const { quotaOrganization, selection } = useScope();
  const labels = useOrganizationLabels();
  const { data } = useOrganizations();
  const roster = data?.organizations;
  const chatgpt = useLiveStatus((s) => s.chatgpt);
  const codexBinary = useLiveStatus((s) => s.codexBinary);
  const codexKeychain = useLiveStatus((s) => s.codexKeychain);
  const choice = useProviderChoice((s) => s.provider);
  const head = useMemo(
    () =>
      settings === undefined || accounts === undefined
        ? undefined
        : limitAreaHead(
            trackedScopeMemberships(accounts, scopeStateOf(settings)),
            quotaOrganization,
            accounts,
            choice,
          ),
    [settings, accounts, quotaOrganization, choice],
  );
  // A one-Account install whose Account is ChatGPT's reads its own
  // Membership's card and Credits, not the Claude head (#801).
  const lone = useMemo(
    () =>
      memberships.length > 0 || settings === undefined || accounts === undefined
        ? null
        : loneChatgptMembership(accounts, settings, selection, choice),
    [memberships, settings, accounts, selection, choice],
  );
  return useMemo(
    () =>
      limitArea({
        memberships: lone === null ? memberships : [lone],
        head,
        accounts: accounts ?? [],
        organizationLabels: labels,
        plans: new Map((roster ?? []).map((o) => [o.uuid, o.plan])),
        windowState: (uuid, window) => rosterWindowState(roster, uuid, window),
        chatgpt,
        codexBinary,
        codexKeychain,
        nowMs,
      }),
    [memberships, lone, head, accounts, labels, roster, chatgpt, codexBinary, codexKeychain, nowMs],
  );
}
