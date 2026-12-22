# Story-first Slides Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** El markdown es el guion; los slides se derivan y se ven igual en miniatura, presentación y PDF.

**Architecture:** `slides.ts` (puro) separa, clasifica, convierte y sanitiza; `slides.css` es el único estilo. Editor, Present, banner y PDF lo consumen. Reveal solo navega y muestra notas.

**Tech Stack:** TypeScript, React, marked, isomorphic-dompurify, reveal.js 6, weasyprint, bun test.

**Spec:** `docs/superpowers/specs/2026-12-22-story-first-slides-design.md`

## Global Constraints

- Lienzo 960x540 px, márgenes 80 laterales y 64 verticales.
- Fuentes: `'Geist Sans', 'Geist', 'IBM Plex Sans', system-ui, sans-serif`; mono `'Geist Mono', 'IBM Plex Mono', monospace`.
- Tamaños px: h1 44, h2 32, h3 22 atenuado, texto 22, código 16. Títulos peso 600.
- Claro: fondo `#FFFCF0`, texto `#100F0F`, acento `#AF3029`. Oscuro: fondo y texto invertidos, mismo acento salvo que no se lea.
- Sin `color-mix` en `slides.css` (weasyprint).
- Sin transiciones ni reducción automática de letra. Sin dependencias nuevas.
- `slides.ts` no importa nada de `~/`.
- Siempre `{}`; líneas en blanco entre bloques; comentario corto de qué y por qué (AGENTS.md).
- Trabajar en la rama `story-first-slides`. Commits solo con permiso del usuario.

## Tests

El repo no tiene `package.json`. Los tests corren en una copia temporal ("run tests" abajo):

```bash
S="$TMPDIR/slides-test" && mkdir -p "$S" && cp slides.ts slides.test.ts "$S"/ && cd "$S" && bun add marked isomorphic-dompurify && bun test
```

## Review Focus

- `---` dentro de un bloque ``` que contiene `~~~`: no separa (Task 1).
- HTML o URLs peligrosas en el markdown: nunca llegan al DOM ni al PDF (Task 2).
- Slide con solo párrafos: queda en blanco, cuenta como slide, conserva notas (Task 2).
- Título del documento con `<`: el PDF no se rompe (Task 5).
- Tabla, código o palabra más anchos que el lienzo: no se salen; la miniatura avisa (Task 3, prueba visual).

---

### Task 1: Separar slides

**Files:** Create `slides.ts`, `slides.test.ts`

**Interfaces:**
- Produces: `splitSlides(markdown: string): string[]` (siempre al menos un elemento).

- [ ] **Step 1: Test que falla**

```ts
import { expect, test } from "bun:test";
import { splitSlides } from "./slides";

test("splits on --- and ----, without frontmatter", () => {
  expect(splitSlides("---\ntype: presentation\n---\n\n# A\n\n---\n\n# B\n\n----\n\n# C")).toEqual(["# A", "# B", "# C"]);
});

test("drops only the leading empty chunk", () => {
  expect(splitSlides("---\n# A\n---\n\n---\n# B")).toEqual(["# A", "", "# B"]);
  expect(splitSlides("")).toEqual([""]);
});

test("ignores separators inside fences", () => {
  expect(splitSlides("```\n~~~\n---\n```")).toHaveLength(1);
});
```

Nota: en el segundo caso el `---` inicial no es frontmatter (no hay `clave: valor`). El strip de frontmatter exige al menos una línea `clave:`.

- [ ] **Step 2:** run tests. Esperado: FAIL, módulo inexistente.
- [ ] **Step 3:** Implementar `splitSlides`. Un bloque se cierra solo con el mismo carácter y largo igual o mayor que el de apertura.
- [ ] **Step 4:** run tests. Esperado: PASS.
- [ ] **Step 5:** Commit `Add shared slide splitter`.

### Task 2: Renderizar un slide

**Files:** Modify `slides.ts`, `slides.test.ts`

**Interfaces:**
- Produces:
  - `type Layout = "cover" | "image" | "gallery" | "split" | "default"`
  - `type Theme = "light" | "dark"`
  - `interface Slide { html: string; notes: string; layout: Layout }` (`notes` es HTML sanitizado; `""` si no hay)
  - `buildSlides(markdown: string, theme: Theme): Slide[]`
  - `themeFor(name: string | undefined): Theme`
- `html` es `<div class="lp-slide lp-slide--{layout} lp-{theme}">…</div>`.
- En `split`: `<div class="lp-text">…</div><div class="lp-media">…</div>` dentro del anterior.

- [ ] **Step 1: Tests que fallan**

```ts
const one = (md: string) => buildSlides(md, "light")[0];

test("paragraphs are notes, the rest is visible", () => {
  const s = one("## T\n\nsaid aloud\n\n- point\n\n> quote\n\nalso said");
  expect(s.html).not.toContain("said");
  expect(s.html).toContain("point");
  expect(s.html).toContain("quote");
  expect(s.notes.indexOf("said aloud")).toBeLessThan(s.notes.indexOf("also said"));
});

test("Note: turns every following block into notes", () => {
  const s = one("# T\n\nNote:\n\n- secret\n\n![x](a.png)");
  expect(s.html).not.toContain("secret");
  expect(s.html).not.toContain("a.png");
  expect(s.notes).toContain("secret");
});

test.each([
  ["# A\n\n### sub", "cover"],
  ["![a](a.png)", "image"],
  ["[![a](a.png)](https://x.test)", "image"],
  ["![a](a.png)\n\n![b](b.png)", "gallery"],
  ["## T\n\n![a](a.png)", "split"],
  ["## T\n\n- a", "default"],
  ["only talk", "default"],
])("layout of %p is %s", (md, layout) => {
  expect(one(md).layout).toBe(layout);
});

test("paragraph-only slide is blank but keeps notes", () => {
  expect(buildSlides("talk\n\n---\n\nmore", "light")).toHaveLength(2);
  expect(one("talk").html).toBe('<div class="lp-slide lp-slide--default lp-light"></div>');
  expect(one("talk").notes).toContain("talk");
});

test("sanitizes screen and notes", () => {
  const s = one('<img src=x onerror="a()">\n\n[l](javascript:a())\n\nNote:\n\n<script>a()</script>');
  expect(s.html + s.notes).not.toMatch(/onerror|javascript:|<script/);
  expect(one('<img src="file:///etc/passwd">').html).not.toContain("file:");
});

test("slide comments are ignored", () => {
  expect(one('<!-- .slide: data-background="red" -->\n# A').html).not.toContain("red");
});

test("maps old theme names", () => {
  expect(themeFor("moon")).toBe("dark");
  expect(themeFor("dark")).toBe("dark");
  expect(themeFor("loica")).toBe("light");
  expect(themeFor(undefined)).toBe("light");
});
```

- [ ] **Step 2:** run tests. Esperado: FAIL.
- [ ] **Step 3:** Implementar con `marked.lexer` por slide y `marked.parser` por grupo (pantalla, notas, imágenes). "Párrafo de imagen": sus tokens inline son solo imágenes (o enlaces que solo envuelven imágenes) y espacios. Layout según la tabla del spec, en orden. Sanitizar cada salida con `DOMPurify.sanitize`.
- [ ] **Step 4:** run tests. Esperado: PASS.
- [ ] **Step 5:** Commit `Render slides from the script`.

### Task 3: Estilo y miniaturas

**Files:** Create `slides.css`; Modify `PresentationEditorImpl.tsx`

**Interfaces:**
- Consumes: `buildSlides`, `themeFor`, clases `lp-*`.
- Produces: `slides.css`, sin dependencia de reveal (todo bajo `.lp-slide`).

- [ ] **Step 1:** `slides.css` con los valores de Global Constraints:
  - `.lp-slide`: 960x540, `box-sizing: border-box`, padding `64px 80px`, flex en columna, `overflow: auto`, texto a la izquierda, `overflow-wrap: anywhere`; reset de márgenes propio.
  - `--cover`: centrado vertical con márgenes `auto` en primer y último hijo.
  - `--image`: sin padding, imagen `object-fit: cover` al 100%.
  - `--gallery`: imágenes en fila, `object-fit: contain`.
  - `--split`: dos columnas iguales, imágenes apiladas.
  - tablas, `pre` e imágenes con `max-width: 100%`.
- [ ] **Step 2:** En `SlidePreview` usar `buildSlides` + `slides.css?url`; borrar `parseSlide`, `marked`, el autoajuste, `data-background` y el import de `slide-theme-loica.css`. El tema sale de `parseFrontmatter(initialContent)` de `~/extensions/sdk`.
- [ ] **Step 3:** Aviso: si `scrollHeight > clientHeight` o `scrollWidth > clientWidth`, borde `#AF3029` y texto `no cabe` en la miniatura.
- [ ] **Step 4:** Verificar `grep -n "marked" PresentationEditorImpl.tsx` sin resultados (cierra el HTML sin sanitizar). La prueba visual va en Task 6.
- [ ] **Step 5:** Commit `Sanitize and restyle slide previews`.

### Task 4: Present y banner

**Files:** Modify `PresentView.tsx`, `EditorBanner.tsx`; Delete `slide-theme-loica.css`, `slide-theme-loica-preview.html`

**Interfaces:**
- Consumes: `buildSlides`, `splitSlides`, `themeFor`, `slides.css`.
- Produces: `PresentView` mantiene sus props.

- [ ] **Step 1:** `PresentView.tsx`: borrar parsing, temas, transiciones, inyección de fuente y `fitSlide`. Cada `Slide` es `<section data-background-color="{fondo del tema}">{html}<aside class="notes">{notes}</aside></section>`. CSS: `reveal.css` y `slides.css`.
- [ ] **Step 2:** Config reveal: `width: 960, height: 540, margin: 0, center: false, transition: "none", controls: false, progress: false, slideNumber: fm.slideNumber === "false" ? false : "c"`. Mantener plugin de notas, `hash` y Esc.
- [ ] **Step 3:** `EditorBanner.tsx`: borrar `countSlides`, usar `splitSlides(x).length`.
- [ ] **Step 4:** Borrar el tema antiguo y su vista previa. Verificar `grep -rn "slide-theme-loica\|parseSlide" --include='*.ts*' .` solo en `pdf.server.ts` (comentarios, se van en Task 5).
- [ ] **Step 5:** Commit `Present slides with the shared renderer`.

### Task 5: PDF

**Files:** Modify `slides.ts`, `slides.test.ts`, `pdf.server.ts`

**Interfaces:**
- Produces: `printDocument(slides: Slide[], css: string, title: string): string`
- `generatePresentationPdf` mantiene su firma.

- [ ] **Step 1: Test que falla**

```ts
test("print document: one page per slide, escaped title, no notes", () => {
  const doc = printDocument(buildSlides("# A\n\nhidden\n\n---\n\n# B", "light"), ".x{}", "</title><b>");
  expect(doc).toContain("&lt;/title&gt;");
  expect(doc).toContain("size: 960px 540px");
  expect(doc.match(/class="lp-slide /g)).toHaveLength(2);
  expect(doc).not.toContain("hidden");
});
```

- [ ] **Step 2:** run tests. Esperado: FAIL.
- [ ] **Step 3:** Implementar `printDocument` (`@page` 960x540, margen 0, salto entre slides). En `pdf.server.ts` borrar paletas, splitter, `estimateFontScale` y CSS propio; importar `./slides.css?raw`; conservar la llamada a weasyprint.
- [ ] **Step 4:** run tests. Esperado: PASS.
- [ ] **Step 5:** Commit `Export PDF with the shared renderer`.

### Task 6: Plantilla, README y prueba real

**Files:** Modify `template.ts`, `README.md`, `index.ts` (solo si su descripción deja de ser cierta)

- [ ] **Step 1:** Plantilla: frontmatter `type: presentation` y `theme: light`; portada `#` + `###`; un slide con `##`, lista y un párrafo que explica que los párrafos son el guion (S para verlo).
- [ ] **Step 2:** README: sintaxis, layouts, temas, lista de archivos, dependencias. Quitar temas, transiciones y sub-slides.
- [ ] **Step 3:** En un checkout de Loica con la extensión copiada: typecheck del host (según su `package.json`), y comparar miniatura, Present y PDF de un deck con los cinco layouts y una tabla ancha. Comprobar que el PDF usa Geist (`pdffonts`). Sin checkout, reportar este paso como no hecho.
- [ ] **Step 4:** Commit `Document story-first presentations`.
