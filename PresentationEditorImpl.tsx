import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { marked } from "marked";
import { ProseMirrorEditor } from "~/components/ProseMirrorEditor";
import { PMToolbar } from "~/components/PMToolbar";
import type { EditorApi } from "~/lib/DocumentContext";
import type { PMActiveState } from "~/components/editor/types";
import type { ExtensionEditorViewProps } from "~/extensions/types";
import { splitSlides, parseSlide } from "./PresentView";
import { publishSlideMarkdown, clearSlideMarkdown } from "./slideStore";
import { rawMarkdownTokensPlugin } from "./raw-markdown-tokens";
import slideThemeUrl from "./slide-theme-loica.css?url";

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
 * getMarkdown) through the same splitSlides/marked path as Present mode, themed
 * with the Loica slide CSS so it matches the deck.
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
  onConnectionStatus,
  onPresenceChange,
}: ExtensionEditorViewProps) {
  const apiRef = useRef<EditorApi | null>(null);
  const [markdown, setMarkdown] = useState(initialContent ?? "");
  const [activeState, setActiveState] = useState<PMActiveState | null>(null);

  // Inject the Loica slide theme once so preview cards match the real deck.
  useEffect(() => {
    const id = "loica-slide-theme";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = slideThemeUrl;
    document.head.appendChild(link);
  }, []);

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
        <SlidePreview markdown={markdown} />
        <div className="loica-slide-editor" style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <ProseMirrorEditor
            docId={docId ?? ""}
            wsUrl={wsUrl ?? ""}
            wsParams={wsParams}
            userInfo={userInfo ?? { name: "?", color: "#888888" }}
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

function SlidePreview({ markdown }: { markdown: string }) {
  marked.setOptions({ gfm: true, breaks: false });
  // Flatten vertical sub-slides into a single top-to-bottom thumbnail stack.
  const slides = splitSlides(markdown).flat();

  // Render each slide at full deck size, then scale the whole stage down — this
  // preserves the real slide proportions (headings, spacing, centering) instead
  // of reflowing a shrunk webpage.
  const PANEL = 340;
  const PAD = 16;
  const STAGE_W = 960;
  const STAGE_H = 540; // 16:9
  const cardW = PANEL - PAD * 2;
  const scale = cardW / STAGE_W;

  const sectionRefs = useRef<(HTMLElement | null)[]>([]);

  // Same overflow problem as Present mode (fitSlide in PresentView.tsx): the
  // slide theme's font-size is fixed relative to the full 960x540 stage, so a
  // text-heavy slide can overflow the section before the stage gets scaled
  // down for the thumbnail — it just renders with text spilling past the
  // card's clipped edge instead of resizing. Shrink each slide's font until
  // its content fits, same technique, just measured directly (no live Reveal
  // instance drives these static thumbnails).
  useLayoutEffect(() => {
    const FIT_MIN_SCALE = 0.55;
    const FIT_STEP = 0.05;
    for (const section of sectionRefs.current) {
      if (!section) continue;
      section.style.fontSize = "";
      let s = 1;
      while (section.scrollHeight > STAGE_H && s > FIT_MIN_SCALE) {
        s -= FIT_STEP;
        section.style.fontSize = `${Math.round(s * 100)}%`;
      }
    }
  }, [markdown]);

  return (
    <div
      style={{
        width: PANEL,
        flexShrink: 0,
        overflowY: "auto",
        background: "var(--nc-bg-2, #f6f8fa)",
        borderRight: "1px solid var(--border, #e5e7eb)",
        padding: PAD,
      }}
    >
      <div style={{ fontSize: 11, opacity: 0.5, marginBottom: 10, textTransform: "uppercase", letterSpacing: "0.05em" }}>
        {slides.length} slide{slides.length === 1 ? "" : "s"}
      </div>
      {slides.map((slide, i) => {
        const { body, attrs } = parseSlide(slide);
        const html = marked.parse(body || "&nbsp;") as string;
        // Honour a per-slide data-background color so the thumbnail matches.
        // Matches any quoted value (hex, rgba(), hsl(), gradients) — Present
        // mode and the PDF export already accept any CSS background value,
        // this used to only catch hex/keyword colors.
        const bgMatch = attrs.match(/data-background(?:-color)?\s*=\s*["']([^"']*)["']/);
        const bg = bgMatch ? bgMatch[1] : undefined;
        return (
          <div key={i} style={{ position: "relative", marginBottom: 12 }}>
            <div style={{ position: "absolute", top: 4, left: 6, fontSize: 10, opacity: 0.4, zIndex: 2, color: "#888" }}>
              {i + 1}
            </div>
            {/* Card: fixed thumbnail box that clips the scaled full-size stage. */}
            <div
              style={{
                width: cardW,
                height: cardW * (STAGE_H / STAGE_W),
                overflow: "hidden",
                border: "1px solid var(--border, #e5e7eb)",
                borderRadius: 6,
                background: bg ?? "var(--r-background-color, #FFFCF0)",
              }}
            >
              {/* Stage: full deck dimensions + real font size, scaled down. */}
              <div
                className="reveal"
                style={{
                  width: STAGE_W,
                  height: STAGE_H,
                  transform: `scale(${scale})`,
                  transformOrigin: "top left",
                  ...(bg ? { ["--r-background-color" as string]: bg } : {}),
                }}
              >
                <div
                  className="slides"
                  style={{ width: "100%", height: "100%" }}
                >
                  <section
                    ref={(el) => { sectionRefs.current[i] = el; }}
                    style={{
                      width: "100%",
                      height: "100%",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "center",
                      // Matches slide-theme-loica.css's `.reveal .slides > section
                      // { padding: 1em 0 }` (real Present mode's vertical padding) —
                      // this inline style otherwise overrides that stylesheet rule
                      // entirely, so the thumbnail's heading sat flush against the
                      // top edge instead of matching the real deck's framing.
                      padding: "1em 60px",
                      boxSizing: "border-box",
                    }}
                    dangerouslySetInnerHTML={{ __html: html }}
                  />
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
