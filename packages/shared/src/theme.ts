// The pure half of the theme mechanism (ADR-0043, ADR-0160) — the preference
// contract both apps speak: the Desktop client's Settings › Appearance and the
// hub console's Appearance card (apps/hub-desktop/src/components/AppearanceCard.tsx).
//
// Everything here is DOM-free. Each app's src/lib/theme.ts owns the parts that
// touch the machine — the localStorage keys it shares with its own
// public/theme-boot.js, the <html data-theme> stamp, and the useTheme hook —
// and re-exports this contract so app code has one theme import.

// The Theme preference (ADR-0160 §2): Match the system, Light or Dark.
export type ThemePref = "system" | "light" | "dark";

// The Dark theme (ADR-0160 §2): which look fills the night side.
export type DarkTheme = "black" | "classic";

// A Theme (ADR-0160 §1): the one look a surface is drawn in, and the value
// <html data-theme> carries. Never "dark" and never "system".
export type Theme = "light" | DarkTheme;

// The stored preference is EXPLICIT ("light" | "dark") or absent for "system".
// Anything else — a stale value, a hand-edited one — reads as "system".
export function parseThemePref(stored: string | null): ThemePref {
  return stored === "light" || stored === "dark" ? stored : "system";
}

// The stored Dark theme is "classic" or absent for Black (ADR-0160 §3: an
// install that never chose one shows Black, with no upgrade code). Anything
// else reads as Black.
export function parseDarkTheme(stored: string | null): DarkTheme {
  return stored === "classic" ? "classic" : "black";
}

// The resolved Theme that <html data-theme> carries (ADR-0160 §2): Light when
// the preference is Light, or Match the system while the system is light;
// otherwise the Dark theme. `osDark` is the caller's prefers-color-scheme
// reading, taken as a parameter so this stays DOM-free.
export function resolveTheme(pref: ThemePref, darkTheme: DarkTheme, osDark: boolean): Theme {
  const dark = pref === "dark" || (pref === "system" && osDark);
  return dark ? darkTheme : "light";
}
