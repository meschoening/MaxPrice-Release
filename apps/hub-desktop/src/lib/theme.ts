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
// re-stamping while the preference is "system"; this hook owns the Appearance
// card's two choices (ADR-0160 §9). Both sides share one contract: the
// Theme preference key holds an EXPLICIT preference ("light" | "dark") or is
// absent for "system", the Dark theme key holds "classic" or is absent for
// Black, and <html data-theme> always carries the RESOLVED Theme (ADR-0160).
//
// That contract's pure half — the types and parse/resolve — lives in @maxprice/shared (src/theme.ts), one impl for this
// console and the desktop app alike; it is re-exported below so app code has a
// single theme import. What stays here is genuinely app-local: the storage keys
// (they pair with THIS app's public/theme-boot.js, not with the desktop app's) and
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

function resolve(pref: ThemePref, darkTheme: DarkTheme): Theme {
  return resolveTheme(pref, darkTheme, window.matchMedia("(prefers-color-scheme: dark)").matches);
}

function stamp(pref: ThemePref, darkTheme: DarkTheme): void {
  document.documentElement.dataset.theme = resolve(pref, darkTheme);
}

// Re-run theme-boot.js's read-resolve-stamp against THIS document. The console
// never needs it (boot stamps it, Appearance re-stamps it), but the tray popout
// does: its webview is created at launch and only ever hidden/shown, so a
// single boot stamp would be frozen for the whole process and the popout would
// keep the launch Theme after Appearance changed it. Popout.tsx calls this on mount
// and on every show — see the effect there for why no IPC is involved.
export function applyStoredTheme(): void {
  stamp(readPref(), readDarkTheme());
}

// The Appearance card's two choices (ADR-0160 §9): the Theme preference
// and the Dark theme, each written to its key (absent for its default) and
// stamped at once. A storage write that is denied still stamps for this
// session, which is why each stamps from the chosen values rather than
// reading storage back.
export function useTheme(): {
  pref: ThemePref;
  darkTheme: DarkTheme;
  choosePref: (next: ThemePref) => void;
  chooseDarkTheme: (next: DarkTheme) => void;
} {
  const [pref, setPref] = useState<ThemePref>(readPref);
  const [darkTheme, setDarkTheme] = useState<DarkTheme>(readDarkTheme);
  const write = (key: string, value: string | null): void => {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // Storage denied: the stamp below still applies for this session.
    }
  };
  return {
    pref,
    darkTheme,
    choosePref: (next) => {
      write(STORAGE_KEY, next === "system" ? null : next);
      stamp(next, darkTheme);
      setPref(next);
    },
    chooseDarkTheme: (next) => {
      write(DARK_THEME_KEY, next === "black" ? null : next);
      stamp(pref, next);
      setDarkTheme(next);
    },
  };
}
