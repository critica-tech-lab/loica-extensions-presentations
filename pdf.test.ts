import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSlides, printDocument, WEASYPRINT_ARGS } from "./slides";

// Real renders; skipped where weasyprint isn't installed.
const pdfTest = test.skipIf(!Bun.which("weasyprint"));
const css = readFileSync(join(import.meta.dir, "slides.css"), "utf-8");

function render(html: string): string {
  const dir = mkdtempSync(join(tmpdir(), "pdf-"));
  writeFileSync(join(dir, "deck.html"), html);

  const run = Bun.spawnSync(["weasyprint", ...WEASYPRINT_ARGS, "--uncompressed-pdf", join(dir, "deck.html"), join(dir, "deck.pdf")]);
  if (run.exitCode !== 0) {
    throw new Error(run.stderr.toString().slice(-300));
  }

  return readFileSync(join(dir, "deck.pdf"), "latin1");
}

const deck = (md: string) => printDocument(buildSlides(md, "light"), css, "t");
const pages = (pdf: string) => pdf.match(/\/Type \/Page\b/g)?.length ?? 0;
const items = Array.from({ length: 30 }, (_, i) => `- item ${i}`).join("\n");

pdfTest("never attaches local files, even from unsanitized HTML", () => {
  const pdf = render('<a rel="attachment" href="/etc/hosts">x</a>');
  expect(pdf).not.toContain("/EmbeddedFile");
});

pdfTest("a slide that is too tall is cut, not continued", () => {
  expect(pages(render(deck(`## List\n\n${items}\n\n---\n\n# End`)))).toBe(2);
});

pdfTest("an overflowing two-column slide still exports", () => {
  expect(pages(render(deck(`## T\n\n${items}\n\n![a](a.png)\n\n---\n\n# End`)))).toBe(2);
});

pdfTest("an overflowing cover still exports", () => {
  expect(pages(render(deck(`# ${"word ".repeat(80)}\n\n---\n\n# End`)))).toBe(2);
});
