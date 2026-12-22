import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, unlinkSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { nanoid } from "nanoid";
import { buildSlides, printDocument, themeFor, WEASYPRINT_ARGS } from "./slides";
import slidesCss from "./slides.css?raw";

const fontsDir = resolve(process.cwd(), "assets/fonts");
const loicaTmpDir = join(homedir(), "loica-tmp");

/**
 * Render a presentation doc to PDF with the same HTML and CSS as the screen.
 * weasyprint is the engine the spreadsheet PDF route already uses; no browser
 * involved.
 */
export function generatePresentationPdf(
  rawContent: string,
  frontmatter: Record<string, string>,
  title: string,
): Response {
  mkdirSync(loicaTmpDir, { recursive: true });

  const slides = buildSlides(rawContent, themeFor(frontmatter.theme));
  const html = printDocument(slides, slidesCss, title);

  const id = nanoid(8);
  const htmlPath = join(loicaTmpDir, `loica-pres-${id}.html`);
  const pdfPath = join(loicaTmpDir, `loica-pres-${id}.pdf`);

  try {
    writeFileSync(htmlPath, html, "utf-8");
    execFileSync("weasyprint", [...WEASYPRINT_ARGS, htmlPath, pdfPath], {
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
