import { useState } from "react";
import { DEFAULT_SETTINGS } from "@maxprice/shared";
import { useSettings, useUpdateSettings } from "@/state/use-settings";
import { useLiveStatus } from "@/state/use-live-status";
import { ClaudePathsRow } from "@/components/settings/claude-paths-row";
import { CodexBinaryRow, CodexPathsRow } from "@/components/settings/codex-rows";
import { TimezoneSelect } from "@/components/settings/TimezoneSelect";
import { WeekRow } from "@/components/settings/week-row";
import { UpdatesRow } from "@/components/settings/updates-row";
import { PricingRow } from "@/components/settings/pricing-row";
import { BackgroundRow } from "@/components/settings/background-row";
import { backgroundResidencySupported } from "@/lib/background-residency";
import {
  SETTINGS_SECTIONS as SECTION,
  settingsSectionId,
  type SettingsPageSection,
} from "@/lib/settings-sections";
import { AutostartRow } from "@/components/settings/autostart-row";
import { useAutostart } from "@/state/use-autostart";
import { AppearanceRows } from "@/components/settings/appearance-rows";
import { ResetRow } from "@/components/settings/reset-row";
import { AppInfoRow } from "@/components/settings/app-info-row";
import { HubRows } from "@/components/settings/hub-rows";
import { StorageSection } from "@/components/settings/storage-section";
import { StorageActions } from "@/components/settings/storage-actions";
import { STORAGE_COPY } from "@/lib/storage-view";
import { disconnectHub } from "@/lib/hub-config";
import { Seg, SettingRow, SettingsBox } from "@/components/settings/settings-rows";
import { SettingsIndex, SettingsPageSectionView } from "@/components/settings/settings-index";
import { AccountsCluster } from "@/components/settings/accounts/accounts-cluster";
import { COST_MODE_OPTIONS, TIME_FORMAT_OPTIONS } from "@maxprice/shared";

// Settings page (`/settings`, ADR-0014, ADR-0164): one page holding every
// section in order — Accounts, Data, Storage, Connections, Application,
// Appearance — with the index beside it (`settings-index.tsx`) that marks the
// section in view and jumps to one. Each section is headed by its name; each
// setting is one row (`SettingRow`), and a section's rows share one Container.
// Reads via `useSettings`, writes via `useUpdateSettings`; its Cost mode row
// is the client's only control for the cost mode.

// Whether closing the window can mean anything but "quit" here (map #168).
// Read once: neither the host nor the platform changes under a
// running renderer.
const BACKGROUND_RESIDENCY = backgroundResidencySupported();

export function SettingsPage(): React.ReactElement {
  // While the settings query loads, fall back to defaults so the page renders
  // a coherent form rather than blank controls.
  const { data: settings } = useSettings();
  const current = settings ?? DEFAULT_SETTINGS;
  const update = useUpdateSettings();
  const unlistedConfigDirRoots = useLiveStatus((s) => s.unlistedConfigDirRoots);
  const codexHomes = useLiveStatus((s) => s.codexHomes);
  const unlistedCodexHome = useLiveStatus((s) => s.unlistedCodexHome);
  const codexBinary = useLiveStatus((s) => s.codexBinary);
  // Data's Codex rows show while ChatGPT is tracked (ADR-0168 §3).
  const chatgptTracked = current.trackedProviders.includes("openai");
  // Accounts needs the user (ADR-0164 §3, ADR-0168 §2): the index's Accounts
  // entry carries a dot while Accounts' notice asks for a reconnect, or a
  // tracked ChatGPT is signed out, has no Codex to read with, or no home.
  const [accountsAttention, setAccountsAttention] = useState(false);

  // Hides the Start at login row until the shell answers (an IPC round trip,
  // so no flash) and for good on "unsupported" — Linux (autostart is out of
  // this map's scope there, T6) and the Tauri-less Vite debug host. The row
  // shares the query via its cache.
  const autostartState = useAutostart().data;

  // Reset tears down the hub too: writing DEFAULT_SETTINGS alone clears hubUrl
  // in settings.json but leaves the running sidecar hub-connected and the
  // keychain password alive. disconnectHub owns the keychain → settings → push
  // ordering (see lib/hub-config), shared with the Usage hub row's Disconnect;
  // Reset passes DEFAULT_SETTINGS as its settings payload. Reset must not fail
  // on a down sidecar (or absent Tauri host), hence the warn-only catch.
  const reset = (): void => {
    void disconnectHub(() => update(DEFAULT_SETTINGS)).catch((e) =>
      console.warn("hub teardown failed on reset:", e),
    );
  };

  const timeFormat = TIME_FORMAT_OPTIONS.find((o) => o.value === current.timeFormat);
  const costMode = COST_MODE_OPTIONS.find((o) => o.value === current.costMode);

  const body: Record<SettingsPageSection, React.ReactNode> = {
    // Accounts (#621, #639): the notice, a Container per Provider, Gateways
    // and Unattributed usage. `?connect=<account>` opens that Account's
    // Connect (#638's D3).
    Accounts: (
      <AccountsCluster
        onAttention={setAccountsAttention}
        onAddCodexPath={() =>
          document
            .getElementById(settingsSectionId(SECTION.codexPaths))
            ?.scrollIntoView({ block: "center", behavior: "smooth" })
        }
      />
    ),
    Data: (
      <SettingsBox>
        <ClaudePathsRow
          paths={current.claudePaths}
          unlisted={unlistedConfigDirRoots}
          onChange={(claudePaths) => void update({ claudePaths })}
        />
        {chatgptTracked ? (
          <>
            <CodexPathsRow
              codexPaths={current.codexPaths}
              codexHomes={codexHomes}
              unlisted={unlistedCodexHome}
              onChange={(codexPaths) => void update({ codexPaths })}
            />
            <CodexBinaryRow
              status={codexBinary}
              setting={current.codexBinary}
              onChange={(codexBinaryPath) => void update({ codexBinary: codexBinaryPath })}
            />
          </>
        ) : null}
        {/* The zone decides which DAY an event buckets into, the format how
            a clock time READS (ADR-0060). Week follows them because the
            anchored modes are wall-clock, in the zone chosen just above. */}
        <SettingRow
          title={SECTION.timezone}
          description="Used for bucketing daily totals, and how times are displayed."
          control={
            <TimezoneSelect
              value={current.timezone}
              onChange={(timezone) => void update({ timezone })}
            />
          }
        />
        <SettingRow
          title={SECTION.timeFormat}
          description={timeFormat?.hint}
          control={
            <Seg
              label="Time format"
              options={TIME_FORMAT_OPTIONS}
              value={current.timeFormat}
              onChange={(next) => void update({ timeFormat: next })}
            />
          }
        />
        <WeekRow value={current.week} onChange={(week) => void update({ week })} />
        <SettingRow
          title={SECTION.costMode}
          description={costMode?.hint}
          control={
            <Seg
              label="Cost mode"
              options={COST_MODE_OPTIONS}
              value={current.costMode}
              onChange={(next) => void update({ costMode: next })}
            />
          }
        />
      </SettingsBox>
    ),
    // The facts (the disk bar) and the actions (Clean up, Forget shared
    // usage) are two rows of one Container (T3, #127).
    Storage: (
      <SettingsBox>
        <SettingRow
          title={SECTION.diskUsage}
          description={STORAGE_COPY.desc}
          below={<StorageSection />}
        />
        <SettingRow
          title={SECTION.cleanUp}
          description={STORAGE_COPY.actDesc}
          below={<StorageActions />}
        />
      </SettingsBox>
    ),
    Connections: (
      <SettingsBox>
        <HubRows />
      </SettingsBox>
    ),
    // The two residency switches lead Application — Background first (it
    // governs the more common gesture), Start at login beneath it (map #168).
    // Both hide where they cannot mean anything: Background off Linux and
    // outside Tauri, Start at login on an "unsupported" state. Updates and
    // Pricing, the two "ask upstream" actions, read as a pair (ADR-0085); the
    // facts close it (T3, map #100).
    Application: (
      <SettingsBox>
        {BACKGROUND_RESIDENCY ? <BackgroundRow /> : null}
        {autostartState !== undefined && autostartState !== "unsupported" ? <AutostartRow /> : null}
        <UpdatesRow />
        <PricingRow />
        <ResetRow onReset={reset} />
        <AppInfoRow />
      </SettingsBox>
    ),
    Appearance: (
      <SettingsBox>
        <AppearanceRows />
      </SettingsBox>
    ),
  };

  return (
    <SettingsIndex attention={{ Accounts: accountsAttention }}>
      {(name) => (
        <SettingsPageSectionView key={name} name={name}>
          {body[name]}
        </SettingsPageSectionView>
      )}
    </SettingsIndex>
  );
}
