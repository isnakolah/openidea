import { describe, expect, it } from "vitest";
import { middleOf, pictureBox, placeOf, toPicture, toRequest, toStage, type DraftPin } from "./pins";

const draft = (over: Partial<DraftPin>): DraftPin => ({
  id: "1",
  place: { x: 0.25, y: 0.5 },
  target: null,
  text: "Lower",
  momentMs: 12_000,
  version: 3,
  surface: "clip",
  still: null,
  ...over,
});

describe("pins between the stage and the picture", () => {
  // A 16:9 picture in a square stage has bars above and below.
  const box = pictureBox({ width: 800, height: 800 }, { width: 1280, height: 720 });

  it("finds the picture in the middle of its stage", () => {
    expect(box).toEqual({ x: 0, y: 175, width: 800, height: 450 });
    expect(pictureBox({ width: 900, height: 450 }, { width: 100, height: 100 })).toEqual({
      x: 225,
      y: 0,
      width: 450,
      height: 450,
    });
    expect(pictureBox({ width: 300, height: 200 }, { width: 0, height: 0 })).toEqual({
      x: 0,
      y: 0,
      width: 300,
      height: 200,
    });
  });

  it("maps a click to the same part of the picture at any size, and back", () => {
    const place = toPicture({ x: 200, y: 400 }, box)!;
    expect(place).toEqual({ x: 0.25, y: 0.5 });
    expect(toStage(place, box)).toEqual({ x: 200, y: 400 });
    expect(toStage(place, pictureBox({ width: 1600, height: 900 }, { width: 1280, height: 720 }))).toEqual({
      x: 400,
      y: 450,
    });
  });

  it("takes nothing beside the picture", () => {
    expect(toPicture({ x: 200, y: 100 }, box)).toBeNull();
    expect(placeOf({ x: 200, y: 700 }, { x: 200, y: 400 }, box)).toBeNull();
  });

  it("tells a shaky click from an area, drawn in any direction and cut to the picture", () => {
    expect(placeOf({ x: 200, y: 400 }, { x: 203, y: 398 }, box)).toEqual({ x: 0.25, y: 0.5 });
    expect(placeOf({ x: 400, y: 400 }, { x: 200, y: 0 }, box)).toEqual({ x: 0.25, y: 0, width: 0.25, height: 0.5 });
  });

  it("sends an area as its middle, with its size in words", () => {
    const place = { x: 0.25, y: 0, width: 0.25, height: 0.5 };
    expect(middleOf(place)).toEqual({ x: 0.375, y: 0.25 });
    const [point, area] = toRequest([draft({ text: " Lower " }), draft({ place, target: "Floor" })]);
    expect(point).toMatchObject({
      text: "Lower",
      pin: { x: 0.25, y: 0.5, target: null, version: 3, momentMs: 12_000, state: "open" },
    });
    expect(area!.pin).toMatchObject({
      x: 0.375,
      y: 0.25,
      target: "Floor, area 25% by 50% of the picture from 25%, 0%",
    });
  });
});
