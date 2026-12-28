import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import * as ui from "@/ui";
import { notDrawn, partFrames, type PartFrame } from "./list";
import { Part } from "./parts";

/** A component is exported with a capital first letter and is a function or what `forwardRef` makes. */
const isComponent = ([name, value]: [string, unknown]) =>
  /^[A-Z][a-z]|^T$/.test(name) &&
  (typeof value === "function" || (typeof value === "object" && value !== null && "$$typeof" in value));

it("draws every component of the design system, or says why not", () => {
  const drawn = new Set<string>(partFrames.flatMap((frame) => [...frame.shows]));
  const components = Object.entries(ui)
    .filter(isComponent)
    .map(([name]) => name);
  expect(components.length).toBeGreaterThan(40);
  expect(components.filter((name) => !drawn.has(name) && !notDrawn[name])).toEqual([]);
  expect([...drawn, ...Object.keys(notDrawn)].filter((name) => !(name in ui))).toEqual([]);
  expect([...drawn].filter((name) => notDrawn[name])).toEqual([]);
});

it.each(partFrames.map((frame: PartFrame) => frame.id))("draws %s", (id) => {
  render(<Part id={id as (typeof partFrames)[number]["id"]} />);
  // What floats is drawn at the end of the page and not in the part.
  const frame: PartFrame = partFrames.find((one) => one.id === id)!;
  const part = document.getElementById("part")!;
  expect(part).not.toBeNull();
  if (id === "select-list") return;
  const seen = frame.floats ? document.querySelector("[data-popup], [role=dialog]") : part.firstElementChild;
  expect(seen?.innerHTML).toBeTruthy();
});
