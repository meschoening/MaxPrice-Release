// The blocks a page's Markdown writes, and the HTML each becomes (ADR-0135
// §3). Every block is written in syntax GitHub renders too, so a page's source
// reads correctly there (ADR-0131 §10):
//
//   - a GitHub alert (`> [!NOTE]` …) is a callout in its Glass token;
//   - a `sh` fence is a Terminal block, any other fence a code block labelled
//     with its language;
//   - `### ` sections between `<!-- platforms -->` and `<!-- /platforms -->`
//     render stacked, after a row of jump links;
//   - `### ` sections between `<!-- cards -->` and `<!-- /cards -->` render
//     side by side, each in its own Container; a card whose heading is a link
//     is that link as a whole (the Landing page's products, ADR-0170 §4);
//   - `## ` sections between `<!-- providers -->` and `<!-- /providers -->`
//     are cards too, each headed by a Provider's name and wearing its
//     Provider mark (ADR-0162 §3, ADR-0170 §4): `## `, since they stand straight
//     under the page's title;
//   - an image alone in its paragraph that names a screenshot's light frame is
//     a <figure> holding both frames, named light and dark, which the page's
//     Theme shows one of; on the Landing page it is the hero, with the
//     other theme's frame standing behind it (ADR-0170 §3, §4, ADR-0174 §3);
//
// and, from the prose layer (§2), an external link carries an arrow.
//
// `shapeBlocks` turns a page's tokens into the guide's own block tokens before
// anything walks them, so a link inside a callout or a platform section is
// rewritten and checked like any other. `blocks` renders them.
import { Renderer, type MarkedExtension, type Token, type Tokens } from "marked";
import { escapeHtml } from "./html";
import { iconHtml } from "./icons";
import type { Screenshot } from "./screenshots";

/** What shaping needs from the page it shapes. */
export type ShapeContext = {
  /** The screenshot an href names, repo-relative; null for any other href. */
  screenshotAt: (href: string) => string | null;
  /** The pair for a screenshot's light frame, or the problem with it. */
  pair: (target: string) => Screenshot | string;
  /** Reports a problem with the page; the build then fails. */
  problem: (text: string) => void;
  /** Whether the page is the Landing page, whose screenshot is its hero. */
  landing: boolean;
};

const ALERTS = {
  NOTE: "Note",
  TIP: "Tip",
  IMPORTANT: "Important",
  WARNING: "Warning",
  CAUTION: "Caution",
} as const;

type AlertKind = keyof typeof ALERTS;

type AlertToken = { type: "alert"; raw: string; kind: AlertKind; tokens: Token[] };
/** The blocks written as sections between a pair of markers. */
const GROUPS = ["platforms", "cards", "providers"] as const;
type GroupKind = (typeof GROUPS)[number];
/** The heading level each block's sections open with. */
const GROUP_DEPTH: Record<GroupKind, number> = { platforms: 3, cards: 3, providers: 2 };
const quotedHeadingMarker = (kind: GroupKind) => `"${"#".repeat(GROUP_DEPTH[kind])} "`;
type GroupToken = { type: "group"; kind: GroupKind; raw: string; tokens: Token[] };
type FigureToken = Screenshot & {
  type: "figure";
  raw: string;
  /** The image's alt, still as inline tokens. */
  alt: Token[];
  caption: string | null;
  /** The Landing page's hero, which loads both frames (ADR-0170 §4). */
  hero: boolean;
};
type LeadToken = { type: "lead"; raw: string; tokens: Token[] };

// GitHub's alert syntax: the marker alone on the blockquote's first line.
const ALERT_MARKER = /^\[!([A-Z]+)\][ \t]*(?:\n|$)/;
const open = (kind: GroupKind) => `<!-- ${kind} -->`;
const close = (kind: GroupKind) => `<!-- /${kind} -->`;
// Any spelling of a marker, so one GitHub would show differently fails.
const GROUP_ANY = new RegExp(`<!--\\s*\\/?\\s*(${GROUPS.join("|")})\\s*-->`);

/** Each Provider a `providers` block may name, by its heading, and its mark. */
const PROVIDER_MARKS: Record<string, { mark: string; letter: string }> = {
  Claude: { mark: "claude", letter: "C" },
  ChatGPT: { mark: "chatgpt", letter: "G" },
};

/**
 * The page's top-level tokens with the guide's blocks in place. `lead` is the
 * paragraph to render as the lead, if the page has one.
 */
export function shapeBlocks(
  tokens: readonly Token[],
  context: ShapeContext,
  lead: Token | undefined,
): Token[] {
  return groupBlocks(tokens, context).map((token) => shapeToken(token, context, lead));
}

function shapeToken(token: Token, context: ShapeContext, lead: Token | undefined): Token {
  if (token.type === "group") {
    const group = token as GroupToken;
    group.tokens = group.tokens.map((t) => shapeToken(t, context, undefined));
    return group;
  }
  if (token.type === "blockquote") return shapeAlert(token as Tokens.Blockquote, context);
  if (token.type === "paragraph") {
    const paragraph = token as Tokens.Paragraph;
    const figure = shapeFigure(paragraph, context);
    if (figure !== null) return figure;
    if (token === lead) {
      return { type: "lead", raw: paragraph.raw, tokens: paragraph.tokens } satisfies LeadToken;
    }
  }
  return token;
}

function shapeAlert(quote: Tokens.Blockquote, context: ShapeContext): Token {
  const inner = quote.tokens.map((t) => shapeToken(t, context, undefined));
  const first = inner[0];
  const marker = first?.type === "paragraph" ? first.text.match(ALERT_MARKER) : null;
  if (first === undefined || marker === null) return { ...quote, tokens: inner };
  // The marker opens the paragraph's first text token: strip it there, and
  // drop the paragraph when the marker was all it held.
  const paragraph = first as Tokens.Paragraph;
  const text = paragraph.tokens[0];
  if (text?.type !== "text" || !text.raw.startsWith(marker[0])) return { ...quote, tokens: inner };
  const kind = marker[1]!;
  if (!(kind in ALERTS)) {
    context.problem(
      `writes "[!${kind}]", which is no GitHub alert (${Object.keys(ALERTS).join(", ")})`,
    );
    return { ...quote, tokens: inner };
  }
  const rest = text.text.slice(marker[0].length);
  const body =
    rest === "" && paragraph.tokens.length === 1
      ? inner.slice(1)
      : [
          {
            ...paragraph,
            text: paragraph.text.slice(marker[0].length),
            tokens: [{ ...text, raw: rest, text: rest }, ...paragraph.tokens.slice(1)],
          },
          ...inner.slice(1),
        ];
  return { type: "alert", raw: quote.raw, kind: kind as AlertKind, tokens: body } as AlertToken;
}

// A paragraph that is one image naming a screenshot becomes a figure. Any other
// reference into the screenshots' directory is a problem the caller finds.
function shapeFigure(
  paragraph: Tokens.Paragraph,
  context: ShapeContext,
): FigureToken | Tokens.Space | null {
  const [image, ...others] = paragraph.tokens;
  if (image?.type !== "image" || others.length > 0) return null;
  const { href, title, tokens } = image as Tokens.Image;
  const target = context.screenshotAt(href);
  if (target === null) return null;
  const pair = context.pair(target);
  if (typeof pair === "string") {
    // The page will not be written; dropping the image reports it once.
    context.problem(pair);
    return { type: "space", raw: paragraph.raw };
  }
  return {
    type: "figure",
    raw: paragraph.raw,
    ...pair,
    alt: tokens,
    caption: title ?? null,
    hero: context.landing,
  };
}

// Folds each `<!-- kind -->` … `<!-- /kind -->` run into one token holding its
// sections, `### ` or, in a providers block, `## ` (GROUP_DEPTH).
function groupBlocks(tokens: readonly Token[], context: ShapeContext): Token[] {
  const out: Token[] = [];
  let group: GroupToken | null = null;
  for (const token of tokens) {
    const marker = token.type === "html" ? groupMarker(token as Tokens.HTML, context) : null;
    if (marker?.at === "open") {
      if (group !== null) {
        context.problem(`opens "${open(marker.kind)}" inside another; they do not nest`);
      }
      group = { type: "group", kind: marker.kind, raw: token.raw, tokens: [] };
      continue;
    }
    if (marker?.at === "close") {
      if (group?.kind !== marker.kind) {
        context.problem(`writes "${close(marker.kind)}" with no "${open(marker.kind)}" before it`);
        continue;
      }
      checkGroup(group, context);
      out.push(group);
      group = null;
      continue;
    }
    if (group === null) out.push(token);
    else {
      group.raw += token.raw;
      group.tokens.push(token);
    }
  }
  if (group !== null) {
    context.problem(`opens "${open(group.kind)}" and never closes it`);
    out.push(...group.tokens);
  }
  return out;
}

function groupMarker(
  token: Tokens.HTML,
  context: ShapeContext,
): { at: "open" | "close"; kind: GroupKind } | null {
  const text = token.text.trim();
  for (const kind of GROUPS) {
    if (text === open(kind)) return { at: "open", kind };
    if (text === close(kind)) return { at: "close", kind };
  }
  const kind = text.match(GROUP_ANY)?.[1] as GroupKind | undefined;
  if (kind !== undefined) {
    context.problem(
      `writes a ${kind} marker that is not "${open(kind)}" or "${close(kind)}" on a line of its own, with a blank line after it`,
    );
  }
  return null;
}

function checkGroup(group: GroupToken, context: ShapeContext): void {
  const depth = GROUP_DEPTH[group.kind];
  const inner = group.tokens.filter((t) => t.type !== "space");
  const first = inner[0];
  if (first?.type !== "heading" || (first as Tokens.Heading).depth !== depth) {
    context.problem(
      `a ${group.kind} block starts with a ${quotedHeadingMarker(group.kind)} heading`,
    );
  }
  for (const heading of inner.filter((t): t is Tokens.Heading => t.type === "heading")) {
    if (heading.depth < depth) {
      context.problem(
        `a ${group.kind} block holds only ${quotedHeadingMarker(group.kind)} sections; it holds "${heading.raw.trim()}"`,
      );
    } else if (
      group.kind === "providers" &&
      heading.depth === depth &&
      !Object.hasOwn(PROVIDER_MARKS, heading.text)
    ) {
      context.problem(
        `a providers block's "## " headings each name a Provider (${Object.keys(PROVIDER_MARKS).join(", ")}); it holds "${heading.raw.trim()}"`,
      );
    }
  }
}

/** A link that leaves the guide for the web. */
function isExternal(href: string): boolean {
  return /^(https?:)?\/\//i.test(href);
}

const defaultRenderer = new Renderer();

/** The alt text of the hero's frame in the other theme. */
const HERO_OTHER_ALT = "The same page in the other theme";

/** The marked extension that renders the guide's blocks. */
export const blocks: MarkedExtension = {
  renderer: {
    code({ text, lang }: Tokens.Code) {
      const language = (lang ?? "").match(/^\S*/)![0];
      const code = `<pre><code>${escapeHtml(text)}</code></pre>`;
      if (language === "sh") {
        // copy.js adds a Copy button to the head; without it, one click on the
        // code selects all of it (ADR-0135 §4).
        return `<div class="terminal"><div class="block-head">${iconHtml("terminal")}<span>Terminal</span></div>${code}</div>\n`;
      }
      const head = language === "" ? "" : `<div class="block-head">${escapeHtml(language)}</div>`;
      return `<div class="code">${head}${code}</div>\n`;
    },
    link(token: Tokens.Link) {
      const html = defaultRenderer.link.call(this, token);
      if (!isExternal(token.href)) return html;
      return html
        .replace(/^<a /, '<a class="external" ')
        .replace(/<\/a>$/, `${iconHtml("external")}</a>`);
    },
    table(token: Tokens.Table) {
      return `<div class="table-wrap">${defaultRenderer.table.call(this, token)}</div>\n`;
    },
  },
  extensions: [
    {
      name: "alert",
      renderer(token) {
        const { kind, tokens } = token as AlertToken;
        const name = kind.toLowerCase() as Lowercase<AlertKind>;
        return `<div class="alert alert-${name}" role="note"><p class="alert-title">${iconHtml(name)}${ALERTS[kind]}</p>${this.parser.parse(tokens)}</div>\n`;
      },
    },
    {
      name: "group",
      renderer(token) {
        const { kind, tokens } = token as GroupToken;
        const depth = GROUP_DEPTH[kind];
        const sections: Token[][] = [];
        for (const t of tokens) {
          if (t.type === "heading" && (t as Tokens.Heading).depth === depth) sections.push([t]);
          else sections.at(-1)?.push(t);
        }
        const opens = new RegExp(`^<h${depth} id="([^"]+)">([\\s\\S]*?)<\\/h${depth}>`);
        const rendered = sections.map((section) => {
          const html = this.parser.parse(section);
          // The heading's id and inline HTML, its tags dropped for the jump link.
          const [head, id, title] = html.match(opens)!;
          return { html, head: head!, id: id!, title: title!.replace(/<[^>]*>/g, "") };
        });
        if (kind === "platforms") {
          const jump = rendered.map((s) => `<a href="#${s.id}">${s.title}</a>`).join("");
          const body = rendered
            .map((s) => `<section class="platform">${s.html}</section>`)
            .join("");
          return `<div class="platforms"><nav class="platform-jump" aria-label="Platforms">${jump}</nav>${body}</div>\n`;
        }
        const cards = rendered.map(({ html, head, title }) => {
          const provider =
            kind === "providers" && Object.hasOwn(PROVIDER_MARKS, title)
              ? PROVIDER_MARKS[title]
              : undefined;
          const marked =
            provider === undefined
              ? html
              : html.replace(
                  head,
                  head.replace(
                    /^(<h\d [^>]*>)/,
                    `$1<i class="provider-mark ${provider.mark}" aria-hidden="true">${provider.letter}</i>`,
                  ),
                );
          return `<section class="card panel">${marked}</section>`;
        });
        return `<div class="${kind === "cards" ? "cards" : `cards ${kind}`}">${cards.join("")}</div>\n`;
      },
    },
    {
      name: "figure",
      renderer(token) {
        const { light, dark, width, height, alt: altTokens, caption, hero } = token as FigureToken;
        const alt = this.parser.parseInline(altTokens, this.parser.textRenderer);
        const figcaption =
          caption === null ? "" : `<figcaption>${escapeHtml(caption)}</figcaption>`;
        // One <img> per Theme; the CSS shows the one the page's data-theme
        // names, never the browser's setting, so a chosen Theme's frames
        // follow it. Lazy, so the hidden one is never fetched until a switch
        // shows it. The hero shows both, the page's Theme in front, and
        // loads both at once (ADR-0174 §3).
        const frame = (theme: "light" | "dark", src: string, altText: string, loading: string) =>
          `<img class="frame-${theme}" src="${escapeHtml(src)}" alt="${escapeHtml(altText)}" width="${width}" height="${height}"${loading} />`;
        if (hero) {
          return `<figure class="screenshot hero"><div class="hero-frames">${frame("light", light, alt, "")}${frame("dark", dark, HERO_OTHER_ALT, "")}</div>${figcaption}</figure>\n`;
        }
        const lazy = ' loading="lazy"';
        return `<figure class="screenshot">${frame("light", light, alt, lazy)}${frame("dark", dark, alt, lazy)}${figcaption}</figure>\n`;
      },
    },
    {
      name: "lead",
      renderer(token) {
        return `<p class="lead">${this.parser.parseInline((token as LeadToken).tokens)}</p>\n`;
      },
    },
  ],
};
