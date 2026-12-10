import { Link } from "react-router-dom";
import { SETTINGS_SECTIONS, settingsSectionId } from "@/lib/settings-sections";

// The line over a session whose every Request reads $0.00: it has no stored
// cost, and the cost mode, which only Settings › Cost mode sets, prices its
// tokens. A note read in passing, so plain soft text: nothing on a page is
// boxed (ADR-0166 §10).
export function ZeroCostNote(): React.ReactElement {
  return (
    <p className="zero-cost-note">
      Every request reads <b>$0.00</b>: this session has no stored cost. Set{" "}
      <Link to={`/settings#${settingsSectionId(SETTINGS_SECTIONS.costMode)}`}>
        Settings › {SETTINGS_SECTIONS.costMode}
      </Link>{" "}
      to <b>calculate</b> to price its tokens.
    </p>
  );
}
