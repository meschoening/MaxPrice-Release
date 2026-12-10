// The Timezone menu's pure half (Settings › Timezone, TimezoneSelect.tsx): the
// zones offered, which of them a search finds, and the UTC offset each shows
// beside its name.

// The host's IANA zones, the current value always among them so it stays
// selectable when the runtime lacks it (an older engine, a hand-edited
// settings.json). `Intl.supportedValuesOf` throwing leaves the value alone.
export function zoneOptions(value: string, supported: () => string[]): string[] {
  let zones: string[];
  try {
    zones = supported();
  } catch {
    zones = [];
  }
  return zones.includes(value) ? zones : [value, ...zones];
}

// A zone's words: its path with the underscores read as spaces, so
// "new york" finds America/New_York.
function zoneWords(text: string): string {
  return text.toLowerCase().replaceAll("_", " ");
}

// The zones a search finds, in their own order: every zone whose name holds
// the text, case and underscores aside. A blank search finds every zone.
export function matchZones(zones: readonly string[], query: string): string[] {
  const q = zoneWords(query.trim());
  if (q === "") return [...zones];
  return zones.filter((zone) => zoneWords(zone).includes(q));
}

// The offset a zone keeps at `at`, as `UTC`, `UTC+1`, `UTC−6` or `UTC+5:30`
// (a true minus sign). Null where the runtime cannot name it.
export function utcOffsetLabel(zone: string, at: Date): string | null {
  let name: string | undefined;
  try {
    name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" })
      .formatToParts(at)
      .find((part) => part.type === "timeZoneName")?.value;
  } catch {
    return null;
  }
  if (name === undefined) return null;
  const m = /^GMT(?:([+-])(\d{1,2})(?::(\d{2}))?)?$/.exec(name);
  if (m === null) return null;
  // Runtimes name UTC itself `GMT` or `GMT+0`.
  if (m[1] === undefined || (Number(m[2]) === 0 && m[3] === undefined)) return "UTC";
  const sign = m[1] === "-" ? "−" : "+";
  return `UTC${sign}${Number(m[2])}${m[3] !== undefined ? `:${m[3]}` : ""}`;
}
