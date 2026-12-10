import { labelDirectoryEntryPath, type LabelDirectoryKind } from "@maxprice/shared";
import { CliError, EXIT } from "./cli";
import {
  liveAccounts,
  liveChatgptAccounts,
  liveOrganizations,
  liveWorkspaces,
  nameMatches,
  type Named,
  offlineAccounts,
  offlineChatgptAccounts,
  offlineOrganizations,
  offlineWorkspaces,
  openLabelDirectory,
  openRoster,
  resolveName,
  shortId,
  storedAccounts,
} from "./hub-names";
import type { OperatorVerb } from "./index";
import { applyLabelRename, checkedLabel, type LabelTarget, refusesTheLabel } from "./label-rename";
import { refusal, type RunningHub } from "./operator-client";

// `maxprice-hub label account|org` (ADR-0140 §9) and `key set`'s label
// (§8): the operator's rename of one Label directory entry, as the console's
// Rename writes it. The Headless Hub has no console, so its terminal is the
// only place on the Hub to rename. Both paths keep one rule set
// (label-rename.ts): through a running Hub, its own PUT applies it; with
// none, this process applies it to label-directory.json under serve.lock.
// Each refusal is exit 2 in the route's words, as the store verbs' are.

// A rename refused, exit 2 in the route's words (or the offline edit's, the
// same). `ofTheLabel` when the label itself was refused, invalid or in use
// (refusesTheLabel), so another label could pass: `key set`'s prompt asks
// again for these alone, and says any other refusal left the label unwritten.
export class LabelRefused extends CliError {
  constructor(
    readonly ofTheLabel: boolean,
    message: string,
  ) {
    super(EXIT.USAGE, message);
    this.name = "LabelRefused";
  }
}

// The route's PUT: `label` already checked, or null to clear it.
export async function liveLabel(
  hub: RunningHub,
  kind: LabelDirectoryKind,
  uuid: string,
  label: string | null,
): Promise<void> {
  const path = labelDirectoryEntryPath(kind, uuid);
  const answer = await hub.request("PUT", path, { label });
  if (!answer.ok) {
    const error = refusal(answer, path);
    throw new LabelRefused(refusesTheLabel({ status: answer.status, error }), error);
  }
}

// The same rename on the data dir's files, its caller holding serve.lock. The
// Label directory is opened as `serve` opens it, converting a v6
// Organization directory first, and checked against what the files know: an
// Organization against the roster, an Account against secrets.json. A write
// that fails throws the store's own Error.
export function offlineLabel(
  dataDir: string,
  kind: LabelDirectoryKind,
  uuid: string,
  label: string | null,
  workspaces: readonly string[] = [],
): void {
  const directory = openLabelDirectory(dataDir);
  const target: LabelTarget =
    kind === "organizations"
      ? { kind, uuid, roster: openRoster(dataDir).organizations(), workspaces }
      : { kind, uuid, accounts: storedAccounts(dataDir) };
  const result = applyLabelRename(directory, target, label);
  if (typeof result !== "string") throw new LabelRefused(refusesTheLabel(result), result.error);
}

const WHAT = { accounts: "Account", organizations: "Organization" } as const;

// The Organizations and the ChatGPT workspaces `label org` matches among
// (ADR-0169 §1, #801), each once: a workspace a label already named is a
// directory row of the roster's answer too, and is named as a workspace.
function organizationCandidates(
  organizations: readonly Named[],
  workspaces: readonly Named[],
): Named[] {
  const byId = new Map(organizations.map((named) => [named.id, named]));
  for (const workspace of workspaces) byId.set(workspace.id, workspace);
  return [...byId.values()];
}

// `label account` names no ChatGPT Account (ADR-0169 §4): one that matches
// none of the Claude Accounts but a ChatGPT one is refused in words that say
// why, exit 2, rather than as unknown.
function refuseChatgptAccount(
  name: string,
  accounts: readonly Named[],
  chatgpt: readonly Named[],
): void {
  if (accounts.some((account) => nameMatches(name, account))) return;
  if (chatgpt.some((account) => nameMatches(name, account))) {
    throw new CliError(EXIT.USAGE, `${name} is a ChatGPT Account, which takes no label`);
  }
}

function labelledLine(kind: LabelDirectoryKind, id: string, label: string | null): string {
  return label === null
    ? `Unlabelled ${WHAT[kind]} ${shortId(id)}`
    : `Labelled ${WHAT[kind]} ${shortId(id)}: ${label}`;
}

// The command, both ways, for runOperatorVerb: `name` is matched as
// ADR-0140 §2 matches one (`resolveName`), among what the running Hub or the
// files know; `label` is the new label, or null for `--unset`. The label is
// checked here, before the Hub is reached, so an empty one sends nothing.
export function labelVerb(
  kind: LabelDirectoryKind,
  name: string,
  label: string | null,
): OperatorVerb {
  let next: string | null = null;
  if (label !== null) {
    const checked = checkedLabel(label);
    if ("error" in checked) throw new CliError(EXIT.USAGE, checked.error);
    next = checked.label;
  }
  const what = WHAT[kind];
  return {
    live: async (hub) => {
      let candidates: Named[];
      if (kind === "accounts") {
        candidates = await liveAccounts(hub);
        refuseChatgptAccount(name, candidates, liveChatgptAccounts(hub));
      } else {
        candidates = organizationCandidates(
          await liveOrganizations(hub),
          await liveWorkspaces(hub),
        );
      }
      const { id } = resolveName(what, name, candidates);
      await liveLabel(hub, kind, id, next);
      return labelledLine(kind, id, next);
    },
    offline: async (dataDir) => {
      const labels = openLabelDirectory(dataDir).labels();
      let candidates: Named[];
      let workspaces: Named[] = [];
      if (kind === "accounts") {
        candidates = offlineAccounts(dataDir, labels);
        refuseChatgptAccount(name, candidates, await offlineChatgptAccounts(dataDir));
      } else {
        workspaces = await offlineWorkspaces(dataDir, labels);
        candidates = organizationCandidates(offlineOrganizations(dataDir, labels), workspaces);
      }
      const { id } = resolveName(what, name, candidates);
      offlineLabel(
        dataDir,
        kind,
        id,
        next,
        workspaces.map((workspace) => workspace.id),
      );
      return labelledLine(kind, id, next);
    },
  };
}
