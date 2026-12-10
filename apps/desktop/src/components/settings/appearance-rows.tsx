import { Check } from "lucide-react";
import type { DarkTheme } from "@maxprice/shared";
import { SETTINGS_SECTIONS } from "@/lib/settings-sections";
import { useDarkTheme, useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { RowSwitch, Seg, SettingRow } from "./settings-rows";

// Settings › Appearance (ADR-0160 §2, ADR-0164 §6): three cards, each a small
// picture of its look, that set both preferences at once (Black is Dark with
// Black, Light is Light, Classic is Dark with Classic), over a Match the system
// row and a Dark theme row. While Match the system is on, the Light card and
// the Dark theme's card are both marked, tagged By day and At night. The top
// bar's Appearance button opens this section and changes nothing itself. Both
// choices live in this app's own storage, outside settings.json, so Reset
// keeps them.

type Look = "black" | "light" | "classic";

const CARDS: readonly { look: Look; name: string; note: string }[] = [
  { look: "black", name: "Black", note: "True black" },
  { look: "light", name: "Light", note: "" },
  { look: "classic", name: "Classic", note: "The purple it had before" },
];

const DARK_THEMES: readonly { value: DarkTheme; label: string }[] = [
  { value: "black", label: "Black" },
  { value: "classic", label: "Classic" },
];

function osDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function AppearanceRows(): React.ReactElement {
  const { pref, choose } = useTheme();
  const { darkTheme, choose: chooseDark } = useDarkTheme();
  const matching = pref === "system";

  // The Dark theme first: the Theme preference's stamp resolves with the
  // stored Dark theme, so it must already be the chosen one.
  const pick = (look: Look): void => {
    if (look === "light") {
      choose("light");
      return;
    }
    if (look !== darkTheme) chooseDark(look);
    choose("dark");
  };

  return (
    <>
      <div className="theme-cards" role="group" aria-label="Theme">
        {CARDS.map(({ look, name, note }) => {
          const isLight = look === "light";
          const on = matching
            ? isLight || look === darkTheme
            : isLight
              ? pref === "light"
              : pref === "dark" && look === darkTheme;
          const tag = matching && on ? (isLight ? "By day" : "At night") : null;
          return (
            <button
              key={look}
              type="button"
              className={cn("theme-card", on && "on")}
              data-look={look}
              aria-pressed={on}
              onClick={() => pick(look)}
            >
              <ThemePicture look={look} />
              <span className="theme-name">
                <b>{name}</b>
                {on ? <Check aria-hidden /> : null}
                <small>{tag ?? (note === "" ? " " : note)}</small>
              </span>
            </button>
          );
        })}
      </div>
      <SettingRow
        title="Match the system"
        description="Light by day, your Dark theme at night."
        control={
          <RowSwitch
            label="Match the system"
            on={matching}
            // Off keeps the look the system shows now.
            onToggle={() => choose(matching ? (osDark() ? "dark" : "light") : "system")}
          />
        }
      />
      <SettingRow
        title={SETTINGS_SECTIONS.darkTheme}
        description="The look MaxPrice wears whenever it is dark."
        control={
          <Seg label="Dark theme" options={DARK_THEMES} value={darkTheme} onChange={chooseDark} />
        }
      />
    </>
  );
}

// A small picture of a look: its page, a Container on it with a line of text
// and four bars. Drawn in that look's own colours whatever the current Theme
// (`globals.css` § Settings › Appearance), so it is decoration only.
function ThemePicture({ look }: { look: Look }): React.ReactElement {
  return (
    <span className={cn("theme-pv", look)} aria-hidden>
      <span className="theme-pv-panel">
        <i className="theme-pv-text" />
        <span className="theme-pv-bars">
          <i />
          <i />
          <i />
          <i />
        </span>
      </span>
    </span>
  );
}
