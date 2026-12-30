/**
 * Screens nobody writes down: tool windows, pages of Settings and the factory's scenes come from what the running
 * app has registered. A new one is on the shelf without a line of code.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Locator, Page } from "@playwright/test";
import { isRepeated, type LeftOut, type Registry } from "../complete.ts";
import { expect, act, idOf, openWorkbench, USUAL, WINDOW, wordsOf, type Screen } from "./screen.ts";

function toolWindows(registry: Registry): Screen[] {
  return registry.toolWindows.map(({ id, title }): Screen => ({
    id: `tool-windows/${idOf(id)}`,
    group: "tools",
    page: "Tool windows",
    title,
    size: WINDOW,
    part: `[data-toolwindow=${JSON.stringify(id)}]`,
    covers: [`toolWindow:${id}`],
    async open(page) {
      await openWorkbench(page);
      await page.evaluate(async (id) => {
        const { toolWindowService } = await window.load("workbench/contributions.ts");
        toolWindowService().show(id, true);
      }, id);
      await expect(page.locator(`[data-toolwindow=${JSON.stringify(id)}]`)).toBeVisible();
    },
    states: [USUAL],
  }));
}

/** The part of Settings beside the list of pages. The capture's Vite names classes after their files. */
export const SETTINGS_PAGE = "[role=dialog] .SettingsDialog__main";

export async function openSettings(page: Page, id: string) {
  await openWorkbench(page);
  await act(page, "file.settings", id);
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(settings).toBeVisible();
  await expect(settings.locator(".SettingsDialog__pageBody")).toBeVisible();
}

function settings(registry: Registry): Screen[] {
  return registry.settings.map(({ id, title }): Screen => ({
    id: `settings/${idOf(id)}`,
    group: "settings",
    page: "Settings",
    title,
    size: WINDOW,
    part: SETTINGS_PAGE,
    covers: [`settings:${id}`],
    open: (page) => openSettings(page, id),
    states: [USUAL],
  }));
}

/**
 * The names of the lists in `sceneGroups`, in order: `board`, `work`, `browser`. The lists themselves do not know
 * what they are called.
 */
export function sceneGroupNames(source: string): string[] {
  const start = source.indexOf("sceneGroups");
  const list = source.slice(source.indexOf("[", source.indexOf("=", start)) + 1, source.indexOf("\n];", start));
  return list
    .split("\n")
    .map((line) => /^ {2}(?:besideLead\()?(\w+?)Scenes\b/.exec(line)?.[1])
    .filter((name): name is string => name !== undefined);
}

export const factoryPage = (group: string) => `factory-${idOf(group)}`;

export async function openScene(page: Page, name: string): Promise<void> {
  await page.goto(`/?factory=${encodeURIComponent(name)}`);
  await expect(page.locator("html[data-factory-scene=open]")).toHaveCount(1, { timeout: 20_000 });
}

/** The page and the area around it both ask for the focus as they load; the page is to have it. */
const holdFocus = (part: Locator) =>
  expect(async () => {
    await part.focus();
    await part.page().waitForTimeout(500);
    await expect(part).toBeFocused({ timeout: 100 });
  }).toPass();

/** Scenes that write in the conversation with the Lead. The page beside it asks for the focus too, and may be later. */
const WRITES_TO_LEAD = new Set(["CommentsResolved", "LeadLong", "MotionAsk", "TaskTyping"]);

function scenes(registry: Registry, groups: readonly string[]): Screen[] {
  if (groups.length !== registry.scenes.length) {
    throw new Error(
      `sceneGroups has ${registry.scenes.length} lists and ${groups.length} names. Give each its own line in scene.ts.`,
    );
  }
  const all = new Set(registry.scenes.flat());
  return registry.scenes.flatMap((names, i) =>
    names
      .filter((name) => !isRepeated(name, all))
      .map((name): Screen => ({
        id: `${factoryPage(groups[i]!)}/${idOf(name)}`,
        group: "factory",
        page: wordsOf(groups[i]!),
        title: wordsOf(name),
        size: WINDOW,
        // Without the title bar and the status bar, which are the same in all of them.
        part: "[data-toolwindow-frame]",
        orPopup: true,
        covers: [`scene:${name}`],
        open: async (page: Page) => {
          await openScene(page, name);
          if (name === "Retro") await holdFocus(page.getByRole("heading", { name: "Looking back" }));
        },
        async rest(page) {
          // The conversation stands at its end, also when the parts below it came late.
          for (const toEnd of await page.getByRole("button", { name: "Jump to Latest" }).all())
            // oxlint-disable-next-line no-await-in-loop -- there is one, or none
            await toEnd.dispatchEvent("click");
          // What stands over the message field may go and come back in between, which leaves the end a little below.
          await page.getByRole("log").evaluateAll((logs) => {
            for (const log of logs)
              if (
                !log.querySelector(":scope > [data-news]") &&
                log.scrollHeight - log.scrollTop - log.clientHeight < 40
              )
                log.scrollTop = log.scrollHeight;
          });
          if (WRITES_TO_LEAD.has(name)) await holdFocus(page.getByRole("textbox", { name: "Message", exact: true }));
          // The caret stands behind the words, wherever it was when they came.
          if (name === "MotionAsk") await page.keyboard.press("End");
          if (name === "LeadLong") await page.keyboard.press("ControlOrMeta+End");
          if (name === "NoMatch") await holdFocus(page.locator("[data-work-tools] input").first());
          if (name === "FactoryReword")
            await holdFocus(page.getByRole("textbox", { name: "Wording of the rule", exact: true }));
          if (name === "Empty") await holdFocus(page.getByRole("button", { name: "New Task", exact: true }));
        },
        states: [USUAL],
      })),
  );
}

/** What is made by itself, without what `left-out.json` names. */
export function registeredScreens(registry: Registry, leftOut: LeftOut, root: string): Screen[] {
  const source = readFileSync(path.join(root, "src/features/factory/sample/scene.ts"), "utf8");
  return [...scenes(registry, sceneGroupNames(source)), ...toolWindows(registry), ...settings(registry)].filter(
    (screen) => !screen.covers!.some((name) => leftOut[name]),
  );
}
