import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, unlinkSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { nanoid } from "nanoid";
import { marked } from "marked";
import { stripFrontmatter } from "~/extensions/sdk.server";

const fontsDir = resolve(process.cwd(), "assets/fonts");
const loicaTmpDir = join(homedir(), "loica-tmp");

// Reveal-theme palette mirrors. Keys match reveal.js theme filenames so the
// PDF reads with the same colors as the on-screen deck. Fonts are mapped to
// what Loica actually ships in `assets/fonts/` (IBM Plex Sans / Mono, Geist),
// so weasyprint can render them — referencing reveal's actual fonts (Source
// Sans 3, Lato, Open Sans, etc.) silently falls back to a generic sans and
// makes every theme look identical.
const PRES_BODY_FONT = "'IBM Plex Sans', 'Geist', sans-serif";
const PRES_HEADING_FONT = "'IBM Plex Sans', 'Geist', sans-serif";
const PRES_SERIF_FONT = "'Palatino', 'IBM Plex Sans', serif";

const REVEAL_PALETTES: Record<
  string,
  { bg: string; fg: string; heading: string; link: string; font: string; headingFont: string; uppercaseHeadings?: boolean; baseFontSize?: number }
> = {
  // Mirrors slide-theme-loica.css's actual palette (cream bg, near-black fg,
  // scarlet links, no uppercase headings) — this is the default deck theme
  // (PresentView.tsx's DEFAULT_THEME and template.ts both set `theme: loica`),
  // so without an entry here every default deck silently fell back to the
  // `black` palette below. baseFontSize: 36 matches --r-main-font-size in
  // slide-theme-loica.css — every heading/body size below is an `em`
  // multiplier of this, same as the on-screen deck, so getting it right here
  // matters more than any single rule.
  loica:     { bg: "#FFFCF0", fg: "#100F0F", heading: "#100F0F", link: "#AF3029", font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT, baseFontSize: 36 },
  black:     { bg: "#191919", fg: "#fff",    heading: "#fff",    link: "#42affa", font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT, uppercaseHeadings: true },
  white:     { bg: "#fff",    fg: "#222",    heading: "#222",    link: "#2a76dd", font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT, uppercaseHeadings: true },
  league:    { bg: "#2b2b2b", fg: "#eee",    heading: "#eee",    link: "#13DAEC", font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT, uppercaseHeadings: true },
  beige:     { bg: "#f7f3de", fg: "#333",    heading: "#333",    link: "#8b743d", font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT, uppercaseHeadings: true },
  sky:       { bg: "#f7fbfc", fg: "#333",    heading: "#333",    link: "#3b759e", font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT, uppercaseHeadings: true },
  night:     { bg: "#111",    fg: "#eee",    heading: "#eee",    link: "#e7ad52", font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT },
  serif:     { bg: "#f0f1eb", fg: "#000",    heading: "#383D3D", link: "#51483D", font: PRES_SERIF_FONT, headingFont: PRES_SERIF_FONT },
  simple:    { bg: "#fff",    fg: "#000",    heading: "#000",    link: "#00008B", font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT, uppercaseHeadings: true },
  solarized: { bg: "#fdf6e3", fg: "#657b83", heading: "#586e75", link: "#268bd2", font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT, uppercaseHeadings: true },
  moon:      { bg: "#002b36", fg: "#93a1a1", heading: "#eee8d5", link: "#268bd2", font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT, uppercaseHeadings: true },
  dracula:   { bg: "#282a36", fg: "#f8f8f2", heading: "#f8f8f2", link: "#bd93f9", font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT },
  blood:     { bg: "#222",    fg: "#eee",    heading: "#eee",    link: "#a23",    font: PRES_BODY_FONT,  headingFont: PRES_HEADING_FONT, uppercaseHeadings: true },
};

interface PresSlide {
  attrs: Record<string, string>;
  bodyMd: string;
}

/** Walk the doc into ordered top-level slides. We flatten vertical sub-slides
 *  (`----`) to siblings — beamer/PDF doesn't model the down-arrow stack. */
function splitPresentationSlides(body: string): PresSlide[] {
  const slides: PresSlide[] = [];
  let buf: string[] = [];
  const flush = () => {
    const raw = buf.join("\n").trim();
    buf = [];
    if (!raw) return;
    // Strip trailing `Note:` blocks — they belong to the speaker view, not PDF.
    const noteIdx = raw.search(/^\s*Note:\s*$/m);
    let body = noteIdx === -1 ? raw : raw.slice(0, noteIdx).trimEnd();
    // Pull leading <!-- .slide: ... --> attrs.
    const attrs: Record<string, string> = {};
    const attrMatch = body.match(/^\s*<!--\s*\.slide:\s*([^>]*?)\s*-->\s*\r?\n?/);
    if (attrMatch) {
      const attrRe = /(\w[\w-]*)="([^"]*)"/g;
      let m: RegExpExecArray | null;
      while ((m = attrRe.exec(attrMatch[1])) !== null) attrs[m[1]] = m[2];
      body = body.slice(attrMatch[0].length);
    }
    slides.push({ attrs, bodyMd: body });
  };
  // Track fenced code blocks so a `---` inside a code sample (git conflict
  // marker, a YAML frontmatter example) isn't mistaken for a slide break.
  let inFence = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) inFence = !inFence;
    if (!inFence && /^-{3,}\s*$/.test(line)) flush();
    else buf.push(line);
  }
  flush();
  return slides;
}

/** Escape a string for inline CSS / HTML attribute use. */
function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * weasyprint has no JS engine, so we can't measure real layout the way
 * Present mode's fitSlide() does. Instead, estimate how many rendered lines
 * a slide's HTML will take (text length / block-element count) and pick a
 * font-size scale tier from that — same goal as fitSlide (shrink everything
 * proportionally so a text-heavy slide doesn't get clipped by the fixed
 * 1280x720 `overflow: hidden` box), just computed ahead of time instead of
 * measured. Thresholds are tuned for the 36px base font / 60px vertical
 * padding layout below — retune if that layout changes.
 */
function estimateFontScale(html: string): number {
  const textLen = html.replace(/<[^>]+>/g, "").trim().length;
  const blockCount = (html.match(/<(p|li|h[1-6]|pre|blockquote)[ >]/g) ?? []).length;
  const weight = textLen / 45 + blockCount;
  if (weight > 26) return 0.65;
  if (weight > 18) return 0.8;
  if (weight > 12) return 0.9;
  return 1;
}

/**
 * Render a presentation doc to a PDF that mirrors the on-screen reveal.js
 * theme. We render each slide's markdown to HTML, wrap it on a fixed-size page
 * styled with the matching reveal palette (background, foreground, link
 * colors, font family), then run weasyprint — the same engine the spreadsheet
 * PDF route already uses, so no new dependency. Browser is not involved at
 * all, so this is reliable across Firefox/Safari/Chrome.
 */
export function generatePresentationPdf(
  rawContent: string,
  frontmatter: Record<string, string>,
  title: string,
): Response {
  mkdirSync(loicaTmpDir, { recursive: true });

  const themeKey = (frontmatter.theme ?? "loica").trim().toLowerCase();
  const palette = REVEAL_PALETTES[themeKey] ?? REVEAL_PALETTES.loica;
  // Reveal's own stock default (`--r-main-font-size`) when a theme doesn't
  // override it — every rule below is an `em` multiplier of this, so this
  // sets the overall scale of the whole deck, not just body text.
  const baseFontSize = palette.baseFontSize ?? 40;

  const slides = splitPresentationSlides(stripFrontmatter(rawContent));

  marked.setOptions({ gfm: true, breaks: false });

  const slideSections = slides.map((slide) => {
    const html = marked.parse(slide.bodyMd) as string;
    // Per-slide background overrides via <!-- .slide: data-background="..." -->.
    const bg = slide.attrs["data-background"] ?? slide.attrs["data-background-color"];
    const bgImage = slide.attrs["data-background-image"];
    const styleParts: string[] = [];
    if (bg) styleParts.push(`background:${esc(bg)}`);
    if (bgImage) styleParts.push(`background-image:url(${esc(bgImage)})`, "background-size:cover", "background-position:center");
    const fontScale = estimateFontScale(html);
    if (fontScale !== 1) styleParts.push(`font-size:${fontScale}em`);
    const styleAttr = styleParts.length ? ` style="${styleParts.join(";")}"` : "";
    const classAttr = slide.attrs.class ? ` class="slide ${esc(slide.attrs.class)}"` : ` class="slide"`;
    return `<section${classAttr}${styleAttr}>${html}</section>`;
  }).join("");

  // 1280×720 = 16:9, matches the explicit width/height set on the Reveal
  // instance in PresentView.tsx (960x540 — same 16:9, scaled up).
  const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<title>${esc(title)}</title>
<style>
  @page { size: 1280px 720px; margin: 0; }
  html, body { margin: 0; padding: 0; background: ${palette.bg}; }
  body { font-family: ${palette.font}; color: ${palette.fg}; font-size: ${baseFontSize}px; }
  section.slide {
    width: 1280px; height: 720px;
    box-sizing: border-box;
    padding: 60px 80px;
    page-break-after: always;
    background: ${palette.bg};
    color: ${palette.fg};
    display: flex;
    flex-direction: column;
    justify-content: center;
    overflow: hidden;
  }
  section.slide:last-child { page-break-after: auto; }
  h1, h2, h3, h4, h5, h6 {
    color: ${palette.heading};
    font-family: ${palette.headingFont};
    font-weight: 600;
    margin: 0 0 0.5em;
    line-height: 1.2;
    ${palette.uppercaseHeadings ? "text-transform: uppercase; letter-spacing: 0.02em;" : ""}
  }
  h1 { font-size: 2.4em; }
  h2 { font-size: 1.7em; }
  h3 { font-size: 1.25em; }
  p, li { line-height: 1.45; margin: 0.6em 0; }
  ul, ol { padding-left: 1.4em; }
  a { color: ${palette.link}; text-decoration: none; }
  code { font-family: 'IBM Plex Mono', monospace; font-size: 0.9em;
         background: rgba(255,255,255,0.08); padding: 1px 5px; border-radius: 3px; }
  pre { background: rgba(0,0,0,0.25); padding: 14px 18px; border-radius: 6px;
        font-size: 0.7em; line-height: 1.4; overflow: hidden; }
  pre code { background: transparent; padding: 0; }
  blockquote { border-left: 4px solid ${palette.link}; padding-left: 1em;
               margin: 0.5em 0; font-style: italic; opacity: 0.85; }
  img { max-width: 100%; max-height: 480px; object-fit: contain; display: block; margin: auto; }
  table { border-collapse: collapse; margin: 0.5em auto; }
  th, td { border: 1px solid color-mix(in srgb, currentColor 25%, transparent); padding: 6px 12px; }
  hr { display: none; }
</style></head>
<body>${slideSections}</body></html>`;

  const id = nanoid(8);
  const htmlPath = join(loicaTmpDir, `loica-pres-${id}.html`);
  const pdfPath = join(loicaTmpDir, `loica-pres-${id}.pdf`);

  try {
    writeFileSync(htmlPath, html, "utf-8");
    execFileSync("weasyprint", [htmlPath, pdfPath], {
      timeout: 60_000,
      stdio: "pipe",
      env: { ...process.env, FONTCONFIG_PATH: fontsDir },
    });

    const pdf = readFileSync(pdfPath);
    const filename = title.replace(/[^a-zA-Z0-9_\-. ]/g, "_") + ".pdf";

    return new Response(pdf, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err: any) {
    console.error("Presentation PDF failed:", err.stderr?.toString() || err.message);
    throw new Response("PDF generation failed", { status: 500 });
  } finally {
    try { unlinkSync(htmlPath); } catch {}
    try { unlinkSync(pdfPath); } catch {}
  }
}
