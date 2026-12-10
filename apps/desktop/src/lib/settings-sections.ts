import { STORAGE_COPY } from "./storage-view";

// Settings' page sections (ADR-0164 §1), in page order: the index lists them,
// and each heads its part of the one page. Their anchors are
// `settingsSectionId(name)`: `settings-accounts` is `SETTINGS_ACCOUNTS_ANCHOR`,
// and `settings-appearance` the top bar's Appearance link.
export const SETTINGS_PAGE_SECTIONS = [
  "Accounts",
  "Data",
  "Storage",
  "Connections",
  "Application",
  "Appearance",
] as const;

export type SettingsPageSection = (typeof SETTINGS_PAGE_SECTIONS)[number];

// Settings' rows and titled Containers, in page order: the one list
// `Settings.tsx`'s rows and the ⌘K finder's Settings results
// (`finderSettings`) both read, so a renamed setting moves its finder result
// and anchor with it. The two Storage titles stay `STORAGE_COPY`'s, which owns
// that section's copy. Appearance is its section's anchor.
export const SETTINGS_SECTIONS = {
  // Accounts (#621, #639): the Home row and each Provider's Container
  // (ADR-0168 §1).
  homeMembership: "Home membership",
  claude: "Claude",
  chatgpt: "ChatGPT",
  gateways: "Gateways",
  unattributedUsage: "Unattributed usage",
  claudePaths: "Claude data paths",
  // Data's Codex rows, while ChatGPT is tracked (ADR-0168 §3).
  codexPaths: "Codex data paths",
  codex: "Codex",
  timezone: "Timezone",
  timeFormat: "Time format",
  week: "Week",
  costMode: "Cost mode",
  diskUsage: STORAGE_COPY.title,
  cleanUp: STORAGE_COPY.actTitle,
  usageHub: "Usage hub",
  background: "Background",
  autostart: "Start at login",
  updates: "Updates",
  pricing: "Pricing",
  reset: "Reset",
  appInfo: "App info",
  appearance: "Appearance",
  darkTheme: "Dark theme",
} as const;

export type SettingsSectionKey = keyof typeof SETTINGS_SECTIONS;

// A Settings anchor's id, from its title: the `id` its row, Container or page
// section renders, and the hash the finder opens it by (`/settings#settings-…`).
export function settingsSectionId(title: string): string {
  return `settings-${title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}`;
}
