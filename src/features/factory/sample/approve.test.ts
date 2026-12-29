/** The sample answers an approval as the factory does: the book and the board both change. */
import { beforeEach, afterEach, expect, it } from "vitest";
import type { DesignBook } from "@/platform/ipc";
import { setNow } from "../shared/format";
import { approveDesigns } from "./approve";
import { sampleClient } from "./client";
import type { Scene } from "./current";
import { page, frame } from "./design";
import { at } from "./people";
import { designScenes } from "./scenes/design";
import { currentScene, setScene } from "./scene";

beforeEach(() => {
  setNow(at("14:03"));
  setScene(designScenes.DesignNext!());
});
afterEach(() => {
  setScene(null);
  setNow(null);
});

const book = () => currentScene()!.design!;
const pageOf = (id: string) => book().pages.find((p) => p.id === id)!;
const cardOf = (id: number | null) => currentScene()!.factory!.cards.find((c) => c.id === id);

it("makes one story of a feature, and says what was left out of it", async () => {
  const { stories, leftOut, kept } = await sampleClient.designApprove({ groups: ["guests"] });
  expect(kept).toBe(false);
  expect(stories).toHaveLength(1);
  const [story] = stories;
  expect(story).toMatchObject({ title: "For guests", designs: ["pay-place"] });
  expect(leftOut.map((l) => [l.page, l.why])).toEqual([
    ["email", "approved"],
    ["checkout-tip", "noDrawing"],
  ]);
  expect(pageOf("pay-place")).toMatchObject({
    standing: "task",
    task: { number: story!.number },
    approval: {
      id: story!.approval,
      story: story!.number,
      kept: false,
      by: "You",
      atMs: at("14:03"),
      pickedUp: null,
      canTakeBack: true,
    },
  });
  expect(cardOf(story!.number)).toMatchObject({ kind: "story", state: "planned", designs: { built: 0, total: 1 } });
  expect((await sampleClient.task(story!.number!)).story!.designs[0]).toMatchObject({
    page: "pay-place",
    picture: "pay-place/checkout-b/usual",
  });
});

it("gives back the standing the design had, takes the card away and says how to approve it again", async () => {
  const { stories } = await sampleClient.designApprove({ pages: ["pay-place"] });
  const [story] = stories;
  expect(story!.title).toBe("Where Pay goes");
  const { again } = await sampleClient.designTakeBack(story!.approval);
  expect(pageOf("pay-place")).toMatchObject({ standing: "chosen", task: null, approval: null });
  expect(cardOf(story!.number)).toBeUndefined();
  expect((await sampleClient.designApprove(again)).stories[0]).toMatchObject({
    title: "Where Pay goes",
    designs: ["pay-place"],
  });
});

it("refuses to take back what a Builder has", async () => {
  const { stories } = await sampleClient.designApprove({ pages: ["pay-place"] });
  const { number, approval } = stories[0]!;
  const scene = currentScene()!;
  const cards = scene.factory!.cards.map((c) => (c.id === number ? { ...c, state: "building" as const } : c));
  scene.factory = { ...scene.factory!, cards };
  await expect(sampleClient.designTakeBack(approval)).rejects.toThrow(`Work has begun on #${number}.`);
  expect(pageOf("pay-place").standing).toBe("task");
});

it("keeps the approval while there is no factory", async () => {
  setScene({ ...designScenes.DesignNext!(), factory: null });
  const { stories, kept } = await sampleClient.designApprove({ pages: ["pay-place"] });
  expect(kept).toBe(true);
  expect(stories[0]!.number).toBeNull();
  expect(pageOf("pay-place")).toMatchObject({ standing: "task", task: null, approval: { kept: true, story: null } });
  await sampleClient.designTakeBack(stories[0]!.approval);
  expect(pageOf("pay-place").standing).toBe("chosen");
});

it("takes a choice while there is no factory", async () => {
  setScene({ ...designScenes.DesignNext!(), factory: null });
  await sampleClient.designChoose("staff-view", "B", "Larger times.");
  expect(pageOf("staff-view")).toMatchObject({ choice: { state: "chosen", chosen: "B", note: "Larger times." } });
  expect(book().comments.at(-1)).toMatchObject({ page: "staff-view", messages: [{ text: "Larger times." }] });
  await sampleClient.designChoose("staff-view", "A", null);
  expect(pageOf("staff-view").choice!.chosen).toBe("A");
  await expect(sampleClient.designChoose("staff-view", "D", null)).rejects.toThrow("There is no design D here");
});

it("makes nothing new for the same request, and refuses with the first reason or without a tick", () => {
  const scene = currentScene() as Scene & { design: DesignBook };
  const request = { id: "press-1", approve: { pages: ["pay-place"] } };
  const first = approveDesigns(scene, request);
  const count = scene.factory!.cards.length;
  expect(approveDesigns(scene, request)).toEqual(first);
  expect(scene.factory!.cards).toHaveLength(count);
  const ask = (approve: { pages: string[]; leaveOut?: string[] }) => () => approveDesigns(scene, { id: "x", approve });
  expect(ask({ pages: ["staff-view"] })).toThrow("Choose an option first.");
  setScene(designScenes.DesignNext!());
  const fresh = currentScene() as Scene & { design: DesignBook };
  expect(() => approveDesigns(fresh, { id: "y", approve: { pages: ["pay-place"], leaveOut: ["pay-place"] } })).toThrow(
    "Tick at least one design.",
  );
});

it("divides a big feature by its parts, each after the one before", async () => {
  const scene = currentScene()!;
  const ids = Array.from({ length: 13 }, (_, i) => `look-${i}`);
  scene.design = {
    ...book(),
    groups: [
      {
        id: "look",
        title: "New look",
        story: "As a guest, I want one place.",
        parts: [
          { id: "find", title: "Finding us" },
          { id: "book", title: "Booking" },
        ],
      },
    ],
    pages: ids.map((id, place) => page(id, id, { group: "look", place, part: place < 10 ? "find" : "book" })),
    frames: ids.map((id) => frame("one", id, id, [0, 0, 100, 100], "<p>One</p>")),
  };
  const { stories } = await sampleClient.designApprove({ groups: ["look"] });
  const story = stories[0]!.number!;
  expect(cardOf(story)).toMatchObject({ parts: { total: 2 }, designs: { total: 13 }, checksTotal: 0 });
  expect(cardOf(story + 2)).toMatchObject({ title: "Booking", partOf: story, after: [story + 1] });
  expect(pageOf("look-12")).toMatchObject({ task: { number: story + 2 }, approval: { story } });
  expect((await sampleClient.task(story)).goal).toBe("As a guest, I want one place.");
});

it("writes the sentence of a feature, and removes it", async () => {
  await sampleClient.designStory("guests", " As a guest, I want to pay. ");
  expect(book().groups[0]).toMatchObject({ id: "guests", story: "As a guest, I want to pay." });
  await sampleClient.designStory("guests", "");
  expect(book().groups[0]!.story).toBeNull();
});
