// Turns a presentation's markdown into slides. Shared by the editor
// thumbnails, Present mode, the banner count and the PDF export.
//
//   markdown ─ splitSlides ─> chunks ─ buildSlides ─> { html, notes, layout }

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
