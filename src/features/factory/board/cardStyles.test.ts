/** What stands over what on a card is decided by its styles alone. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync("src/features/factory/board/card.module.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, at, body]) => ({ at: at!.trim(), body: body! }));
const withBody = (body: RegExp) => rules.filter((r) => body.test(r.body)).flatMap((r) => r.at.split(/,\s*/));

it("takes the date of a finished card away while its actions stand in its place", () => {
  const dots = withBody(/opacity: 1;/).filter((at) => at.startsWith(".done"));
  expect(dots).toEqual([".done:hover .more", ".done .more:focus-visible"]);
  expect(withBody(/opacity: 0;/)).toEqual(
    expect.arrayContaining([".done:hover .when", ".done .when:has(+ .more:focus-visible)"]),
  );
});

it("ends the marks of a card in a narrow column before its actions", () => {
  const room = withBody(/padding-right: 26px;/);
  expect(room).toEqual([
    ".card:not(.done):hover > .top:has(.more)",
    ".card:not(.done) > .top:has(.more:focus-visible)",
  ]);
});

it("keeps the words of a paused card as readable as any: it is flat, not faded", () => {
  const still = rules.filter((r) => r.at === ".still").map((r) => r.body);
  expect(still).toHaveLength(1);
  expect(still[0]).not.toMatch(/opacity|color/);
  expect(still[0]).toMatch(/background: none;/);
});
