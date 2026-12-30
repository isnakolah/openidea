/**
 * Which columns a narrow table gives up: Limits, the team, where they work, and Access given. The rules name their
 * column, so that a drawing of the page, which leaves hidden cells out, shows the same ones.
 */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

/** Gives the box whose width the rules read exactly this one. */
const setWidth = (table: Locator, width: number) =>
  table.evaluate((el, to) => {
    let box = el.parentElement!;
    while (getComputedStyle(box).containerType === "normal") box = box.parentElement!;
    Object.assign(box.style, { boxSizing: "content-box", flex: "none", width: `${to}px`, maxWidth: "none" });
  }, width);

/** The columns that are shown, in the head and in the rows, and where every shown cell stands. */
const shown = (table: Locator) =>
  table.evaluate((el) => {
    const of = (role: string) =>
      [...el.querySelectorAll<HTMLElement>(`[role=${role}]`)].filter((c) => getComputedStyle(c).display !== "none");
    const names = (cells: HTMLElement[]) => [...new Set(cells.map((c) => c.dataset.col))];
    const [head, cells] = [of("columnheader"), of("cell")];
    const places = [...head, ...cells].map((c) => {
      const { x, y, width, height } = c.getBoundingClientRect();
      return [c.dataset.col, ...[x, y, width, height].map(Math.round)];
    });
    return { head: names(head), cells: names(cells), places };
  });

/** What the capture of the design book does with cells that are not shown. */
const leaveOutHidden = (table: Locator) =>
  table.evaluate((el) => {
    const all = [...el.querySelectorAll("[role=columnheader], [role=cell]")];
    for (const cell of all.filter((c) => getComputedStyle(c).display === "none")) cell.remove();
  });

const LIMITS = ["name", "use", "used", "ide", "project", "reserved", "peak", "limit"];
const TEAM = ["role", "count", "model", "effort", "fallback", "work"];
const PLACES = ["name", "builders", "testers", "build", "tests", "now"];
const GRANTS = ["task", "what", "given", "used", "state"];

/** Without `inRows` the rows have the columns of the head; else what has no head stands under its row. */
const CASES: { scene: string; table: string; width: number; all: string[]; gone: string[]; inRows?: string[] }[] = [
  ...["FactoryLimits", "FactoryLimitsEdit"].flatMap((scene) =>
    [
      { width: 720, gone: [] },
      { width: 680, gone: ["reserved", "peak"] },
      { width: 500, gone: ["reserved", "peak", "ide", "project"] },
      { width: 390, gone: ["reserved", "peak", "ide", "project", "use"] },
    ].map((at) => ({ scene, table: "What is in use", all: LIMITS, ...at })),
  ),
  ...["FactoryTeam", "FactoryTeamEdit"].flatMap((scene) => [
    { scene, table: "Team", width: 600, all: TEAM, gone: [] },
    { scene, table: "Team", width: 540, all: TEAM, gone: ["fallback", "work"], inRows: TEAM.slice(0, -1) },
  ]),
  ...[
    { width: 660, gone: [] },
    { width: 620, gone: ["build", "tests"], inRows: PLACES },
  ].map((at) => ({ scene: "ReposTeam", table: "Builders and Testers of each repository", all: PLACES, ...at })),
  ...[
    { width: 660, gone: [] },
    { width: 620, gone: ["used"], inRows: GRANTS },
    { width: 460, gone: ["used", "given"], inRows: GRANTS },
  ].map((at) => ({ scene: "FactoryAccess", table: "Access given", all: GRANTS, ...at })),
];

for (const { scene, table: name, width, all, gone, inRows } of CASES)
  test(`${scene}: "${name}" at ${width} px gives up ${gone.join(", ") || "nothing"}`, async ({ page }) => {
    const done = await open(page, scene);
    const table = page.getByRole("table", { name, exact: true });
    await setWidth(table, width);
    const head = all.filter((col) => !gone.includes(col));
    const before = await shown(table);
    expect(before.head).toEqual(head);
    expect(before.cells).toEqual(inRows ?? head);
    if (scene === "FactoryLimitsEdit")
      await expect(table.getByRole("textbox", { name: "Limit of memory, in GB" })).toBeVisible();

    await leaveOutHidden(table);
    expect(await shown(table)).toEqual(before);
    done();
  });
