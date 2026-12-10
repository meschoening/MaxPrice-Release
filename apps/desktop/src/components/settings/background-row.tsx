import { SETTINGS_SECTIONS } from "@/lib/settings-sections";
import { useSettings, useUpdateSettings } from "@/state/use-settings";
import { RowSwitch, SettingRow } from "./settings-rows";

// Background residency toggle (map #168 / M1): whether closing the main window
// hides it to the tray (default) or quits. Governs the CLOSE BUTTON only —
// Quit (tray menu, macOS Cmd+Q) always exits. The Rust shell reads the field
// straight from settings.json at close time, so the write below is the whole
// wiring: no push, no relaunch. A row with its switch (ADR-0164 §2).
//
// NOT rendered on Linux: the parent gates the whole row on
// `backgroundResidencySupported()`. T6 planned to render it there with a
// Rust-side Host gate as a silent AND, but the Linux leg was ruled out of
// scope — no tray is built, so the close always quits and the row's line
// would promise a tray that cannot exist.
export function BackgroundRow(): React.ReactElement {
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  const on = settings?.keepRunningInBackground ?? true;
  return (
    <SettingRow
      title={SETTINGS_SECTIONS.background}
      description="Closing the window keeps MaxPrice in the tray, still tracking usage and limits. Quit from the tray to exit. Off, closing the window quits."
      control={
        <RowSwitch
          label="Keep running in background"
          on={on}
          onToggle={() => void update({ keepRunningInBackground: !on })}
        />
      }
    />
  );
}
