import { useState } from "react";
import {
  parseDarkTheme,
  parseThemePref,
  resolveTheme,
  type DarkTheme,
  type Theme,
  type ThemePref,
} from "@maxprice/shared";

// The in-app half of the theme mechanism (ADR-0043). public/theme-boot.js
// stamps the resolved data-theme before first paint and owns OS-flip
// re-stamping while the preference is "system"; this hook owns Settings ›
// Appearance's Theme choice (ADR-0162 §1: the top bar's Appearance button
// opens it and changes nothing itself). Both sides share one contract: the
// Theme preference key holds an EXPLICIT preference ("light" | "dark") or is
// absent for "system", the Dark theme key holds "classic" or is absent for
// Black, and <html data-theme> always carries the RESOLVED Theme (ADR-0160).
//
// That contract's pure half — the types and parse/resolve — lives in
// @maxprice/shared (src/theme.ts), one impl for this app and the hub console
// alike; it is re-exported below so app code has a
// single theme import. What stays here is genuinely app-local: the storage keys
// (they pair with THIS app's public/theme-boot.js, not with the hub's) and
// the document/localStorage access, which the renderer bundle can't share.
const STORAGE_KEY = "maxprice-theme";
const DARK_THEME_KEY = "maxprice-dark-theme";

export {
  parseDarkTheme,
  parseThemePref,
  resolveTheme,
  type DarkTheme,
  type Theme,
  type ThemePref,
} from "@maxprice/shared";

function readPref(): ThemePref {
  try {
    return parseThemePref(localStorage.getItem(STORAGE_KEY));
  } catch {
    return "system";
  }
}

function readDarkTheme(): DarkTheme {
  try {
    return parseDarkTheme(localStorage.getItem(DARK_THEME_KEY));
  } catch {
    return "black";
  }
}

function resolve(pref: ThemePref, darkTheme: DarkTheme = readDarkTheme()): Theme {
  return resolveTheme(pref, darkTheme, window.matchMedia("(prefers-color-scheme: dark)").matches);
}

// Re-stamp <html data-theme> from the stored preference (the hub popout's
// pattern; map #168 M3): the popout webview is created at launch and only ever
// hidden/shown — never reloaded — so theme-boot.js's before-first-paint stamp
// would otherwise freeze it in the launch-time mode while the main window's
// Settings › Appearance changes it. Called on every popout show.
export function applyStoredTheme(): void {
  document.documentElement.dataset.theme = resolve(readPref());
}

export function useTheme(): { pref: ThemePref; choose: (next: ThemePref) => void } {
  const [pref, setPref] = useState<ThemePref>(readPref);
  const choose = (next: ThemePref): void => {
    try {
      if (next === "system") localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage denied — the stamp below still applies for this session.
    }
    document.documentElement.dataset.theme = resolve(next);
    setPref(next);
  };
  return { pref, choose };
}

// Settings' Dark theme (ADR-0160 §2): which look fills the night side, Black
// or Classic. Black is stored as the key's absence, so an install that never
// chose stays on Black with nothing written.
export function useDarkTheme(): { darkTheme: DarkTheme; choose: (next: DarkTheme) => void } {
  const [darkTheme, setDarkTheme] = useState<DarkTheme>(readDarkTheme);
  const choose = (next: DarkTheme): void => {
    try {
      if (next === "black") localStorage.removeItem(DARK_THEME_KEY);
      else localStorage.setItem(DARK_THEME_KEY, next);
    } catch {
      // Storage denied — the stamp below still applies for this session.
    }
    document.documentElement.dataset.theme = resolve(readPref(), next);
    setDarkTheme(next);
  };
  return { darkTheme, choose };
}
