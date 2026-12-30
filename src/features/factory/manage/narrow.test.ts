/** At 900 px and beside the Lead a page has little room: its words wrap or move, and are never cut to a letter. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (file: string) =>
  readFileSync(`src/features/factory/manage/${file}`, "utf8").replace(/\/\*[^]*?\*\//g, "");

/** What `selector` is given in `css`, outside and inside its container queries. */
const rulesOf = (css: string, selector: string) =>
  [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) => selectors!.split(",").some((s) => s.trim() === selector))
    .map(([, , body]) => body!);
const given = (file: string, selector: string) => {
  const found = rulesOf(read(file), selector);
  expect(found, `${selector} in ${file}`).not.toEqual([]);
  return found.join("\n");
};

describe("words that are read whole", () => {
  it.each([
    ["FactoryView.module.css", ".fact"],
    ["health/rules.module.css", ".fact"],
    ["health/rules.module.css", ".line h4 > button"],
    ["health/rules.module.css", ".times > li > span:first-child"],
    ["health/spend.module.css", ".spend > div > span"],
    ["health/row.module.css", ".fold"],
    ["Health.module.css", ".tiles dt > span"],
    ["Health.module.css", ".note"],
    ["TeamPage.module.css", ".part h2"],
    ["TeamPage.module.css", ".shown"],
    ["TeamPage.module.css", ".note"],
    ["Usage.module.css", ".part h2"],
    ["records.module.css", ".bar > span"],
    ["records.module.css", ".part h2"],
    ["records.module.css", ".line > .words"],
    ["records.module.css", ".what"],
    ["records.module.css", ".question .about"],
    ["Usage.module.css", ".place > span"],
    ["Usage.module.css", ".whole b"],
    ["Usage.module.css", ".task"],
    ["Usage.module.css", ".text"],
    ["LimitsTable.module.css", ".name > span:first-child"],
    ["LimitsTable.module.css", ".note"],
  ])("%s %s wraps", (file, selector) => {
    const body = given(file, selector);
    expect(body).not.toMatch(/text-overflow: ellipsis/);
    expect(body).not.toMatch(/white-space: nowrap/);
  });

  it("what was given for one attempt, and the model of a look-back", () => {
    for (const col of ["what", "given", "used"])
      expect(given("TeamPage.module.css", `.grants [role="cell"][data-col="${col}"]`)).toMatch(/white-space: normal/);
    expect(given("health/rules.module.css", ".models > div > span:nth-child(2)")).toMatch(/white-space: normal/);
  });
});

describe("the head of a page and of its parts", () => {
  it.each([
    ["FactoryView.module.css", ".head", ".actions"],
    ["health/rules.module.css", ".head", ".headActions"],
  ])("%s keeps its buttons whole, and its fact goes under them", (file, head, actions) => {
    expect(given(file, head)).toMatch(/flex-wrap: wrap/);
    expect(given(file, `${actions} > button`)).toMatch(/flex: none/);
    expect(given(file, `.fact:has(+ ${actions}:not(:empty))`)).toMatch(/flex-basis: 100%/);
  });

  it("the button over a table is never squeezed", () => {
    expect(given("records.module.css", ".bar > button")).toMatch(/flex: none/);
  });
});

it("puts the words of a rule on a line of their own where its name leaves them a letter", () => {
  const narrow = read("health/rules.module.css").split("@container factory-page (max-width: 640px)")[1]!;
  expect(rulesOf(narrow, ".line")[0]).toMatch(/flex-wrap: wrap/);
  expect(rulesOf(narrow, ".start")[0]).toMatch(/order: 1/);
});

it("asks for a width only where two wordings are side by side: in a column it would be a height", () => {
  const css = read("health/rules.module.css");
  expect(rulesOf(css, ".words").join()).not.toMatch(/flex(-basis)?:/);
  expect(rulesOf(css, ".two > .words").join()).toMatch(/flex: 1 1 250px/);
});

it("tells unsaved from waiting in the narrow list of sections: a ring and a dot", () => {
  const narrow = read("FactoryView.module.css").split("@container factory-view (max-width: 700px)")[1]!;
  expect(rulesOf(narrow, ".unsaved")[0]).toMatch(/border: 1.5px solid[^]*background: none/);
  expect(rulesOf(narrow, ".count")[0]).toMatch(/background: var\(--dot\)/);
  expect(rulesOf(narrow, ".waits")[0]).toMatch(/--dot: var\(--warning\)/);
});

it("puts what a source gives under its name where the column has no room", () => {
  const css = read("records.module.css");
  expect(given("records.module.css", '.sources [role="cell"][data-col="reads"]')).toMatch(/grid-row: 2/);
  expect(rulesOf(css, '.sources [role="columnheader"][data-col="reads"]').join()).toMatch(/display: none/);
});
