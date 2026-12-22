// Turns a presentation's markdown into slides. Shared by the editor
// thumbnails, Present mode, the banner count and the PDF export.
//
//   markdown ─ splitSlides ─> chunks ─ buildSlides ─> { html, notes, layout }
//
// The document is the talk: top-level paragraphs are speaker notes, everything
// else goes on screen. Output is sanitized here, so consumers can inject it.

import { Marked, type Token, type Tokens } from "marked";
import DOMPurify from "isomorphic-dompurify";

export type Layout = "cover" | "image" | "gallery" | "split" | "default";
export type Theme = "light" | "dark";

export interface Slide {
  /** Sanitized `<div class="lp-slide …">`. */
  html: string;
  /** Sanitized speaker notes, "" if none. */
  notes: string;
  layout: Layout;
}

// Old reveal theme names that were dark keep looking dark.
const DARK_THEMES = new Set(["dark", "black", "night", "league", "moon", "dracula", "blood"]);
const NOTE_RE = /^\s*Note:\s*$/;
// Own instance: the host adds extensions to the global one, on the server only.
const marked = new Marked();
const COMMENT_ONLY_RE = /^\s*(<!--[\s\S]*?-->\s*)+$/;

// weasyprint may fetch nothing: no server files, no internal URLs (SSRF).
// Images reach it already inlined, see printDocument.
export const WEASYPRINT_ARGS = ["--allowed-protocols", "data"];

/** Turns an image `src` into a data: URI, or null to drop the image. */
export type ImageResolver = (src: string) => string | null;

// Authors write content, not styling: author CSS would restyle the whole editor
// and make the PDF server fetch URLs; `rel="attachment"` embeds files.
const SANITIZE = { FORBID_TAGS: ["style"], FORBID_ATTR: ["style", "rel"] };

// Frontmatter only counts if it opens with a `key:` line, so a deck that
// starts with a bare `---` keeps its first slide.
const FRONTMATTER_RE = /^---\r?\n(?=[\w-]+[ \t]*:)[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/;
const SEPARATOR_RE = /^-{3,}\s*$/;
const FENCE_RE = /^\s*(`{3,}|~{3,})(.*)$/;

/** Returns the open fence after reading `line`, e.g. "```", or "" if none. */
function nextFence(open: string, line: string): string {
  const match = line.match(FENCE_RE);
  if (!match) {
    return open;
  }

  const [, marker, rest] = match;
  if (!open) {
    return marker;
  }

  // Only the same character, at least as long and with no info string, closes.
  const closes = marker.startsWith(open) && !rest.trim();
  return closes ? "" : open;
}

/** One markdown chunk per slide; always at least one. */
export function splitSlides(markdown: string): string[] {
  const chunks: string[][] = [[]];
  let fence = "";

  for (const line of markdown.replace(FRONTMATTER_RE, "").split(/\r?\n/)) {
    fence = nextFence(fence, line);

    if (!fence && SEPARATOR_RE.test(line)) {
      chunks.push([]);
      continue;
    }

    chunks[chunks.length - 1].push(line);
  }

  const slides = chunks.map((lines) => lines.join("\n").trim());
  if (slides.length > 1 && !slides[0]) {
    slides.shift();
  }

  return slides;
}

export function themeFor(name: string | undefined): Theme {
  return DARK_THEMES.has((name ?? "").trim().toLowerCase()) ? "dark" : "light";
}

/** Splits a chunk at its `Note:` line, if it has one outside a code fence. */
function cutAtNote(chunk: string): [string, string] {
  const lines = chunk.split("\n");
  let fence = "";

  for (const [i, line] of lines.entries()) {
    fence = nextFence(fence, line);

    if (!fence && NOTE_RE.test(line)) {
      return [lines.slice(0, i).join("\n"), lines.slice(i + 1).join("\n")];
    }
  }

  return [chunk, ""];
}

/** How many images a paragraph holds, or 0 if it also holds text. */
function imageCount(token: Token): number {
  if (token.type !== "paragraph") {
    return 0;
  }

  let count = 0;
  for (const part of (token as Tokens.Paragraph).tokens) {
    if (part.type === "image") {
      count += 1;
      continue;
    }

    // A linked image, e.g. [![logo](a.png)](https://x.test)
    if (part.type === "link" && (part as Tokens.Link).tokens.every((t) => t.type === "image")) {
      count += 1;
      continue;
    }

    if (part.type !== "br" && part.raw.trim()) {
      return 0;
    }
  }

  return count;
}

/** Tokens that render nothing: blank lines, link definitions, comments. */
function isInvisible(token: Token): boolean {
  if (token.type === "space" || token.type === "def") {
    return true;
  }

  return token.type === "html" && COMMENT_ONLY_RE.test(token.raw);
}

function pickLayout(screen: Token[], images: number): Layout {
  if (screen.length === 0) {
    return "default";
  }

  if (screen.every((t) => t.type === "heading")) {
    return "cover";
  }

  if (screen.every((t) => imageCount(t) > 0)) {
    return images === 1 ? "image" : "gallery";
  }

  return images > 0 ? "split" : "default";
}

function toHTML(tokens: Token[]): string {
  return marked.parser(tokens);
}

function buildSlide(chunk: string, theme: Theme): Slide {
  const [body, afterNote] = cutAtNote(chunk);
  const screen: Token[] = [];
  const spoken: Token[] = [];

  for (const token of marked.lexer(body)) {
    if (isInvisible(token)) {
      continue;
    }

    const isSpoken = token.type === "paragraph" && imageCount(token) === 0;
    (isSpoken ? spoken : screen).push(token);
  }

  const images = screen.reduce((sum, token) => sum + imageCount(token), 0);
  const layout = pickLayout(screen, images);

  let content = toHTML(screen);
  if (layout === "split") {
    const text = toHTML(screen.filter((t) => imageCount(t) === 0));
    const media = toHTML(screen.filter((t) => imageCount(t) > 0));
    // The count lets CSS share the column height between stacked images.
    content = `<div class="lp-text">${text}</div><div class="lp-media lp-media--${images}">${media}</div>`;
  }

  // A single child to center: weasyprint inflates gaps between several.
  if ((layout === "cover" || layout === "default") && content) {
    content = `<div>${content}</div>`;
  }

  const notes = toHTML(spoken) + toHTML(marked.lexer(afterNote));

  return {
    html: DOMPurify.sanitize(`<div class="lp-slide lp-slide--${layout} lp-${theme}">${content}</div>`, SANITIZE),
    notes: DOMPurify.sanitize(notes, SANITIZE),
    layout,
  };
}

export function buildSlides(markdown: string, theme: Theme): Slide[] {
  return splitSlides(markdown).map((chunk) => buildSlide(chunk, theme));
}

// Long text shrinks to fit, like iA Presenter. Classes are defined in slides.css.
const FIT_STEPS = [90, 80, 70, 60, 50];
const FIT_CLASSES = FIT_STEPS.map((step) => `lp-fit-${step}`);

/** Browser: measures the slide and shrinks its text; false if it still overflows. */
export function fitSlide(slide: Element): boolean {
  const fits = () => slide.scrollHeight <= slide.clientHeight && slide.scrollWidth <= slide.clientWidth;
  slide.classList.remove(...FIT_CLASSES);

  for (const name of FIT_CLASSES) {
    if (fits()) {
      return true;
    }

    slide.classList.remove(...FIT_CLASSES);
    slide.classList.add(name);
  }

  return fits();
}

// PDF has no JavaScript to measure with, so it estimates from the text length.
const CONTENT_HEIGHT = 412;
const CONTENT_WIDTH = 800;
const COLUMN_WIDTH = 376;
const BLOCK_RE = /<(h1|h2|h[3-6]|p|li|tr|pre)\b[^>]*>([\s\S]*?)<\/\1>/g;
// [font size, space below], in px at full size.
const BLOCK_SIZES: Record<string, [number, number]> = {
  h1: [44, 24],
  h2: [32, 24],
  li: [22, 6],
  tr: [18, 16],
  pre: [16, 48],
};

function estimateHeight(slide: Slide, scale: number): number {
  const width = slide.layout === "split" ? COLUMN_WIDTH : CONTENT_WIDTH;
  let height = 0;

  for (const [, tag, inner] of slide.html.matchAll(BLOCK_RE)) {
    const [size, space] = BLOCK_SIZES[tag] ?? [22, 16];
    const perLine = Math.floor(width / (size * scale * 0.5));
    const text = inner.replace(/<[^>]+>/g, "");
    const lines = text.trimEnd().split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);

    height += lines * size * scale * 1.45 + space;
  }

  return height;
}

function estimateFit(slide: Slide): string {
  if (estimateHeight(slide, 1) <= CONTENT_HEIGHT) {
    return slide.html;
  }

  const step = FIT_STEPS.find((s) => estimateHeight(slide, s / 100) <= CONTENT_HEIGHT) ?? FIT_STEPS[FIT_STEPS.length - 1];
  return slide.html.replace('class="lp-slide ', `class="lp-slide lp-fit-${step} `);
}

/** Rewrites each image of sanitized HTML, so attributes are double-quoted. */
function inlineImages(html: string, resolve: ImageResolver): string {
  return html.replace(/<img\b[^>]*>/g, (tag) => {
    const src = tag.match(/\ssrc="([^"]*)"/)?.[1].replace(/&amp;/g, "&");
    const data = src ? resolve(src) : null;

    return data ? tag.replace(/\ssrc="[^"]*"/, ` src="${data}"`) : "";
  });
}

/** Standalone HTML for the PDF: one 960x540 page per slide, no notes. */
export function printDocument(slides: Slide[], css: string, title: string, resolve: ImageResolver = () => null): string {
  const safeTitle = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  // weasyprint continues tall content on a new page; an absolute slide in a
  // fixed box gets cut instead.
  const pages = slides.map((slide) => `<div class="lp-page">${inlineImages(estimateFit(slide), resolve)}</div>`).join("\n");

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<title>${safeTitle}</title>
<style>
${css}
@page { size: 960px 540px; margin: 0; }
html, body { margin: 0; padding: 0; }
.lp-page { position: relative; width: 960px; height: 540px; overflow: hidden; }
.lp-page + .lp-page { break-before: page; }
.lp-page > .lp-slide { position: absolute; top: 0; left: 0; overflow: hidden; }
</style></head>
<body>${pages}</body></html>`;
}
