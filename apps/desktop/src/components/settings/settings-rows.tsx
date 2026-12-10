import { settingsSectionId } from "@/lib/settings-sections";
import { cn } from "@/lib/utils";

// Settings' two building blocks (ADR-0164 §2): a setting is one row, and a
// section's rows share one Container.

// One setting: its name over one line about it on the left, its control on
// the right. A control too wide for the right side (a path list, the disk
// bar, the Hub's fields) goes in `below`, under the text at the row's full
// width. Where the Container is narrow the control drops under its text
// (`globals.css` § Settings). Its id, from its title, is the anchor the
// finder opens (#640); `id` overrides it where two rows share a title.
export function SettingRow({
  title,
  description,
  control,
  below,
  id,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  control?: React.ReactNode;
  below?: React.ReactNode;
  id?: string | null;
  className?: string;
}): React.ReactElement {
  return (
    <div
      className={cn("s-row", className)}
      id={id === null ? undefined : (id ?? settingsSectionId(title))}
      role="group"
      aria-label={title}
    >
      <div className="s-row-text">
        <h3>{title}</h3>
        {description === undefined || description === null ? null : (
          <div className="s-row-desc">{description}</div>
        )}
      </div>
      {control === undefined || control === null ? null : (
        <div className="s-row-ctl">{control}</div>
      )}
      {below === undefined || below === null || below === false ? null : (
        <div className="s-row-below">{below}</div>
      )}
    </div>
  );
}

// A Container of rows. A titled one (a Provider, Gateways, Unattributed
// usage) heads itself with its title, the optional mark and badge after it,
// and its action at the far end, then its one line about it; its id, from its
// title, is its anchor. An untitled one is the only Container of its section,
// which the section's heading already names.
export function SettingsBox({
  title,
  mark,
  badge,
  action,
  description,
  className,
  children,
}: {
  title?: string;
  mark?: React.ReactNode;
  badge?: React.ReactNode;
  action?: React.ReactNode;
  description?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  if (title === undefined) return <div className={cn("panel s-box", className)}>{children}</div>;
  return (
    <section
      className={cn("panel s-box", className)}
      id={settingsSectionId(title)}
      aria-label={title}
    >
      <header className="s-box-head">
        {mark}
        <h3>{title}</h3>
        {badge}
        <span className="s-grow" />
        {action}
      </header>
      {description === undefined ? null : <p className="s-lede">{description}</p>}
      {children}
    </section>
  );
}

// A row's segmented choice: the Glass `.seg` of `aria-pressed` buttons, named
// by its row. Choosing the chosen option writes nothing.
export function Seg<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
}): React.ReactElement {
  return (
    <div role="group" aria-label={label} className="seg">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => opt.value !== value && onChange(opt.value)}
          aria-pressed={opt.value === value}
          className={cn(opt.value === value && "active")}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

// A row's switch: the Glass `.toggle` with no visible label, named by its row.
export function RowSwitch({
  label,
  on,
  disabled,
  onToggle,
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  onToggle: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className="toggle"
    >
      <span className="track" aria-hidden />
    </button>
  );
}
