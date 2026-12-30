/**
 * Which columns the narrow tables of the Factory view give up. The rules name their column, so that a drawing of the page, which leaves hidden cells out, shows the same ones.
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
      [...el.querySelectorAll<HTMLElement>(`[role=${role}][data-col]`)].filter(
        (c) => getComputedStyle(c).display !== "none",
      );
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

const DAYS = ["day", "bar", "spend", "cores", "memory", "disk"];
const OWN = ["task", "files", "lines", "when", "note", "open"];
const DRAFTS = ["files", "lines", "when", "decide", "open"];
const VERSIONS = ["version", "task", "request", "when", "act", "open"];
const LANDED = ["version", "task", "when", "act", "open"];
const SKILLS = ["skill", "about", "users", "lately", "turn", "open"];
const SOURCES = ["source", "reads", "brought", "read", "leave", "again", "open"];

const toSection = (name: string) => (page: Page) =>
  page.getByRole("navigation", { name: "Factory sections" }).getByRole("button", { name }).click();

/** The sources of the scene say nothing about what is read there. */
const withWhatIsRead = (page: Page) =>
  page.evaluate(async () => {
    const path = "/src/features/factory/store.ts";
    const { useFactory } = await import(path);
    const { factory } = useFactory.getState();
    const sources = factory.sources.map((s: object) => ({ ...s, detail: "Tickets and their comments" }));
    useFactory.setState({ factory: { ...factory, sources } });
  });

interface Case {
  scene: string;
  /** From the scene to the table. */
  go?: (page: Page) => Promise<void>;
  table: string;
  width: number;
  all: string[];
  gone: string[];
  inRows?: string[];
}

/** Without `inRows` the rows have the columns of the head; else what has no head stands under its row. */
const CASES: Case[] = [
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
  // Between the two the days stand beside another column.
  ...[
    { width: 760, gone: [] },
    { width: 700, gone: ["disk"] },
    { width: 620, gone: [] },
    { width: 350, gone: ["bar"] },
  ].map((at) => ({ scene: "FactoryLimits", table: "Use by day", all: DAYS, ...at })),
  ...[
    { width: 580, gone: [] },
    { width: 540, gone: ["files", "when"] },
    { width: 420, gone: ["files", "when", "note"] },
  ].map((at) => ({ scene: "ManualEdits", table: "Your edits on a task", all: OWN, ...at })),
  ...[
    { width: 460, gone: [] },
    { width: 420, gone: ["when"] },
  ].map((at) => ({
    scene: "ManualEdits",
    go: (page: Page) => page.getByRole("button", { name: "Leave It", exact: true }).click(),
    table: "Left as drafts",
    all: DRAFTS,
    ...at,
  })),
  ...[
    { width: 580, gone: [] },
    { width: 540, gone: ["request"] },
    { width: 420, gone: ["request", "when"] },
  ].map((at) => ({ scene: "Factory", go: toSection("Versions"), table: "Versions", all: VERSIONS, ...at })),
  // No version here came by a pull request.
  ...[
    { width: 460, gone: [] },
    { width: 420, gone: ["when"] },
  ].map((at) => ({ scene: "Restore", table: "Versions", all: LANDED, ...at })),
  ...[
    { width: 580, gone: [] },
    { width: 540, gone: ["lately"] },
    { width: 420, gone: ["lately", "about"] },
  ].map((at) => ({ scene: "Factory", go: toSection("Skills"), table: "Skills", all: SKILLS, ...at })),
  ...[
    { width: 580, gone: [] },
    { width: 540, gone: ["brought"] },
    // An empty cell takes no line of its own; with words it stands under the name.
    { width: 420, gone: ["brought", "reads"] },
    {
      width: 430,
      go: withWhatIsRead,
      gone: ["brought", "reads"],
      inRows: SOURCES.filter((col) => col !== "brought"),
    },
  ].map((at) => ({ scene: "FactorySourcesNarrow", table: "Sources", all: SOURCES, ...at })),
];

for (const { scene, go, table: name, width, all, gone, inRows } of CASES)
  test(`${scene}: "${name}" at ${width} px gives up ${gone.join(", ") || "nothing"}`, async ({ page }) => {
    const done = await open(page, scene);
    await go?.(page);
    const table = page.getByRole("table", { name, exact: true });
    if (go === withWhatIsRead) await expect(table.getByText("Tickets and their comments").first()).toBeVisible();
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
