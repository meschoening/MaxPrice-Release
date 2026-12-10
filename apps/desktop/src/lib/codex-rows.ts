import { CODEX_APP_SERVER_FLOOR, type CodexBinaryStatus } from "@maxprice/shared";
import { NO_CODEX_HOME } from "./accounts-view";

// Settings › Data's two Codex rows (ADR-0168 §3, #801), shown while ChatGPT
// is a Tracked provider, as pure data: `components/settings/codex-rows.tsx`
// renders them.

export const CODEX_PATHS_ROW = {
  description: "Each Codex home MaxPrice reads sessions from, while ChatGPT is tracked.",
} as const;

// The Codex data paths list: `codexPaths` as settings.json names it, else the
// homes the sidecar reads now (`$CODEX_HOME`, else `~/.codex`, ADR-0153 §7),
// so an edit starts from what is read. Its empty line shows only once there
// is an answer: a listed `codexPaths`, or a status naming the homes.
export function codexPathsList(
  codexPaths: readonly string[] | undefined,
  codexHomes: readonly string[] | null,
): { paths: string[]; empty: { title: string; reason: string } | null } {
  const paths = [...(codexPaths ?? codexHomes ?? [])];
  const answered = codexPaths !== undefined || codexHomes !== null;
  return {
    paths,
    empty: answered
      ? { title: NO_CODEX_HOME.title, reason: NO_CODEX_HOME.reason(codexPaths) }
      : null,
  };
}

export interface CodexBinaryRowView {
  // The row leads with a warn dot: none found, or one too old (ADR-0152 §5).
  warn: boolean;
  description: string;
  // `Choose Codex…`, the filled button, with none usable; else `Change…`.
  button: "Choose Codex…" | "Change…";
  filled: boolean;
}

const READS = "MaxPrice starts Codex for a moment every 5 minutes to read limits.";

// The Codex row: the binary limits are read with, its version and where it
// was found (the status's `codexBinary`, null before the first read), or why
// limits come from Codex's logs alone.
export function codexBinaryRow(
  status: CodexBinaryStatus | null,
  setting: string | undefined,
): CodexBinaryRowView {
  switch (status?.kind) {
    case "found":
      return {
        warn: false,
        description: `${READS} Codex ${status.version}, found at ${status.path}.`,
        button: "Change…",
        filled: false,
      };
    case "too-old":
      return {
        warn: true,
        description: `Codex ${status.version} at ${status.path} is too old to read limits; it needs ${CODEX_APP_SERVER_FLOOR} or newer. Limits come from Codex's logs alone.`,
        button: "Choose Codex…",
        filled: true,
      };
    case "none":
      return {
        warn: true,
        description:
          "No Codex found on this machine. Limits come from Codex's logs alone, so they update only while Codex runs.",
        button: "Choose Codex…",
        filled: true,
      };
    case undefined:
      return {
        warn: false,
        description: setting === undefined ? READS : `${READS} Set to ${setting}.`,
        button: "Change…",
        filled: false,
      };
  }
}
