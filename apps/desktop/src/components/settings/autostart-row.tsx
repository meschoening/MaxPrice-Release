import { SETTINGS_SECTIONS } from "@/lib/settings-sections";
import { useAutostart, useSetAutostart } from "@/state/use-autostart";
import { RowSwitch, SettingRow } from "./settings-rows";

// The "Start at login" toggle (map #168 / M4; ADR-0077). No settings.json
// field backs this: the OS login entry is the record, `useAutostart` reads it
// fresh (60s poll), and `set_autostart` is the writer — registering with the
// `--hidden` launch arg so a sign-in launch is tray-only (charter decision 8).
// A row with its switch, as Background is (ADR-0164 §2). The parent gates the
// whole row on the state being known and supported, so this renders only
// where a login entry can exist.
export function AutostartRow(): React.ReactElement {
  const { data: state } = useAutostart();
  const set = useSetAutostart();
  const on = state === "on";
  // A dev build never owns the login entry (ADR-0051's denylist); the Rust
  // side refuses the write, and disabling here is what keeps the refusal from
  // ever being seen.
  const devBuild = state === "dev-build";
  return (
    <SettingRow
      title={SETTINGS_SECTIONS.autostart}
      description={
        devBuild
          ? "Not available in dev builds — only an installed MaxPrice may own the login entry."
          : state === "disabled-by-user"
            ? "Switched off in Task Manager's Startup tab. Turning this on re-enables it there too."
            : "MaxPrice launches hidden at sign-in — the tray icon is its only presence until you open it."
      }
      control={
        <RowSwitch
          label="Start at login"
          on={on}
          disabled={devBuild || set.isPending}
          onToggle={() => set.mutate(!on)}
        />
      }
    />
  );
}
