/**
 * Presentation template. Storage = plain markdown.
 *
 *   `---`   on its own line  → new horizontal slide
 *   `----`  on its own line  → vertical sub-slide of the previous one
 *   `Note:` on its own line  → everything after is a speaker note
 *   `<!-- .slide: data-…="…" class="…" -->` at the top of a slide → attrs
 *
 * Frontmatter keys (theme, transition, slideNumber) drive reveal.js config.
 * The defaults preserve the original look, so plain `type: presentation`
 * docs keep working.
 */
export function generatePresentationContent(): string {
  return `---
type: presentation
theme: loica
transition: slide
slideNumber: c/t
---

# Presentation title

Subtitle or a one-line summary

---

## First slide

- Your first point
- Your second point

Start typing — add \`---\` on its own line for a new slide.
`;
}
