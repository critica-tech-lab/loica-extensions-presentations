import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ProseMirrorEditor } from "~/components/ProseMirrorEditor";
import { PMToolbar } from "~/components/PMToolbar";
import type { EditorApi } from "~/lib/DocumentContext";
import type { PMActiveState } from "~/components/editor/types";
import type { ExtensionEditorViewProps } from "~/extensions/types";
import { parseFrontmatter } from "~/extensions/sdk";
import { buildSlides, themeFor, type Theme } from "./slides";
import { publishSlideMarkdown, clearSlideMarkdown } from "./slideStore";
import { rawMarkdownTokensPlugin } from "./raw-markdown-tokens";
import slidesCssUrl from "./slides.css?url";

const EDITOR_PLUGINS = [rawMarkdownTokensPlugin];

// Slide separators in the editor: render the `---` <hr> as a labeled, dashed
// slide break (numbered via a CSS counter) so the doc reads as a deck.
const SLIDE_EDITOR_CSS = `
.loica-slide-editor .ProseMirror { counter-reset: loica-slide 1; }
.loica-slide-editor .ProseMirror hr {
  counter-increment: loica-slide;
  border: none;
  border-top: 2px dashed var(--border, #d4d4d8);
  background: none;
  height: 0;
  margin: 2.6em 0;
  overflow: visible;
  position: relative;
}
.loica-slide-editor .ProseMirror hr::after {
  content: "◆ Slide " counter(loica-slide);
  position: absolute;
  top: -0.82em;
  left: 50%;
  transform: translateX(-50%);
  padding: 0.12em 0.75em;
  background: var(--bg, #fff);
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 999px;
  font-size: 0.64rem;
  font-weight: 600;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  color: var(--muted, #9a9a9a);
  white-space: nowrap;
}
.loica-slide-editor .ProseMirror hr.ProseMirror-selectednode {
  outline: none;
  border-top-color: var(--accent, #AF3029);
}
/* Raw markdown token widgets (raw-markdown-tokens.ts). List markers switch to
   our injected "-"/"1." widget instead of the browser's native ::marker, so
   they don't double up. */
.loica-slide-editor .ProseMirror ul,
.loica-slide-editor .ProseMirror ol {
  list-style: none;
  padding-left: 1.2em;
}
.loica-slide-editor .pm-raw-token {
  opacity: 0.38;
  font-family: var(--font-mono, ui-monospace, monospace);
  user-select: none;
}`;

/**
 * Presentation editing surface: the standard ProseMirror toolbar + collaborative
 * editor on the left, a live slide preview on the right. No CodeMirror — the doc
 * stays PM/markdown-canonical; the preview re-renders the editor's markdown (via
 * getMarkdown) through the same renderer as Present mode and the PDF.
 */
export function PresentationEditorImpl({
  initialContent,
  onChange,
  onReady,
  readOnly,
  docId,
  wsUrl,
  wsParams,
  userInfo,
  currentUserId,
  onConnectionStatus,
  onPresenceChange,
}: ExtensionEditorViewProps) {
  const apiRef = useRef<EditorApi | null>(null);
  const [markdown, setMarkdown] = useState(initialContent ?? "");
  const [activeState, setActiveState] = useState<PMActiveState | null>(null);

  // Inject the slide stylesheet once so preview cards match the real deck.
  useEffect(() => {
    const id = "loica-slides-css";
    if (document.getElementById(id)) {
      return;
    }

    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = slidesCssUrl;
    document.head.appendChild(link);
  }, []);

  // The live markdown may arrive without frontmatter; fall back to the initial one.
  const fm = parseFrontmatter(markdown) ?? parseFrontmatter(initialContent ?? "");
  const theme = themeFor(fm?.theme);

  // Style the editor's slide separators (`---` → <hr>) as labeled slide breaks
  // so the markdown reads as a deck, not a flat doc.
  useEffect(() => {
    const id = "loica-slide-editor-style";
    if (document.getElementById(id)) return;
    const style = document.createElement("style");
    style.id = id;
    style.textContent = SLIDE_EDITOR_CSS;
    document.head.appendChild(style);
  }, []);

  const refresh = useCallback(() => {
    const md = apiRef.current?.getMarkdown?.();
    if (typeof md === "string") {
      setMarkdown(md);
      // Publish the live markdown so the "Present · N slides" banner (a separate
      // host-rendered component) can count slides from real content instead of
      // the host's empty `document.content`.
      if (docId) publishSlideMarkdown(docId, md);
    }
  }, [docId]);

  // Forget this doc's published markdown when the editor unmounts.
  useEffect(() => () => { if (docId) clearSlideMarkdown(docId); }, [docId]);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      {!readOnly && (
        <PMToolbar activeState={activeState} editorApiRef={apiRef} canEdit />
      )}
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        <SlidePreview markdown={markdown} theme={theme} />
        <div className="loica-slide-editor" style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <ProseMirrorEditor
            docId={docId ?? ""}
            wsUrl={wsUrl ?? ""}
            wsParams={wsParams}
            userInfo={userInfo ?? { name: "?", color: "#888888" }}
            currentUserId={currentUserId}
            readOnly={readOnly}
            autoFocus={!readOnly}
            editorPlugins={EDITOR_PLUGINS}
            onReady={(api) => {
              apiRef.current = api;
              onReady?.();
              refresh();
            }}
            onChange={() => {
              onChange(apiRef.current?.getMarkdown?.() ?? "");
              refresh();
            }}
            onStateChange={setActiveState}
            onConnectionStatus={onConnectionStatus}
            onPresenceChange={onPresenceChange}
          />
        </div>
      </div>
    </div>
  );
}

// ─── Live slide preview ───────────────────────────────────────────────────────

const PANEL_WIDTH = 340;
const PANEL_PADDING = 16;
const STAGE_WIDTH = 960;
const STAGE_HEIGHT = 540;
const CARD_WIDTH = PANEL_WIDTH - PANEL_PADDING * 2;
const CARD_SCALE = CARD_WIDTH / STAGE_WIDTH;

function SlidePreview({ markdown, theme }: { markdown: string; theme: Theme }) {
  const slides = useMemo(() => buildSlides(markdown, theme), [markdown, theme]);

  return (
    <div
      style={{
        width: PANEL_WIDTH,
        flexShrink: 0,
        overflowY: "auto",
        background: "var(--nc-bg-2, #f6f8fa)",
        borderRight: "1px solid var(--border, #e5e7eb)",
        padding: PANEL_PADDING,
      }}
    >
      <div style={{ fontSize: 11, opacity: 0.5, marginBottom: 10, textTransform: "uppercase", letterSpacing: "0.05em" }}>
        {slides.length} slide{slides.length === 1 ? "" : "s"}
      </div>
      {slides.map((slide, i) => (
        <SlideCard key={i} number={i + 1} html={slide.html} />
      ))}
    </div>
  );
}

/** A full-size slide scaled down; warns when its content doesn't fit. */
function SlideCard({ number, html }: { number: number; html: string }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);

  const measure = useCallback(() => {
    const slide = stageRef.current?.firstElementChild;
    if (!slide) {
      return;
    }

    setOverflows(slide.scrollHeight > slide.clientHeight || slide.scrollWidth > slide.clientWidth);
  }, []);

  useLayoutEffect(measure, [html, measure]);

  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, marginBottom: 2 }}>
        <span style={{ opacity: 0.4 }}>{number}</span>
        {overflows && <span style={{ color: "#AF3029" }}>no cabe</span>}
      </div>
      <div
        style={{
          width: CARD_WIDTH,
          height: STAGE_HEIGHT * CARD_SCALE,
          overflow: "hidden",
          borderRadius: 4,
          outline: `1px solid ${overflows ? "#AF3029" : "var(--border, #e5e7eb)"}`,
        }}
      >
        {/* Images change the size after they load, so measure again then. */}
        <div
          ref={stageRef}
          onLoadCapture={measure}
          style={{ width: STAGE_WIDTH, transform: `scale(${CARD_SCALE})`, transformOrigin: "top left" }}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    </div>
  );
}
