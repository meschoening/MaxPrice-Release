import { ExternalLink } from "lucide-react";
import { USER_GUIDE_ADDRESS } from "@maxprice/shared";
import {
  engineCell,
  sidecarCell,
  versionCell,
  type AppInfoCell,
  type NotePart,
} from "@/lib/app-info";
import { openUserGuide, USER_GUIDE_HREF } from "@/lib/user-guide";
import { SETTINGS_SECTIONS } from "@/lib/settings-sections";
import { useLiveStatus, type LiveStatusState } from "@/state/use-live-status";
import { cn } from "@/lib/utils";
import { SettingRow } from "./settings-rows";

// Settings › App info — three read-only rows (Version / Engine / Sidecar) and
// a User guide link in the `pairs` grammar resolved by T3 (map #100): a label
// column and a value column, one row whose pairs sit under its text
// (ADR-0164 §2), so read-once facts don't take on the heading weight of the
// actions above them. The shipped row is its own visual contract
// (ADR-0088); every value comes from `lib/app-info`, except the User guide
// pair's, the shared user-guide constants.
//
// The first three facts used to live in the chrome — the sidebar identity row's
// version chip and two lines in the sidebar foot — which this row replaced.
// The Sidecar pair joined them on 2026-08-01 and is the row's one LIVE pair,
// so it is also the one row that carries a dot: the foot's charter was state
// you glance at and act on, and the SSE connection is already on every page in
// the top bar's status. The three static rows keep `dot: null` and render
// exactly as before.
//
// The Pricing data row lived here from 2026-07-29 until ADR-0085 (2026-09-05)
// moved it to its own Settings › Pricing row beside the manual refresh
// chip; `pricingCell` still derives its strings there.
//
// The User guide pair (#564) closes the row: the guide's address as a
// link, which opens the Desktop client's Overview in the default browser.

function Note({ parts, tone }: { parts: NotePart[]; tone: "" | "warn" }): React.ReactElement {
  return (
    <p className={cn("ai-note", tone)}>
      {parts.map((part, i) =>
        "code" in part ? <code key={i}>{part.code}</code> : <span key={i}>{part.text}</span>,
      )}
    </p>
  );
}

// dt + dd as a fragment, so both stay direct children of the `.ai-pairs` grid.
function Row({ label, cell }: { label: string; cell: AppInfoCell }): React.ReactElement {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        <div className={cn("ai-val", cell.tone)} title={cell.title ?? undefined}>
          {cell.dot === null ? null : (
            <span
              aria-hidden
              className={cn("dot", cell.dot.variant, cell.dot.pulse && "pulse-anim")}
            />
          )}
          {cell.value}
        </div>
        {cell.meta === null ? null : <div className="ai-meta">{cell.meta}</div>}
        {cell.note === null ? null : <Note parts={cell.note} tone={cell.noteTone} />}
      </dd>
    </>
  );
}

export function AppInfoRow(): React.ReactElement {
  const engineVersion = useLiveStatus((s) => s.engineVersion);
  const pricing = useLiveStatus((s) => s.pricing);
  const connectionState = useLiveStatus((s) => s.connectionState);

  return (
    <SettingRow
      title={SETTINGS_SECTIONS.appInfo}
      description="Versions, whether the sidecar is running, and the User guide."
      below={
        <AppInfoPairs
          engineVersion={engineVersion}
          pricing={pricing !== null}
          connectionState={connectionState}
        />
      }
    />
  );
}

function AppInfoPairs({
  engineVersion,
  pricing,
  connectionState,
}: {
  engineVersion: LiveStatusState["engineVersion"];
  pricing: boolean;
  connectionState: LiveStatusState["connectionState"];
}): React.ReactElement {
  return (
    <dl className="ai-pairs">
      <Row label="Version" cell={versionCell(__APP_VERSION__)} />
      {/* `pricing !== null` is the drift evidence that actually fires: a frame
          carrying no `pricing` proves a pre-ADR-0053 binary whatever the two
          version numbers say. Both fields land in one store `set()`. */}
      <Row label="Engine" cell={engineCell(engineVersion, __APP_VERSION__, pricing)} />
      {/* After the static facts: the row's only live pair, and the only
          one whose value can change while you are looking at it. */}
      <Row label="Sidecar" cell={sidecarCell(connectionState)} />
      <dt>User guide</dt>
      <dd>
        <div className="ai-val">
          <a
            className="ai-link"
            href={USER_GUIDE_HREF}
            target="_blank"
            rel="noreferrer"
            onClick={openUserGuide}
          >
            {USER_GUIDE_ADDRESS}
            <ExternalLink aria-hidden />
          </a>
        </div>
      </dd>
    </dl>
  );
}
