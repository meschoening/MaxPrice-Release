// The page's frame (ADR-0170 §1, §2), rendered to static HTML (ADR-0131 §9):
// the app's top bar, holding the identity, the five sections and Releases;
// an index of the current section's pages beside the page; and the page, its
// title and lead on the page and each `## ` section in its own Container.
// Below 920px the bar's links give way to a Menu holding the whole tree, and
// the index becomes a strip of the section's pages under the bar. Every
// control is a link or a <details>, so no navigation needs JavaScript; the
// one control that does, the Theme's, ships hidden until its script shows it
// (ADR-0174 §1, §2).
import { Fragment, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Icon } from "./icons";
import { hrefBetween, SECTIONS, type Page, type Section } from "./pages";

/** A `## ` heading the page keeps, for its section links. */
export type Heading = { id: string; text: string };

export type PageView = {
  page: Page;
  /** Every page, in manifest order. */
  pages: readonly Page[];
  version: string;
  /** The page's HTML up to its lead paragraph: the title, and the lead. */
  intro: string;
  /**
   * The rest of the page's HTML, one entry per Container: whatever stands
   * between the lead and the first `## ` heading, if anything, then each
   * `## ` section from its heading on.
   */
  sections: readonly string[];
  headings: readonly Heading[];
};

/** A page with this many `## ` headings or more lists them as section links. */
const SECTION_LINKS_MIN = 3;

const RELEASES_URL = "https://github.com/meschoening/MaxPrice-Release/releases";

/** The <body>'s content for one page. */
export function renderChrome(view: PageView): string {
  return renderToStaticMarkup(<Frame {...view} />);
}

function Frame({ page, pages, version, intro, sections, headings }: PageView) {
  const home = pages[0]!;
  const isLanding = page.section === null;
  const linked = !isLanding && headings.length >= SECTION_LINKS_MIN;
  return (
    <>
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header className="top-bar panel">
        <Identity href={hrefBetween(page, home)} />
        <nav className="bar-sections" aria-label="Sections">
          {presentSections(pages).map((section) => (
            <a
              key={section}
              className={page.section === section ? "active" : undefined}
              href={hrefBetween(page, firstOf(pages, section))}
            >
              {section}
            </a>
          ))}
        </nav>
        <a className="bar-releases external" href={RELEASES_URL}>
          Releases
          <Icon name="external" />
        </a>
        <ThemeControl />
        <details className="guide-menu">
          <summary className="chip">Menu</summary>
          <nav className="menu-leaf panel" aria-label="Guide">
            <NavTree page={page} pages={pages} />
          </nav>
        </details>
      </header>
      <div className={isLanding ? "frame landing" : "frame"}>
        {page.section !== null && (
          <SectionIndex
            page={page}
            pages={pages}
            section={page.section}
            headings={linked ? headings : []}
          />
        )}
        <main id="content" className="page">
          <article className="prose">
            <div className="page-head">
              {page.section !== null && <p className="kicker eyebrow">{page.section}</p>}
              <Html html={intro} />
              {linked && <SectionLinks headings={headings} />}
            </div>
            {sections.map((html, at) => (
              <section
                key={at}
                className={isLanding ? "section" : "section panel"}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            ))}
          </article>
          <Pager page={page} pages={pages} />
        </main>
      </div>
      <footer className="site-foot">
        <span>User guide for MaxPrice {version}</span>
        <a className="external" href={RELEASES_URL}>
          Releases
          <Icon name="external" />
        </a>
      </footer>
    </>
  );
}

function Identity({ href }: { href: string }) {
  return (
    <a className="identity" href={href}>
      <span className="logo dollar" aria-hidden="true" />
      <span className="wordmark">MaxPrice</span>
      <span className="badge">User guide</span>
    </a>
  );
}

// The Theme preference the apps keep: Match the system, Light or Dark, whose
// dark is Black on the guide (ADR-0174 §1). theme-toggle.js marks the stored
// one, wires the buttons and shows the control; without it the control stays
// hidden and the guide follows the browser.
const THEME_PREFS = [
  { pref: "system", label: "Match the system", icon: "system" },
  { pref: "light", label: "Light", icon: "light" },
  { pref: "dark", label: "Dark", icon: "dark" },
] as const;

function ThemeControl() {
  return (
    <div className="seg theme-seg" role="group" aria-label="Theme" hidden>
      {THEME_PREFS.map(({ pref, label, icon }) => (
        <button
          key={pref}
          type="button"
          data-theme-pref={pref}
          aria-pressed="false"
          aria-label={label}
          title={label}
        >
          <Icon name={icon} />
        </button>
      ))}
    </div>
  );
}

/** The sections that hold pages, in SECTIONS' order. */
function presentSections(pages: readonly Page[]): Section[] {
  return SECTIONS.filter((section) => pages.some((p) => p.section === section));
}

function firstOf(pages: readonly Page[], section: Section): Page {
  return pages.find((p) => p.section === section)!;
}

// The current section's pages beside the page, the current one in the
// selected fill with the page's own section links under it (ADR-0170 §1).
// Below 920px it is a strip of the pages under the bar, and the section links
// show under the lead instead.
function SectionIndex({
  page,
  pages,
  section,
  headings,
}: {
  page: Page;
  pages: readonly Page[];
  section: Section;
  headings: readonly Heading[];
}) {
  return (
    <nav className="section-index" aria-label={section}>
      <p className="section-index-title">{section}</p>
      {pages
        .filter((p) => p.section === section)
        .map((p) => (
          <Fragment key={p.out}>
            <NavLink from={page} to={p} />
            {p === page && headings.length > 0 && (
              <ul className="index-headings">
                {headings.map((h) => (
                  <li key={h.id}>
                    <a href={`#${h.id}`}>{h.text}</a>
                  </li>
                ))}
              </ul>
            )}
          </Fragment>
        ))}
    </nav>
  );
}

// The Menu's tree: Home, then one open group per section, in SECTIONS' order;
// the current page wears the selected fill.
function NavTree({ page, pages }: { page: Page; pages: readonly Page[] }) {
  const home = pages[0]!;
  return (
    <>
      <NavLink from={page} to={home} className="nav-home" />
      {presentSections(pages).map((section) => (
        <details
          key={section}
          className={page.section === section ? "nav-group current" : "nav-group"}
          open
        >
          <summary>
            <Icon name="chevron" />
            <span>{section}</span>
          </summary>
          <ul>
            {pages
              .filter((p) => p.section === section)
              .map((p) => (
                <li key={p.out}>
                  <NavLink from={page} to={p} />
                </li>
              ))}
          </ul>
        </details>
      ))}
    </>
  );
}

function NavLink({ from, to, className }: { from: Page; to: Page; className?: string }) {
  const current = from === to;
  const classes = [className, current ? "active" : undefined].filter(Boolean).join(" ");
  return (
    <a
      className={classes === "" ? undefined : classes}
      href={hrefBetween(from, to)}
      aria-current={current ? "page" : undefined}
    >
      {to.label}
    </a>
  );
}

// The page's section links as a box under the lead, shown below 920px, where
// the index is a strip with no room for them.
function SectionLinks({ headings }: { headings: readonly Heading[] }) {
  return (
    <nav className="section-links" aria-label="On this page">
      <p className="eyebrow">On this page</p>
      <ul>
        {headings.map((h) => (
          <li key={h.id}>
            <a href={`#${h.id}`}>{h.text}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// The previous and next pages in manifest order.
function Pager({ page, pages }: { page: Page; pages: readonly Page[] }) {
  const at = pages.indexOf(page);
  const card = (to: Page | undefined, rel: "prev" | "next") =>
    to !== undefined && (
      <a className={rel} href={hrefBetween(page, to)} rel={rel}>
        <span className="eyebrow">
          {rel === "prev" ? "Previous" : "Next"}
          {to.section === null ? "" : ` · ${to.section}`}
        </span>
        <span className="pager-label">{to.label}</span>
      </a>
    );
  return (
    <nav className="pager" aria-label="Previous and next">
      {card(pages[at - 1], "prev")}
      {card(pages[at + 1], "next")}
    </nav>
  );
}

// A page's rendered Markdown, which the renderer has already escaped.
function Html({ html }: { html: string }): ReactNode {
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />;
}
