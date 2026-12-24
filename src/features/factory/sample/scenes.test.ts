/** Each sample scene can be reached, and a browser test opens it. */
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { sceneGroups } from "./scene";
import { commitScenes } from "./scenes/commit";
import { onePageScenes, TALKS } from "./scenes/onePage";

const names = sceneGroups.flatMap((group) => Object.keys(group));

it("gives each scene a name of its own", () => {
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
});

it("has a browser test for each scene; add a new one to SCREENS in e2e/factory.spec.ts", () => {
  const specs = readdirSync("e2e")
    .filter((f) => f.endsWith(".spec.ts"))
    .map((f) => readFileSync(`e2e/${f}`, "utf8"))
    .join("\n");
  expect(names.filter((name) => !new RegExp(`\\b${name}\\b`).test(specs))).toEqual([]);
});

it("has every conversation its rows lead to", () => {
  const found = onePageScenes.TicketFollowed!().factory!.tickets!.flatMap((n) => n.work ?? []);
  const inside = found.filter((w) => w.kind === "conversation" && !w.outside).map((w) => w.target);
  expect(inside.length).toBeGreaterThan(0);
  expect(TALKS.map((s) => s.id)).toEqual(expect.arrayContaining(inside));
});

it("hands over as many files as the Committer sorts", () => {
  const { sheet, candidates } = commitScenes.CommitWork!().tasks![52]!;
  expect(sheet!.sorting).toHaveLength(8);
  expect(candidates.at(-1)!.files).toBe(8);
});
