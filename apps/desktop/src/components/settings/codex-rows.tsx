import { codexBinaryRow, codexPathsList, CODEX_PATHS_ROW } from "@/lib/codex-rows";
import { SETTINGS_SECTIONS } from "@/lib/settings-sections";
import { pickFile } from "@/lib/pick-path";
import { insideTauri } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { AddPathButton, PathList } from "./claude-paths-row";
import { SettingRow } from "./settings-rows";

// Settings › Data's two Codex rows (ADR-0168 §3, #801), under Claude data
// paths while ChatGPT is a Tracked provider. Codex data paths is Claude data
// paths' list over `codexPaths` (ADR-0153 §7), offering a `$CODEX_HOME` the
// list leaves out. Codex names the binary limits are read with; its chooser
// is the file dialog Add path's folder picker uses, and writes the
// `codexBinary` setting the sidecar tries first (ADR-0152 §5). Each word is
// `lib/codex-rows.ts`'s.

export function CodexPathsRow({
  codexPaths,
  codexHomes,
  unlisted,
  onChange,
}: {
  codexPaths: readonly string[] | undefined;
  codexHomes: readonly string[] | null;
  unlisted: string | null;
  onChange: (next: string[]) => void;
}): React.ReactElement {
  const { paths, empty } = codexPathsList(codexPaths, codexHomes);
  return (
    <SettingRow
      title={SETTINGS_SECTIONS.codexPaths}
      description={CODEX_PATHS_ROW.description}
      control={<AddPathButton paths={paths} onChange={onChange} />}
      below={
        <PathList
          paths={paths}
          empty={empty}
          unlisted={unlisted === null ? [] : [unlisted]}
          variable="CODEX_HOME"
          agent="Codex"
          onChange={onChange}
        />
      }
    />
  );
}

export function CodexBinaryRow({
  status,
  setting,
  onChange,
}: {
  status: Parameters<typeof codexBinaryRow>[0];
  setting: string | undefined;
  onChange: (path: string) => void;
}): React.ReactElement {
  const row = codexBinaryRow(status, setting);
  const tauriHost = insideTauri();
  return (
    <SettingRow
      title={SETTINGS_SECTIONS.codex}
      description={
        row.warn ? (
          <span className="codex-warn">
            <span className="dot warn" aria-hidden />
            {row.description}
          </span>
        ) : (
          row.description
        )
      }
      control={
        <button
          type="button"
          className={cn("chip", row.filled && "active")}
          disabled={!tauriHost}
          title={tauriHost ? undefined : "Choosing Codex needs the desktop app"}
          onClick={() =>
            void pickFile().then((picked) => {
              if (picked !== null && picked !== setting) onChange(picked);
            })
          }
        >
          {row.button}
        </button>
      }
    />
  );
}
