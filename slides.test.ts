import { expect, test } from "bun:test";
import { marked } from "marked";
import { buildSlides, fitSlide, printDocument, splitSlides, themeFor, WEASYPRINT_ARGS } from "./slides";

test("print document: one page per slide, escaped title, no notes", () => {
  const doc = printDocument(buildSlides("# A\n\nhidden\n\n---\n\n# B", "light"), ".x{}", "</title><b>");
  expect(doc).toContain("&lt;/title&gt;");
  expect(doc).toContain("size: 960px 540px");
  expect(doc.match(/class="lp-slide /g)).toHaveLength(2);
  expect(doc).not.toContain("hidden</p>");
});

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

test("Note: keeps text on the following line", () => {
  expect(one("# T\n\nNote:\nsay this").notes).toContain("say this");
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
  expect(one(md).layout).toBe(layout as never);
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

test("print document inlines resolved images and drops the rest", () => {
  const slides = buildSlides("![a](/api/uploads/a.png?x=1&y=2)\n\n![b](http://internal.test/b.png)", "light");
  const resolve = (src: string) => (src === "/api/uploads/a.png?x=1&y=2" ? "data:image/png;base64,AA" : null);
  const doc = printDocument(slides, "", "t", resolve);
  expect(doc).toContain('src="data:image/png;base64,AA"');
  expect(doc).not.toContain("internal.test");
  expect(WEASYPRINT_ARGS).toContain("data");
});

// Loica registers extensions on the global `marked`. Like marked-footnote,
// this one adds a token of its own to every document.
test("is unaffected by extensions on the global marked", () => {
  marked.use({ extensions: [{
    name: "probe",
    level: "block",
    tokenizer() {
      const tokens = this.lexer.tokens as typeof this.lexer.tokens & { probed?: boolean };
      if (!tokens.probed) {
        tokens.probed = true;
        tokens.push({ type: "probe", raw: "" });
      }
      return undefined;
    },
    renderer: () => "",
  }] });
  expect(one("# A").layout).toBe("cover");
});

test("strips author CSS and rel", () => {
  const s = one('<style>body{display:none}</style>\n\n<div style="background:url(http://x.test/a)"><a rel="attachment" href="/etc/hosts">x</a></div>\n\nNote:\n\n<b style="color:red">n</b>');
  expect(s.html + s.notes).not.toMatch(/<style|style=|rel=/);
});

test("text slides are one block, so it can be centered", () => {
  expect(one("## T\n\n- a").html).toMatch(/lp-light"><div><h2>T<\/h2>/);
});

// A stand-in slide whose content is 540px tall only from a given step on.
function fakeSlide(fitsAt: string | null) {
  const classes = new Set<string>();
  return {
    classes,
    classList: { add: (c: string) => classes.add(c), remove: (...c: string[]) => c.forEach((x) => classes.delete(x)) },
    clientHeight: 540,
    clientWidth: 960,
    scrollWidth: 960,
    get scrollHeight() {
      return fitsAt === "" || (fitsAt && classes.has(fitsAt)) ? 540 : 700;
    },
  };
}

test("fitSlide shrinks only as much as needed", () => {
  const fits = fakeSlide("");
  expect(fitSlide(fits as never)).toBe(true);
  expect(fits.classes.size).toBe(0);

  const long = fakeSlide("lp-fit-80");
  expect(fitSlide(long as never)).toBe(true);
  expect([...long.classes]).toEqual(["lp-fit-80"]);
});

test("fitSlide reports a slide that never fits", () => {
  const huge = fakeSlide(null);
  expect(fitSlide(huge as never)).toBe(false);
  expect([...huge.classes]).toEqual(["lp-fit-50"]);
});

test("the PDF shrinks long slides only", () => {
  const list = Array.from({ length: 14 }, (_, i) => `- item ${i}`).join("\n");
  const print = (md: string) => printDocument(buildSlides(md, "light"), "", "t");
  expect(print(`## T\n\n${list}`)).toMatch(/class="lp-slide lp-fit-\d0 /);
  expect(print("## T\n\n- a\n- b")).not.toContain("lp-fit-");
});

test("stacked images beside text are sized by count", () => {
  expect(one("## T\n\n![a](a.png)\n\n![b](b.png)").html).toContain("lp-media lp-media--2");
});

test("slide comments are ignored", () => {
  expect(one('<!-- .slide: data-background="red" -->\n# A').html).not.toContain("red");
  expect(one('<!-- .slide: data-background="red" -->\n# A').layout).toBe("cover");
});

test("maps old theme names", () => {
  expect(themeFor("moon")).toBe("dark");
  expect(themeFor("Dark")).toBe("dark");
  expect(themeFor("loica")).toBe("light");
  expect(themeFor(undefined)).toBe("light");
});

test("splits on --- and ----, without frontmatter", () => {
  const md = "---\ntype: presentation\n---\n\n# A\n\n---\n\n# B\n\n----\n\n# C";
  expect(splitSlides(md)).toEqual(["# A", "# B", "# C"]);
});

test("drops only the leading empty chunk", () => {
  expect(splitSlides("---\n# A\n---\n\n---\n# B")).toEqual(["# A", "", "# B"]);
  expect(splitSlides("")).toEqual([""]);
});

test("ignores separators inside fences", () => {
  expect(splitSlides("```\n~~~\n---\n```")).toHaveLength(1);
});
