import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import {
  SETTINGS_PAGE_SECTIONS,
  settingsSectionId,
  type SettingsPageSection,
} from "@/lib/settings-sections";
import { PROGRAMMATIC_SCROLL_MS, sectionInView, type PageGeometry } from "@/lib/settings-index";
import { cn } from "@/lib/utils";

// Settings' index (ADR-0164 §1): under the page's title, the six sections in
// order, the one in view marked, each jumping to its section when chosen. It
// stands beside the page's column, the two centred as one group at every
// width; below about 900px of window it is a strip of the six names above the
// page (`globals.css` § Settings). Either way it stays in view while the page
// scrolls.
//
// A link into the page (`/settings#settings-…`: the bar's Appearance button, a
// Find result, Live's Reconnect) scrolls its anchor into view, and the index
// follows a jump as it follows a scroll: it marks the section holding what is
// in view.

// The section an element sits in.
function sectionOf(el: Element): SettingsPageSection | undefined {
  return el.closest<HTMLElement>("[data-settings-section]")?.dataset.settingsSection as
    | SettingsPageSection
    | undefined;
}

function measure(page: HTMLElement, scroller: HTMLElement): PageGeometry {
  return {
    scrollerTop: scroller.getBoundingClientRect().top,
    scrollTop: scroller.scrollTop,
    clientHeight: scroller.clientHeight,
    scrollHeight: scroller.scrollHeight,
    sections: [...page.querySelectorAll<HTMLElement>("[data-settings-section]")].map((el) => ({
      name: el.dataset.settingsSection as SettingsPageSection,
      top: el.getBoundingClientRect().top,
    })),
  };
}

export function SettingsIndex({
  attention,
  children,
}: {
  // The sections whose entry carries a dot: something there needs the user.
  attention: Partial<Record<SettingsPageSection, boolean>>;
  children: (name: SettingsPageSection) => React.ReactNode;
}): React.ReactElement {
  const root = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<SettingsPageSection>(SETTINGS_PAGE_SECTIONS[0]);
  const location = useLocation();
  // After a jump the index keeps the jumped-to section until the reader
  // scrolls: a section near the page's end cannot reach the top, and the
  // geometry alone would mark the last section instead.
  const pinned = useRef(false);
  // When the page last scrolled itself, so a later scroll is the reader's.
  const scrolledAt = useRef(0);
  // A link's anchor, held while the jump is pinned: content above it that
  // loads after the jump (Accounts, from the sidecar's answers) would push it
  // down, so the page scrolls it back. `found` once it has been scrolled to.
  const anchor = useRef<{ id: string; found: boolean } | null>(null);

  const scrollToAnchor = (el: HTMLElement, smooth: boolean): void => {
    scrolledAt.current = Date.now();
    el.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
  };

  // <main> is the app's one scroll container (Layout.tsx).
  useLayoutEffect(() => {
    const page = root.current;
    const scroller = page?.closest("main");
    if (!page || !scroller) return;
    const unpin = (): void => {
      pinned.current = false;
      anchor.current = null;
    };
    const onScroll = (): void => {
      if (pinned.current && Date.now() - scrolledAt.current > PROGRAMMATIC_SCROLL_MS) unpin();
      if (pinned.current) return;
      const current = sectionInView(measure(page, scroller));
      if (current !== undefined) setAt(current);
    };
    // Re-anchor as the page grows. An anchor in Accounts is scrolled to once,
    // when it first renders (Gateways waits on the sidecar): from then on
    // Accounts' own content owns its scrolling, as the Connect deep link
    // scrolls its Account into view.
    const onResize = (): void => {
      const held = anchor.current;
      if (!pinned.current || held === null) return;
      const el = document.getElementById(held.id);
      if (el === null) return;
      const section = sectionOf(el);
      if (held.found && section === "Accounts") return;
      held.found = true;
      scrollToAnchor(el, false);
      if (section !== undefined) setAt(section);
    };
    const unpinOn = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
    scroller.addEventListener("scroll", onScroll, { passive: true });
    for (const type of unpinOn) scroller.addEventListener(type, unpin, { passive: true });
    const resizes = new ResizeObserver(onResize);
    resizes.observe(page);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      for (const type of unpinOn) scroller.removeEventListener(type, unpin);
      resizes.disconnect();
    };
  }, []);

  // A link to an anchor on the page. Keyed on the location, so choosing the
  // same anchor again scrolls again. The index marks the anchor's section at
  // once, rather than waiting for the scroll to settle on it; an anchor not
  // rendered yet is scrolled to when it appears.
  useEffect(() => {
    if (location.hash === "") return;
    const id = location.hash.slice(1);
    pinned.current = true;
    anchor.current = { id, found: false };
    const target = document.getElementById(id);
    if (target === null) return;
    anchor.current.found = true;
    scrollToAnchor(target, false);
    const section = sectionOf(target);
    if (section !== undefined) setAt(section);
  }, [location.key, location.hash]);

  const jump = (name: SettingsPageSection): void => {
    const el = document.getElementById(settingsSectionId(name));
    if (el === null) return;
    pinned.current = true;
    anchor.current = null;
    scrollToAnchor(el, true);
    setAt(name);
  };

  return (
    <div className="settings" ref={root}>
      <div className="settings-side">
        <h1>Settings</h1>
        <nav className="settings-index" aria-label="Settings sections">
          {SETTINGS_PAGE_SECTIONS.map((name) => (
            <button
              key={name}
              type="button"
              aria-current={name === at ? "true" : undefined}
              className={cn(name === at && "active")}
              onClick={() => jump(name)}
            >
              {name}
              {attention[name] === true ? (
                <span className="dot warn" role="img" aria-label="Needs you" />
              ) : null}
            </button>
          ))}
        </nav>
      </div>
      <div className="settings-page">{SETTINGS_PAGE_SECTIONS.map((name) => children(name))}</div>
    </div>
  );
}

// One section of the page: its name as its heading, then its Containers.
export function SettingsPageSectionView({
  name,
  children,
}: {
  name: SettingsPageSection;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <section
      className="settings-section"
      id={settingsSectionId(name)}
      data-settings-section={name}
      aria-labelledby={`${settingsSectionId(name)}-head`}
    >
      <h2 id={`${settingsSectionId(name)}-head`}>{name}</h2>
      {children}
    </section>
  );
}
