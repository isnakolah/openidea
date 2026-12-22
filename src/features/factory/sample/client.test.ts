import { afterEach, expect, it } from "vitest";
import { sampleClient } from "./client";
import { designScenes } from "./scenes/design";
import { currentScene, setScene } from "./scene";
import { tableForTwo } from "./table";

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
