import { FolderOpen, Plus, X } from "lucide-react";
import { openPath } from "@tauri-apps/plugin-opener";
import { SETTINGS_SECTIONS } from "@/lib/settings-sections";
import { pickDirectory } from "@/lib/pick-path";
import { insideTauri } from "@/lib/tauri";
import { StateLine } from "@/components/state-lines";
import { SettingRow } from "./settings-rows";

// Settings › Claude data paths — the editable list of Claude data roots
// (`settings.claudePaths`, ADR-0014), a row (ADR-0164 §2) with "Add path" as
// its control and the list under its text: rows are flat tint leafs with
// reveal/remove icon buttons, and the no-paths case is an amber trouble line
// (ADR-0166 §10).
//
// `unlisted` is the status's `unlistedConfigDirRoots` (#679): the `projects`
// folders `$CLAUDE_CONFIG_DIR` names that this list leaves out. The list wins
// over the variable (ADR-0014's 2026-11-14 note), so each is something to
// connect: its sentence with an Add button, which appends it as a path like
// any other.
//
// Settings › Codex data paths (`codex-rows.tsx`, #801) is the same list over
// `codexPaths`, so the list, Add path and the unlisted-variable offer are
// shared from here (the pickers are `lib/pick-path.ts`'s).
//
// The dialog/opener plugin calls throw outside a Tauri host (standalone Vite),
// so the two plugin-backed buttons ("Add path", "Open in <file manager>") are
// rendered `disabled` + dimmed there — a legible degraded state rather than a
// dead click. The remove button is pure JS and stays live under Vite.

// "Finder" on macOS, "Explorer" on Windows, "file manager" elsewhere — the
// label on the reveal button. Resolved once at module load.
const FILE_MANAGER =
  typeof navigator !== "undefined" && /Mac/i.test(navigator.platform)
    ? "Finder"
    : typeof navigator !== "undefined" && /Win/i.test(navigator.platform)
      ? "Explorer"
      : "file manager";

// A row's "Add path" button: picks a folder and appends it, unless listed.
export function AddPathButton({
  paths,
  onChange,
}: {
  paths: readonly string[];
  onChange: (next: string[]) => void;
}): React.ReactElement {
  const tauriHost = insideTauri();
  const addPath = async (): Promise<void> => {
    const picked = await pickDirectory();
    if (picked === null || paths.includes(picked)) return;
    onChange([...paths, picked]);
  };
  return (
    <button
      type="button"
      className="chip"
      disabled={!tauriHost}
      title={tauriHost ? undefined : "Adding a path needs the desktop app"}
      onClick={() => void addPath()}
    >
      <Plus aria-hidden />
      Add path
    </button>
  );
}

// The listed paths, each with reveal and remove; `empty` is the trouble line
// with none; and each unlisted folder the Agent's variable names, offered as
// something to connect (#679).
export function PathList({
  paths,
  empty,
  unlisted,
  variable,
  agent,
  onChange,
}: {
  paths: readonly string[];
  // The trouble line with no path listed; null shows nothing (no answer yet).
  empty: { title: string; reason: string } | null;
  unlisted: readonly string[];
  // The environment variable and the Agent it points: `CLAUDE_CONFIG_DIR`
  // and Claude Code, `CODEX_HOME` and Codex.
  variable: string;
  agent: string;
  onChange: (next: string[]) => void;
}): React.ReactElement {
  const tauriHost = insideTauri();
  return (
    <div className="s-stack">
      {paths.length === 0 ? (
        empty === null ? null : (
          <StateLine tone="warn" title={empty.title} reason={empty.reason} />
        )
      ) : (
        <ul className="paths">
          {paths.map((path) => (
            <li key={path} className="path-row">
              <span className="p" title={path}>
                {path}
              </span>
              <button
                type="button"
                className="path-btn"
                disabled={!tauriHost}
                title={
                  tauriHost
                    ? `Open in ${FILE_MANAGER}`
                    : `Opening in ${FILE_MANAGER} needs the desktop app`
                }
                aria-label={`Open ${path} in ${FILE_MANAGER}`}
                onClick={() => {
                  openPath(path).catch((err: unknown) => {
                    console.error("[settings] reveal path failed:", err);
                  });
                }}
              >
                <FolderOpen aria-hidden />
              </button>
              <button
                type="button"
                className="path-btn rm"
                title="Remove path"
                aria-label={`Remove ${path}`}
                onClick={() => onChange(paths.filter((p) => p !== path))}
              >
                <X aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Exact matches are dropped here too, so a just-added folder's hint
          goes at once rather than when the sidecar's next status lands. */}
      {unlisted
        .filter((root) => !paths.includes(root))
        .map((root) => (
          <StateLine
            key={root}
            className="path-hint"
            reason={
              <>
                <b>{variable}</b> points {agent} at <b>{root}</b>, which isn&apos;t in this list.
              </>
            }
            action={
              <button
                type="button"
                className="chip"
                aria-label={`Add ${root}`}
                onClick={() => onChange([...paths, root])}
              >
                <Plus aria-hidden />
                Add
              </button>
            }
          />
        ))}
    </div>
  );
}

export function ClaudePathsRow({
  paths,
  unlisted = [],
  onChange,
}: {
  paths: string[];
  unlisted?: readonly string[];
  onChange: (next: string[]) => void;
}): React.ReactElement {
  return (
    <SettingRow
      title={SETTINGS_SECTIONS.claudePaths}
      description="Directories scanned for Claude Code JSONL usage logs."
      control={<AddPathButton paths={paths} onChange={onChange} />}
      below={
        <PathList
          paths={paths}
          empty={{
            title: "No Claude data paths configured.",
            reason: "Add one with Add path, or reset to defaults.",
          }}
          unlisted={unlisted}
          variable="CLAUDE_CONFIG_DIR"
          agent="Claude Code"
          onChange={onChange}
        />
      }
    />
  );
}
