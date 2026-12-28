/** Says what the capture's list lacks: everything the product shows is in it, or left out with a reason. */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";
import { openWorkbench, type Screen } from "./screens/screen.ts";

export interface Named {
  id: string;
  title: string;
}

/** What the running app says it has. */
export interface Registry {
  toolWindows: Named[];
  editorKinds: string[];
  overlays: string[];
  settings: Named[];
  /** Names of the factory's scenes, in the groups and the order of `sceneGroups`. */
  scenes: string[][];
}

export type LeftOut = Readonly<Record<string, string>>;

export interface Completeness {
  /** In no screen and without a reason. A run with one of these ends with an error. */
  missing: string[];
  /** Left out although it is in the product no more, or although a screen shows it. */
  stale: string[];
  /** How many are left out for now, by kind. */
  later: Record<string, number>;
  leftOut: number;
}

const FLOATS = /<(?:Dialog|Popup|PickerPopup)\b|\bshowContextMenu\(/;

/** The files that open a dialog, a popup or a menu, from the checkout. */
export function floatingFiles(root: string): string[] {
  return readdirSync(path.join(root, "src"), { recursive: true, encoding: "utf8" })
    .map((file) => `src/${file.split(path.sep).join("/")}`)
    .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx") && !file.includes("/__tests__/"))
    .filter((file) => FLOATS.test(readFileSync(path.join(root, file), "utf8")))
    .sort();
}

/** A scene that only shows another one in Islands Light, or a dark one whose plain name shows the same. */
export function isRepeated(name: string, all: ReadonlySet<string>): boolean {
  const light = /^(.*)Light$/.exec(name)?.[1];
  if (light !== undefined) return all.has(light) || all.has(`${light}Dark`);
  const dark = /^(.*)Dark$/.exec(name)?.[1];
  return dark !== undefined && all.has(dark);
}

/** Everything that should be in the list, by the names `covers` and `left-out.json` use. */
export function everything(registry: Registry, files: readonly string[]): string[] {
  const scenes = registry.scenes.flat();
  const names = new Set(scenes);
  return [
    ...registry.toolWindows.map(({ id }) => `toolWindow:${id}`),
    ...registry.editorKinds.map((id) => `editorKind:${id}`),
    ...registry.overlays.map((id) => `overlay:${id}`),
    ...registry.settings.map(({ id }) => `settings:${id}`),
    ...scenes.filter((name) => !isRepeated(name, names)).map((name) => `scene:${name}`),
    ...files.map((file) => `file:${file}`),
  ];
}

export function completeness(
  all: readonly string[],
  screens: readonly Pick<Screen, "covers">[],
  leftOut: LeftOut,
): Completeness {
  const covered = new Set(screens.flatMap((screen) => screen.covers ?? []));
  const known = new Set(all);
  const later: Record<string, number> = {};
  for (const [name, why] of Object.entries(leftOut)) {
    if (!/^later\b/i.test(why)) continue;
    const kind = name.slice(0, name.indexOf(":"));
    later[kind] = (later[kind] ?? 0) + 1;
  }
  return {
    missing: all.filter((name) => !covered.has(name) && !leftOut[name]?.trim()),
    stale: Object.keys(leftOut).filter((name) => !known.has(name) || covered.has(name)),
    later,
    leftOut: Object.keys(leftOut).length,
  };
}

/** Asks the running app. Features register themselves before the workbench shows, so nothing is still to come. */
export async function readRegistry(page: Page): Promise<Registry> {
  await openWorkbench(page);
  return page.evaluate(async () => {
    const { useContributions, useSettingsPages } = await window.load("workbench/contributions.ts");
    const { tx } = await window.load("platform/i18n.ts");
    const { sceneGroups } = await window.load("features/factory/sample/scene.ts");
    const said = (title: unknown, id: string) => {
      const text = typeof title === "function" ? title() : title;
      return typeof text === "string" && text ? String(tx(text)) : id;
    };
    const { toolWindows, editorKinds, overlays } = useContributions.getState();
    const named = (all: Iterable<{ id: string; title?: unknown }>) =>
      [...all].map(({ id, title }) => ({ id, title: said(title, id) })).sort((a, b) => (a.id < b.id ? -1 : 1));
    const pages = useSettingsPages.getState().pages;
    return {
      toolWindows: named(toolWindows.values()),
      editorKinds: [...editorKinds.keys()].map(String).sort(),
      overlays: [...overlays.keys()].map(String).sort(),
      settings: named(pages instanceof Map ? pages.values() : pages),
      scenes: sceneGroups.map((group: object) => Object.keys(group)),
    };
  });
}
