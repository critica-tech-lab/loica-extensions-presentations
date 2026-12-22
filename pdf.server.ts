import { execFileSync } from "node:child_process";
import { writeFileSync, readFileSync, unlinkSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, extname } from "node:path";
import { nanoid } from "nanoid";
import { resolveUploadPath } from "~/lib/paths.server";
import { buildSlides, printDocument, themeFor, WEASYPRINT_ARGS } from "./slides";
import slidesCss from "./slides.css?raw";

const fontsDir = resolve(process.cwd(), "assets/fonts");
// System temp dir: $HOME may be read-only in a deployment.
const loicaTmpDir = join(tmpdir(), "loica-tmp");

const IMAGE_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

/** Only same-origin `/api/uploads/*` images, read from disk as data: URIs. */
function resolveUploadImage(src: string): string | null {
  const path = resolveUploadPath(src);
  if (!path || !existsSync(path)) {
    return null;
  }

  const mime = IMAGE_MIME[extname(path).toLowerCase()];
  if (!mime) {
    return null;
  }

  try {
    return `data:${mime};base64,${readFileSync(path).toString("base64")}`;
  } catch {
    return null;
  }
}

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
  const html = printDocument(slides, slidesCss, title, resolveUploadImage);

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
