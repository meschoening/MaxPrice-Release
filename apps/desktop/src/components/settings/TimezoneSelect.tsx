import { useMemo, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { OptTick } from "@/components/ui/menu-marks";
import { nextOptionIndex } from "@/lib/option-keys";
import { matchZones, utcOffsetLabel, zoneOptions } from "@/lib/timezone-menu";

// TimezoneSelect — Settings › Timezone, writing `settings.timezone`
// (ADR-0015). The engine buckets local-calendar-day reports in this zone; it
// travels to every `/api/*` endpoint as the `tz` query param. The ~420 zones
// are a searched list (ADR-0166 §4): a field above one choice, the chosen
// zone the selected fill with a tick after it, each zone with its UTC offset.

function supportedTimeZones(): string[] {
  return Intl.supportedValuesOf("timeZone");
}

export function TimezoneSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const menuRef = useRef<HTMLDivElement>(null);
  const zones = useMemo(() => zoneOptions(value, supportedTimeZones), [value]);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger
        className="input tz-trigger"
        aria-haspopup="listbox"
        aria-label={`Timezone: ${value}`}
      >
        <span className="truncate">{value}</span>
        <ChevronDown className="caret" aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        ref={menuRef}
        align="end"
        sideOffset={6}
        className="menu tz-menu gap-0 p-[5px] ring-0"
        onOpenAutoFocus={(event) => {
          // Focus the search, with the chosen zone scrolled into view.
          event.preventDefault();
          const menu = menuRef.current;
          menu?.querySelector<HTMLInputElement>("input")?.focus();
          menu
            ?.querySelector<HTMLElement>('[aria-selected="true"]')
            ?.scrollIntoView({ block: "center" });
        }}
      >
        {open ? (
          <TimezoneMenuContent
            zones={zones}
            value={value}
            query={query}
            onQuery={setQuery}
            onPick={(zone) => {
              setOpen(false);
              setQuery("");
              if (zone !== value) onChange(zone);
            }}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

// The menu itself, pure: the search field, then the zones it finds, or the
// line saying it found none. ArrowDown from the field reaches the first zone;
// arrows move between zones, wrapping (`nextOptionIndex`).
export function TimezoneMenuContent({
  zones,
  value,
  query,
  onQuery,
  onPick,
  at = new Date(),
}: {
  zones: readonly string[];
  value: string;
  query: string;
  onQuery: (q: string) => void;
  onPick: (zone: string) => void;
  // When each offset is read: now, unless a test pins it.
  at?: Date;
}): React.ReactElement {
  const listRef = useRef<HTMLUListElement>(null);
  const shown = useMemo(() => matchZones(zones, query), [zones, query]);
  // ~420 formatters are dear on every keystroke: each zone's offset is read
  // once per opening.
  const offsets = useMemo(() => new Map<string, string | null>(), []);
  const offsetOf = (zone: string): string | null => {
    if (!offsets.has(zone)) offsets.set(zone, utcOffsetLabel(zone, at));
    return offsets.get(zone) ?? null;
  };
  const options = (): HTMLElement[] => [
    ...(listRef.current?.querySelectorAll<HTMLElement>("[data-zone-option]") ?? []),
  ];
  return (
    <>
      <label className="search-field">
        <Search aria-hidden />
        <input
          className="input"
          type="search"
          value={query}
          placeholder="Search timezones"
          aria-label="Search timezones"
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown") return;
            event.preventDefault();
            options()[0]?.focus();
          }}
        />
      </label>
      {shown.length === 0 ? (
        <p className="menu-none">{`No timezone matches “${query.trim()}”`}</p>
      ) : (
        <ul
          ref={listRef}
          role="listbox"
          aria-label="Timezone"
          className="tz-list thin-scroll"
          onKeyDown={(event) => {
            const rows = options();
            const next = nextOptionIndex(
              event.key,
              rows.indexOf(document.activeElement as HTMLElement),
              rows.length,
            );
            if (next === null) return;
            event.preventDefault();
            rows[next]?.focus();
          }}
        >
          {shown.map((zone) => {
            const offset = offsetOf(zone);
            return (
              <li key={zone} role="option" aria-selected={zone === value}>
                <button type="button" className="opt" data-zone-option onClick={() => onPick(zone)}>
                  <span className="grow truncate">{zone}</span>
                  {offset !== null ? <em className="num">{offset}</em> : null}
                  <OptTick on={zone === value} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
