/** What the specs of the design canvas share: its parts by the names they have on the page. */
import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";

/** Opens a sample screen; the function it returns fails on an uncaught page error. */
export async function openScene(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

/** The large canvas of the Design tool. */
export const sheet = (page: Page) => page.locator("[data-design-canvas=design]");
export const frame = (on: Page | Locator, key: string) => on.locator(`[data-frame=${JSON.stringify(key)}]`);
/** The names of a design: over its lines, or held at the edge. */
export const nameOf = (on: Page | Locator, design: string) => on.locator(`[data-name=${JSON.stringify(design)}]`);
export const band = (on: Page | Locator, key: string) => on.locator(`[data-band=${JSON.stringify(key)}]`);

export const list = (page: Page) => page.getByRole("tree", { name: "Designs" });
export const row = (page: Page, name: RegExp) => list(page).getByRole("treeitem", { name });
export const field = (page: Page) => page.getByRole("textbox", { name: "Find in Designs" });
/** The actions over the chosen frame. */
export const steps = (page: Page) => page.getByRole("toolbar", { name: "This design" });
export const approval = (page: Page) => page.getByRole("dialog", { name: "Approve", exact: true });
/** The canvas in the box has bands with an Approve of their own. */
export const approveInBox = (page: Page) => approval(page).locator("button[type=submit]");

interface Placed {
  key: string;
  design: string;
  x: number;
  y: number;
}
interface Book {
  entries: { kind: string }[];
  pages: unknown[];
  frames: unknown[];
  present: unknown[];
}
/** What the specs use of the factory's modules, all in one: each has its own part of it. */
interface Modules {
  placementNow(): { frames: Placed[]; frameByKey: ReadonlyMap<string, Placed> };
  goesAlong(): boolean;
  loadBook(): Promise<void>;
  openLargeCanvas(place: { at: "spot"; spot: string }, options: { choose: boolean; focus: boolean }): Promise<void>;
  refreshFactory(): Promise<void>;
  follow(target: { type: "everyone" }): void;
  currentScene(): { design: Book; factory: { leadTalk: unknown[] } };
  designTexts: Record<string, string>;
  page(id: string, title: string, over: object): unknown;
  frame(name: string, page: string, title: string, box: number[], html: string): unknown;
  designerOn(spot: string): unknown;
  asksStaffView(): unknown;
}
type Load = (path: string) => Promise<Modules>;
/** Runs in the page with the factory's own modules, as `src/features/factory/<path>`. */
export const inFactory = <T, A>(page: Page, run: (load: Load, arg: A) => Promise<T>, arg: A): Promise<T> =>
  page.evaluate(
    ({ source, arg: given }) => {
      const load: Load = (path) => import(/* @vite-ignore */ `/src/features/factory/${path}`);
      return new Function("load", "arg", `return (${source})(load, arg)`)(load, given);
    },
    { source: run.toString(), arg },
  );

/** Adds a design to the sample's book, first in its feature, and puts the Designer on a frame when one is named. */
export const addDesign = (page: Page, added: { id: string; title: string; group: string; designerOn?: string }) =>
  inFactory(
    page,
    async (load, { id, title, group, designerOn }) => {
      const { currentScene } = await load("sample/current.ts");
      const sample = await load("sample/design.ts");
      const scene = currentScene();
      const { pages, frames, present } = scene.design;
      const html = Object.values(sample.designTexts)[0]!;
      scene.design = {
        ...scene.design,
        pages: [sample.page(id, title, { group, place: -1 }), ...pages],
        frames: [...frames, sample.frame("new", id, title, [0, 0, 375, 480], html)],
        present: designerOn ? [(await load("sample/designCanvas.ts")).designerOn(designerOn)] : present,
      };
      await (await load("design/state.ts")).loadBook();
    },
    added,
  );

/** Goes to a frame and chooses it, as a link to it does. */
export async function goTo(page: Page, spot: string) {
  await inFactory(
    page,
    async (load, at) =>
      (await load("design/canvasApi.ts")).openLargeCanvas({ at: "spot", spot: at }, { choose: true, focus: true }),
    spot,
  );
  await expect(frame(sheet(page), spot)).toHaveAttribute("aria-pressed", "true");
  await expect(frame(sheet(page), spot)).toBeInViewport();
}

/** The box of a locator, which has to be in the page. */
export async function boxOf(of: Locator) {
  const box = await of.boundingBox();
  expect(box, String(of)).not.toBeNull();
  return box!;
}
