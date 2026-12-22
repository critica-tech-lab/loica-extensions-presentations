/**
 * Presentation template. Storage = plain markdown; the syntax is documented in
 * README.md ("Usage").
 */
export function generatePresentationContent(): string {
  return `---
type: presentation
theme: light
---

# Presentation title

### Subtitle

---

## First slide

Plain paragraphs are your script: they stay off the slide. Press S while presenting to read them.

- Your first point
- Your second point
`;
}
