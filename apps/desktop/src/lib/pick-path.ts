import { open } from "@tauri-apps/plugin-dialog";
import { insideTauri } from "./tauri";

// The file dialog Settings' path rows open (`@tauri-apps/plugin-dialog`):
// Add path's folder picker (Claude and Codex data paths, and Accounts' `Add a
// Codex data path`, #801), and the Codex row's binary chooser. Each resolves
// the chosen path, or null on cancel, a failure, or outside a Tauri host,
// where the plugin throws.

export async function pickDirectory(): Promise<string | null> {
  return pick(true);
}

export async function pickFile(): Promise<string | null> {
  return pick(false);
}

async function pick(directory: boolean): Promise<string | null> {
  if (!insideTauri()) return null;
  try {
    const picked = await open({ directory, multiple: false });
    // `open` returns null on cancel, a string for a single pick.
    return typeof picked === "string" ? picked : null;
  } catch (err) {
    console.error("[settings] choosing a path failed:", err);
    return null;
  }
}
