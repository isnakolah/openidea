/** The page "Parts": each component of the design system in its variants. */
import { partFrames, type PartFrame } from "../parts/list.ts";
import { expect, FLOATING, USUAL, WINDOW, type Screen } from "./screen.ts";

export const partScreens: Screen[] = partFrames.map((frame: PartFrame): Screen => ({
  id: `parts/${frame.id}`,
  group: "parts",
  page: "Parts",
  title: frame.title,
  size: WINDOW,
  part: frame.floats ? FLOATING : "#part",
  component: `src/ui/${frame.file}`,
  covers: [`file:src/ui/${frame.file}`],
  async open(page) {
    await page.goto(`/capture/parts/index.html?part=${frame.id}`);
    await expect(page.locator("#part")).toBeAttached();
    if (frame.id === "select-list") await page.getByRole("button", { name: "Period" }).click();
    await expect(page.locator(frame.floats ? FLOATING : "#part > *").last()).toBeVisible();
  },
  states: [USUAL],
}));
