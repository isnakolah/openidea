/** Each sample scene can be reached, and a browser test opens it. */
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { landsByPullRequest } from "../board/model";
import { sceneGroups } from "./scene";
import { activityScenes } from "./scenes/activity";
import { commitScenes } from "./scenes/commit";
import { onePageScenes, TALKS } from "./scenes/onePage";
import { taskPageScenes } from "./scenes/taskPage";
import { tableForTwo } from "./table";
import { ticketScenes } from "./ticket";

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

it("lands by pull request wherever a task has one or waits for one, also on the page of a single task", () => {
  const groups = { ...taskPageScenes, ...onePageScenes, ...commitScenes, ...activityScenes, ...ticketScenes };
  const merges = Object.entries(groups).flatMap(([name, scene]) => {
    const { factory } = scene();
    return factory && !landsByPullRequest(factory) ? [name] : [];
  });
  expect(merges).toEqual([]);
  expect(landsByPullRequest(tableForTwo())).toBe(false);
});

it("hands over as many files as the Committer sorts", () => {
  const { sheet, candidates } = commitScenes.CommitWork!().tasks![52]!;
  expect(sheet!.sorting).toHaveLength(8);
  expect(candidates.at(-1)!.files).toBe(8);
});
