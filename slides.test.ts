import { expect, test } from "bun:test";
import { splitSlides } from "./slides";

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
