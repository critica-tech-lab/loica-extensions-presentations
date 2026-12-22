import type { LoicaExtension } from "~/extensions/sdk.server";
import { presentationsExtension as base } from "./index";
import { generatePresentationPdf } from "./pdf.server";

/**
 * Server-side build of the Presentations extension. Adds the slide-shaped
 * PDF exporter (same HTML and CSS as on screen, via weasyprint).
 */
export const presentationsServerExtension: LoicaExtension = {
  ...base,
  exporters: {
    pdf: (doc, frontmatter) =>
      generatePresentationPdf(doc.content || "", frontmatter ?? {}, doc.title || "Untitled"),
  },
};
