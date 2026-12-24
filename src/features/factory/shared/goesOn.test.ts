import { expect, it } from "vitest";
import { goesOn } from "./goesOn";

function box(sizes: Partial<Record<"scrollHeight" | "clientHeight" | "scrollWidth" | "clientWidth", number>>) {
  const el = document.createElement("div");
  for (const [name, value] of Object.entries(sizes)) Object.defineProperty(el, name, { value, configurable: true });
  return el;
}

it("says that more follows below until its end is in view", () => {
  const el = box({ scrollHeight: 300, clientHeight: 200 });
  const off = goesOn(el)!;
  expect(el).toHaveAttribute("data-more-below");
  expect(el).not.toHaveAttribute("data-more-right");
  el.scrollTop = 100;
  el.dispatchEvent(new Event("scroll"));
  expect(el).not.toHaveAttribute("data-more-below");
  off();
  el.scrollTop = 0;
  el.dispatchEvent(new Event("scroll"));
  expect(el).not.toHaveAttribute("data-more-below");
});

it("says that a line goes on to the right, and looks again when what is in it changes", async () => {
  const el = box({ scrollWidth: 100, clientWidth: 100 });
  const off = goesOn(el)!;
  expect(el).not.toHaveAttribute("data-more-right");
  Object.defineProperty(el, "scrollWidth", { value: 400 });
  el.append(document.createElement("code"));
  await Promise.resolve();
  expect(el).toHaveAttribute("data-more-right");
  off();
});
