/** Every screen of the Built shelf, in the order of its pages. */
import type { LeftOut, Registry } from "../complete.ts";
import { designScreens } from "./design.ts";
import { dialogScreens } from "./dialogs.ts";
import { editorScreens } from "./editors.ts";
import { partScreens } from "./parts.ts";
import { popupScreens } from "./popups.ts";
import { registeredScreens } from "./registered.ts";
import { GROUPS, type Screen } from "./screen.ts";
import { windowScreens } from "./windows.ts";

/** The ones with a recipe of their own. */
export const written: Screen[] = [
  ...windowScreens,
  ...designScreens,
  ...editorScreens,
  ...dialogScreens,
  ...popupScreens,
  ...partScreens,
];

export function allScreens(registry: Registry, leftOut: LeftOut, root: string): Screen[] {
  const all = [...registeredScreens(registry, leftOut, root), ...written];
  const order = Object.keys(GROUPS);
  // `sort` keeps the order within a group, so pages stay as the lists have them.
  return all.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}

const ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** What is wrong with a list, in words. Two screens of one id would write over each other. */
export function mistakes(screens: readonly Screen[]): string[] {
  const seen = new Set<string>();
  const titles = new Map<string, string>();
  const found: string[] = [];
  for (const { id, page, states } of screens) {
    const parts = id.split("/");
    if (parts.length !== 2 || !parts.every((part) => ID.test(part))) found.push(`"${id}" is not page/frame`);
    if (seen.has(id)) found.push(`"${id}" is there twice`);
    seen.add(id);
    const title = titles.get(parts[0]!) ?? page;
    if (title !== page) found.push(`the page of "${id}" is called "${page}" and "${title}"`);
    titles.set(parts[0]!, title);
    if (!states.length) found.push(`"${id}" has no state`);
    const ids = states.map((state) => state.id);
    if (new Set(ids).size !== ids.length || !ids.every((one) => ID.test(one)))
      found.push(`the states of "${id}" need ids of their own`);
  }
  return found;
}

/** `--only a/b,c/d`. A page alone means all of its screens. */
export function chosen(screens: readonly Screen[], only: readonly string[] | null): Screen[] {
  if (!only) return [...screens];
  const known = (name: string) => screens.some(({ id }) => id === name || id.startsWith(`${name}/`));
  const unknown = only.filter((name) => !known(name));
  if (unknown.length) throw new Error(`no such screen: ${unknown.join(", ")}. "--list" says what there is.`);
  return screens.filter(({ id }) => only.some((name) => id === name || id.startsWith(`${name}/`)));
}
