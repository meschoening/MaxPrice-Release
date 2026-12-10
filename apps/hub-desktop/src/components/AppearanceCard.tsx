import type { DarkTheme, ThemePref } from "@maxprice/shared";
import { useTheme } from "@/lib/theme";

// Appearance (ADR-0160 §9, ADR-0163 §3): the hub tray app's two theme
// choices, the Theme preference and the Dark theme, in place of the header's
// cycling chip. Each app keeps its own, on that machine (ADR-0160 §5); the
// hub Popout shows the result the next time it opens (§6).
const THEME_OPTIONS: readonly { value: ThemePref; label: string }[] = [
  { value: "system", label: "Match the system" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];
const DARK_OPTIONS: readonly { value: DarkTheme; label: string }[] = [
  { value: "black", label: "Black" },
  { value: "classic", label: "Classic" },
];

export function AppearanceCard(): React.ReactElement {
  const { pref, darkTheme, choosePref, chooseDarkTheme } = useTheme();
  return (
    <section className="panel card" aria-label="Appearance">
      <div className="card-head">
        <h2 className="ctitle">Appearance</h2>
      </div>
      <div className="krows">
        <div className="krow control">
          <span>Theme</span>
          <span className="val">
            <Segments label="Theme" options={THEME_OPTIONS} value={pref} choose={choosePref} />
          </span>
        </div>
        <div className="krow control">
          <span>Dark theme</span>
          <span className="val">
            <Segments
              label="Dark theme"
              options={DARK_OPTIONS}
              value={darkTheme}
              choose={chooseDarkTheme}
            />
          </span>
        </div>
      </div>
    </section>
  );
}

function Segments<T extends string>({
  label,
  options,
  value,
  choose,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  choose: (next: T) => void;
}): React.ReactElement {
  return (
    <span className="seg" role="group" aria-label={label}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          aria-pressed={opt.value === value}
          className={opt.value === value ? "active" : undefined}
          onClick={() => opt.value !== value && choose(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </span>
  );
}
