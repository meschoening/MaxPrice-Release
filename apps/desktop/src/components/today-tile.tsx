import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { abbreviate, type DailyRow } from "@maxprice/shared";
import { useBump } from "@/state/use-bump";
import type { TodayHalf } from "@/state/filters";
import { halfLabel, type SplitPart } from "@/lib/today-split";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { UnpricedChip } from "./unpriced-chip";
import { OptTick } from "./ui/menu-marks";

export type TodayTileProps = {
  row: DailyRow | null;
  // The halves the tile offers (`offeredHalves`) and the one it shows.
  offered: readonly TodayHalf[];
  half: TodayHalf;
  onHalf: (half: TodayHalf) => void;
  // The shown half's parts (`lib/today-split.ts`).
  parts: readonly SplitPart[];
};

// The Today tile (ADR-0165 §2): a fixed title over the day's cost as a display
// figure, the day's tokens beneath it, and a lower half the user chooses on
// the tile's key, a menu at its top right. The figure is the day row's exact
// total, whatever the key prints (ADR-0020). No change chip and no sentence.
export function TodayTile({ row, offered, half, onHalf, parts }: TodayTileProps) {
  const cost = row?.totalCost ?? 0;
  const valueText = `$${cost.toFixed(2)}`;
  const bumping = useBump(valueText);
  return (
    <section className="panel live-today" aria-label="Today">
      <div className="live-head">
        <h2>Today</h2>
        {/* Nothing to split until the day has usage. */}
        {(row?.totalTokens ?? 0) > 0 ? (
          <HalfMenu offered={offered} half={half} onHalf={onHalf} />
        ) : null}
      </div>
      <div className="live-lead">
        <span className={cn("live-fig num", bumping && "bump")}>
          {valueText}
          <UnpricedChip models={row?.modelsUsed ?? []} />
        </span>
        <span className="live-sub num">{abbreviate(row?.totalTokens ?? 0)} tokens</span>
      </div>
      <div className="live-lower">
        <SplitBar parts={parts} label={halfLabel(half)} half={half} />
      </div>
    </section>
  );
}

// The chooser: the tile's key names the current half and opens a menu of the
// halves offered, one choice (ADR-0166 §4: the selected fill and a tick).
function HalfMenu({
  offered,
  half,
  onHalf,
}: {
  offered: readonly TodayHalf[];
  half: TodayHalf;
  onHalf: (half: TodayHalf) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="live-keybtn" aria-haspopup="listbox">
        {halfLabel(half)}
        <ChevronDown className="caret" aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        className="menu w-auto min-w-[180px] gap-0 p-[5px] ring-0"
      >
        <div role="listbox" aria-label="Show today by" className="flex flex-col">
          {offered.map((h) => (
            <button
              key={h}
              type="button"
              role="option"
              aria-selected={h === half}
              className="opt w-full"
              onClick={() => {
                onHalf(h);
                setOpen(false);
              }}
            >
              {halfLabel(h)}
              <OptTick on={h === half} />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// A split: one thin stacked bar over its key. An empty day draws nothing, not
// even the bar's track: `$0.00` and `0 tokens` say it (#872).
export function SplitBar({
  parts,
  label,
  half,
}: {
  parts: readonly SplitPart[];
  label: string;
  half: TodayHalf;
}): React.ReactElement | null {
  if (parts.length === 0) return null;
  const sum = parts.reduce((s, p) => s + p.value, 0);
  return (
    <div
      className="live-split"
      data-half={half}
      role="group"
      aria-label={`Today by ${label.toLowerCase()}`}
    >
      <div className="live-splitbar" aria-hidden>
        {parts.map((p) => (
          <i
            key={p.key}
            data-kind={p.kind}
            style={{
              // Shares of the sum, scaled so the grow factors never sum under 1.
              flexGrow: sum > 0 ? (p.value / sum) * 1000 : 1,
              ...(p.color !== "" ? { background: p.color } : {}),
            }}
            title={p.title}
          />
        ))}
      </div>
      <ul className="live-keys">
        {parts.map((p) => (
          <li key={p.key} title={p.title ?? `${p.label}: ${p.text}`}>
            <i
              className="live-sq"
              data-kind={p.kind}
              style={p.color !== "" ? { background: p.color } : undefined}
              aria-hidden
            />
            <span>{p.label}</span>
            <b className="num">{p.text}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
