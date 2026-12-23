import { afterEach, expect, it } from "vitest";
import { parsePatch } from "../task/patch";
import { workScenes } from "./board";
import { sampleClient } from "./client";
import { changesScenes } from "./scenes/changes";
import { designScenes } from "./scenes/design";
import { currentScene, setScene } from "./scene";
import { besideLead } from "./lead";
import { taskPageScenes } from "./scenes/taskPage";
import { tableForTwo } from "./table";
import { ticketScenes } from "./ticket";

afterEach(() => setScene(null));

it("applies a change of the design to the scene's book", async () => {
  const scene = Object.values(designScenes)
    .map((make) => make())
    .find((s) => s.design?.frames.length)!;
  setScene(scene);
  const frame = scene.design!.frames[0]!;
  const before = scene.factory!.revision;
  const receipt = await sampleClient.act({ type: "designFrameMove", frame: frame.id, x: 7, y: 9 });
  expect(receipt.revision).toBe(before + 1);
  expect(currentScene()!.design!.frames.find((f) => f.id === frame.id)).toMatchObject({ x: 7, y: 9 });
});

it("refuses a change of the design where there is none", async () => {
  setScene({ factory: tableForTwo() });
  await expect(sampleClient.act({ type: "designFrameRemove", frame: "x" })).rejects.toThrow();
});

it("opens the tasks beside the one a scene is about, with the card and the question of the board", async () => {
  setScene(besideLead(taskPageScenes, ["Task"]).Task!());
  const { card, decisions } = await sampleClient.task(50);
  const { factory } = currentScene()!;
  expect(card).toBe(factory!.cards.find((c) => c.id === 50));
  expect(decisions.map((d) => d.question)).toEqual(["Allow a change to a payment rule?"]);
  expect((await sampleClient.task(49)).card.title).toBe("Waiting list");
});

it("asks nothing more about a task that was set aside", async () => {
  setScene(besideLead(taskPageScenes, ["Task"]).Task!());
  const about = () => currentScene()!.factory!.decisions.filter((d) => d.task === 52 && d.state === "waiting");
  expect(about()).toHaveLength(1);
  await sampleClient.act({ type: "setAside", task: 52, reason: "" });
  expect(about()).toEqual([]);
  expect(currentScene()!.factory!.setAside.map((c) => c.id)).toContain(52);
});

it("compares a try with where the work began, or with the try before it", async () => {
  setScene(taskPageScenes.Task!());
  const read = async (against: string | null) => parsePatch(await sampleClient.candidateDiff(52, "B", against));
  const [whole, step] = [await read(null), await read("A")];
  expect(whole.map((f) => [f.added, f.removed])).toEqual([
    [4, 1],
    [15, 0],
    [8, 1],
  ]);
  expect(step.map((f) => [f.path, f.added, f.removed])).toEqual([[whole[0]!.path, 1, 1]]);
  await expect(read("C")).rejects.toThrow();
});

it("says the same about #52 on its card, its page and its pull request", async () => {
  for (const scene of [
    workScenes.Main!(),
    taskPageScenes.Task!(),
    changesScenes.Changes!(),
    ticketScenes.TicketLinked!(),
  ]) {
    const { card, candidates, workspace, goal } = scene.tasks![52]!;
    const onBoard = scene.factory!.cards.find((c) => c.id === 52)!;
    for (const c of [card, onBoard])
      expect(c).toMatchObject({ candidate: "B", checksTotal: 3, checksPassed: 3, size: "small", priority: "high" });
    expect(card.pullRequest).toMatchObject({ id: 8768, source: workspace.branch, pushed: candidates.at(-1)!.commit });
    expect(onBoard.pullRequest).toMatchObject({ source: workspace.branch, pushed: card.pullRequest!.pushed });
    expect(workspace.path).toBe("/dev/orders.worktrees/CRT-733");
    expect(goal).toMatch(/^An order placed when the shop is closed/);
  }
});

it("has a session to watch behind the Builder that does not answer", async () => {
  const { session, state } = taskPageScenes.Stuck!().factory!.members.find((m) => m.name === "Builder-1")!;
  expect(state).toBe("notAnswering");
  expect(session).toBe("sample-builder-1");
});

it("has no file that imports itself through others", () => {
  const texts = import.meta.glob<string>("./**/*.ts", { query: "?raw", import: "default", eager: true });
  const importsOf = (file: string) =>
    [...texts[file]!.matchAll(/^(?:import|export|\}) [^;]*?from "(\.[^"]+)";/gm)]
      .map(
        ([, to]) =>
          `${new URL(to!, `file:///factory/sample/${file.slice(2)}`).pathname.replace("/factory/sample/", "./")}.ts`,
      )
      .filter((to) => to in texts);
  expect(importsOf("./scene.ts")).toContain("./scenes/browser.ts");
  const done = new Set<string>();
  const circles: string[] = [];
  const visit = (file: string, path: readonly string[]) => {
    if (path.includes(file)) circles.push([...path.slice(path.indexOf(file)), file].join(" > "));
    if (path.includes(file) || done.has(file)) return;
    importsOf(file).forEach((to) => visit(to, [...path, file]));
    done.add(file);
  };
  Object.keys(texts).forEach((file) => visit(file, []));
  expect(circles).toEqual([]);
});
