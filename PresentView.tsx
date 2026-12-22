import { useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router";
import { parseFrontmatter } from "~/extensions/sdk";
import { buildSlides, fitSlide, themeFor, type Theme } from "./slides";

// Loaded via `<link>` injection on mount so they don't bleed into the editor
// route's CSS bundle.
import revealCssUrl from "reveal.js/reveal.css?url";
import slidesCssUrl from "./slides.css?url";

// Fills the letterbox around the 16:9 slide; matches --lp-bg in slides.css.
const BACKGROUNDS: Record<Theme, string> = { light: "#FFFCF0", dark: "#100F0F" };

interface PresentViewProps {
  /** Raw markdown content (with or without frontmatter). */
  content: string;
  /** Where to go when the user exits the presentation (Esc, close, back). */
  exitHref: string;
  /** Document title (shown briefly in the speaker view). */
  title: string;
}

export function PresentView({ content, exitHref, title }: PresentViewProps) {
  const navigate = useNavigate();
  const deckRef = useRef<HTMLDivElement>(null);
  const fm = useMemo(() => parseFrontmatter(content) ?? {}, [content]);
  const showNumber = fm.slideNumber !== "false";

  // Rendered up front: reveal's markdown plugin can race React hydration.
  const slidesHTML = useMemo(() => {
    const theme = themeFor(fm.theme);

    return buildSlides(content, theme)
      .map(({ html, notes }) => {
        const aside = notes ? `<aside class="notes">${notes}</aside>` : "";
        return `<section data-background-color="${BACKGROUNDS[theme]}">${html}${aside}</section>`;
      })
      .join("");
  }, [content, fm]);

  useEffect(() => {
    const prev = document.title;
    document.title = `Presenting: ${title}`;
    return () => { document.title = prev; };
  }, [title]);

  // Inject the stylesheets on mount; remove on unmount so the editor tab
  // doesn't pick them up. Reveal waits for them before initializing.
  const stylesReadyRef = useRef<Promise<unknown> | null>(null);
  useEffect(() => {
    const links: HTMLLinkElement[] = [];

    stylesReadyRef.current = Promise.all(
      [revealCssUrl, slidesCssUrl].map((href) => new Promise((resolve) => {
        const el = document.createElement("link");
        el.rel = "stylesheet";
        el.href = href;
        el.addEventListener("load", resolve, { once: true });
        el.addEventListener("error", resolve, { once: true });
        document.head.appendChild(el);
        links.push(el);
      })),
    );

    return () => {
      for (const el of links) {
        el.remove();
      }
    };
  }, []);

  // In a popup (opened via window.open), Exit closes the window. Otherwise,
  // navigate back to the editor.
  const exit = () => {
    if (typeof window !== "undefined" && window.opener) {
      window.close();
      return;
    }
    navigate(exitHref);
  };

  useEffect(() => {
    if (!deckRef.current) return;
    let revealInstance: { destroy?: () => void } | null = null;
    let cancelled = false;

    (async () => {
      await stylesReadyRef.current;
      if (cancelled || !deckRef.current) return;

      // Reveal.js touches `window` at module evaluation, so import dynamically.
      // Notes plugin enables the speaker-view window (press S during a deck).
      const [{ default: Reveal }, { default: RevealNotes }] = await Promise.all([
        import("reveal.js"),
        import("reveal.js/plugin/notes"),
      ]);
      if (cancelled || !deckRef.current) return;

      const deck = new Reveal(deckRef.current, {
        // Same canvas as slides.css; reveal only scales it to the window.
        width: 960,
        height: 540,
        margin: 0,
        center: false,
        transition: "none",
        controls: false,
        progress: false,
        slideNumber: showNumber ? "c" : false,
        plugins: [RevealNotes],
        hash: true,
        embedded: false,
        keyboard: { 27: () => exit() },
      });

      // Only the slide on screen can be measured: reveal hides the others.
      // Again after fonts and images load, since they change its size.
      const fit = () => {
        const slide = deck.getCurrentSlide()?.querySelector(".lp-slide");
        if (slide) {
          fitSlide(slide);
        }
      };
      deck.on("ready", fit);
      deck.on("slidechanged", fit);
      deckRef.current.addEventListener("load", fit, true);
      void document.fonts.ready.then(fit);

      await deck.initialize();
      revealInstance = deck as unknown as { destroy?: () => void };
    })();

    return () => {
      cancelled = true;
      try { revealInstance?.destroy?.(); } catch { /* ignore */ }
    };
  }, [slidesHTML, showNumber, exitHref, navigate]);

  return (
    <>
      <div className="reveal" ref={deckRef} style={{ position: "fixed", inset: 0, zIndex: 200 }}>
        <div className="slides" dangerouslySetInnerHTML={{ __html: slidesHTML }} />
      </div>
      <button
        type="button"
        onClick={exit}
        title="Exit presentation (Esc)"
        aria-label="Exit presentation"
        style={{
          position: "fixed",
          top: "1rem",
          left: "1rem",
          zIndex: 300,
          padding: "0.4rem 0.75rem",
          fontSize: "0.75rem",
          fontFamily: "var(--font-ui, system-ui)",
          color: "rgba(255,255,255,0.7)",
          background: "rgba(30,30,30,0.6)",
          backdropFilter: "blur(6px)",
          border: "1px solid rgba(255,255,255,0.15)",
          borderRadius: "999px",
          cursor: "pointer",
          transition: "background 140ms ease-out, color 140ms ease-out",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = "rgba(30,30,30,0.9)";
          e.currentTarget.style.color = "rgba(255,255,255,1)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = "rgba(30,30,30,0.6)";
          e.currentTarget.style.color = "rgba(255,255,255,0.7)";
        }}
      >
        ← Exit
      </button>
    </>
  );
}
