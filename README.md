# loica-presentations

A **Presentations** doc type for [Loica](https://github.com/critica-tech-lab/loica):
markdown docs with `type: presentation` frontmatter that render as
[reveal.js](https://revealjs.com/) slide decks. Adds a slide editor banner, a
full-screen Present mode, a Loica slide theme, and slide-shaped PDF export.

---

## ⚠️ Requirements (read first)

This is **not a runtime drop-in plugin.** It carries client UI, a route, and an
npm dependency, so it must be installed as a **build-time extension** inside the
Loica repo (`app/extensions/`) and wired into the registries. Loica's own
`app/extensions/README.md` says these extensions are "not third-party
installable" — they live in-repo and ship in the bundle.

| Requirement | Detail |
|---|---|
| Loica extensions system | `app/extensions/` with `index.ts`, `index.server.ts`, `routes.ts`, and the `~/extensions/sdk` + `sdk.server` SDK (exports `LOICA_EXTENSION_API_VERSION`, `SlideIcon`). |
| npm dependency | `reveal.js` (tested with `reveal.js@6`). Provides the deck engine + theme CSS imported as `reveal.js/theme/*.css?url`. |
| Bundler | Vite (the `?url` CSS imports and the `import("reveal.js")` dynamic import rely on it). |
| **Frontmatter-preserving editor** | **The doc type is detected from `type: presentation` YAML frontmatter. The editor MUST round-trip that frontmatter unchanged.** See the known issue below. |
| Host editor internals (for the split editor) | The `EditorView` reuses `~/components/ProseMirrorEditor`, `~/components/PMToolbar`, `~/lib/DocumentContext`, and `~/components/editor/types`, and relies on the host's `---` → horizontal-rule input rule for slide breaks. Lazy-loaded to avoid a registry init cycle. |

### 🚨 Known incompatibility: the ProseMirror editor eats frontmatter

The current Loica default editor (ProseMirror) has **no frontmatter handling** —
it parses a leading `---` as a horizontal rule and the YAML keys as a heading.
A freshly created presentation is stored as:

```
---

## type: presentation theme: loica transition: slide slideNumber: c/t
...
```

instead of:

```
---
type: presentation
theme: loica
transition: slide
slideNumber: c/t
---
...
```

`getDocumentType()` then finds no `type:`, the extension never matches, and the
doc opens as a **plain document with no Present button**.

**This extension only works on a Loica build whose editor preserves YAML
frontmatter** (e.g. the pre-ProseMirror markdown editor, or a PM build with a
frontmatter node / strip-and-reattach handling). Until the default editor
preserves frontmatter, presentations will not activate.

---

## What it provides

- **Doc type** `presentation` (`docType: "presentation"`, extension id `presentations`).
- **Template** — "Presentation" entry in the New menu; seeds a starter deck.
- **Split editor** (`EditorView`) — the collaborative ProseMirror editor + toolbar on the left, a live themed slide preview on the right; `---` renders as labeled "◆ Slide N" breaks.
- **Editor banner** — a "Present" pill above the editor for presentation docs.
- **Doc menu item** — "Present" in the ⋯ menu.
- **Present mode** — route `w/doc/:id/present` rendering the reveal.js deck
  (themes: loica · white · black · league · beige · sky · night · serif ·
  simple · solarized · moon · dracula · blood; transitions: none · fade ·
  convex · concave · zoom; speaker notes via `S`).
- **Slide PDF export** — `exporters.pdf` produces a slide-shaped PDF mirroring
  the on-screen theme (pandoc + HTML).

### Files

| File | Role |
|---|---|
| `index.ts` | Client extension (`presentationsExtension`): id, docType, template, banner, menu items, split `EditorView`. |
| `PresentationEditor.tsx` | Thin lazy wrapper for the split editor (breaks the registry init cycle). |
| `PresentationEditorImpl.tsx` | The split editing surface: PM editor + toolbar + live themed slide preview. |
| `index.server.ts` | Server extension (`presentationsServerExtension`): spreads `index.ts` + adds the PDF exporter. |
| `routes.ts` | `presentationsRoutes` — the `w/doc/:id/present` route. |
| `present.tsx` | Present-mode route module (loader + `PresentView`). |
| `PresentView.tsx` | The reveal.js deck client component. |
| `EditorBanner.tsx` | The "Present" pill + present-window opener. |
| `template.ts` | `generatePresentationContent()` — starter deck markdown. |
| `pdf.server.ts` | `generatePresentationPdf()` — slide PDF pipeline. |
| `slide-theme-loica.css` | The Loica reveal.js theme. |

---

## Install

From the root of your Loica checkout:

### 1. Place the extension

Copy this repo's files into `app/extensions/presentations/`:

```sh
mkdir -p app/extensions/presentations
# from a clone of this repo (without its .git):
cp -R /path/to/loica-presentations/. app/extensions/presentations/
rm -rf app/extensions/presentations/.git
```

The route path in `routes.ts` is `extensions/presentations/present.tsx`
(app-relative), so the folder **must** be named `presentations`.

### 2. Install the dependency

```sh
bun add reveal.js        # or: npm install reveal.js
```

### 3. Wire the three registries

**`app/extensions/index.ts`** (client registry):

```ts
import { presentationsExtension } from "./presentations";

export const extensions: LoicaExtension[] = [
  presentationsExtension,
];
```

**`app/extensions/index.server.ts`** (server registry — add to the
`builtinExtensions` array):

```ts
import { presentationsServerExtension } from "./presentations/index.server";

const builtinExtensions: LoicaExtension[] = [
  presentationsServerExtension,
];
```

**`app/extensions/routes.ts`** (route aggregator):

```ts
import { presentationsRoutes } from "./presentations/routes";

export const extensionRoutes: RouteConfigEntry[] = [
  ...presentationsRoutes,
];
```

### 4. Build & run

```sh
bun run typecheck      # should pass
bun run build && bun run start
# or in dev: bun run dev:all
```

### 5. Enable

The extension is **available** once it's in `index.ts`, and **enabled by
default** until an admin saves an explicit extension list. Toggle it under
**Admin → Extensions**.

---

## Usage

1. New menu → **Presentation** → a starter deck is created (`type: presentation`).
2. Edit slides in markdown: `---` splits horizontal slides, `----` makes a
   vertical sub-slide, a `Note:` block adds speaker notes, and a
   `<!-- .slide: data-… -->` comment sets per-slide attributes.
3. Click **Present** (banner or ⋯ menu) to open the deck. `F` fullscreen,
   `S` speaker notes, `Esc` overview.
4. ⋯ menu → **PDF** for a slide-shaped export.

Frontmatter controls the look:

```yaml
---
type: presentation
theme: loica       # loica · white · black · league · beige · sky · night · serif · simple · solarized · moon · dracula · blood
transition: slide  # none · fade · convex · concave · zoom
slideNumber: c/t   # show "current/total"
---
```

> **Reminder:** none of this activates unless the editor preserves the YAML
> frontmatter above. See **Known incompatibility** at the top.
