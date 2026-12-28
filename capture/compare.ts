/** Says whether two pictures, or two drawings, are the same one. */
import { blocks } from "./rules.ts";

/** More pixels than this part of a picture say that a cut is not like the screen. */
export const MOST_DIFFERENT = 0.005;
/** How far a colour may be off in one channel: text is smoothed a little differently in another document. */
const NEAR = 24;
/** What an inline number may move by when the same screen is captured on another computer. */
const MOVED = 2;

export interface Pixels {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** Whether a pixel of `a` lies between those around the same place in `b`: a layout may end between two pixels. */
function isAround(a: Pixels, i: number, b: Pixels, x: number, y: number): boolean {
  for (let c = 0; c < 4; c++) {
    let [least, most] = [255, 0];
    for (let v = Math.max(0, y - 1); v <= Math.min(b.height - 1, y + 1); v++)
      for (let u = Math.max(0, x - 1); u <= Math.min(b.width - 1, x + 1); u++) {
        const value = b.data[(v * b.width + u) * 4 + c]!;
        least = Math.min(least, value);
        most = Math.max(most, value);
      }
    if (a.data[i + c]! < least - NEAR || a.data[i + c]! > most + NEAR) return false;
  }
  return true;
}

/** The part of the larger picture that is not the same, 0 to 1. What only one of them has is different. */
export function difference(a: Pixels, b: Pixels): number {
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  if (!width || !height) return 0;
  let same = 0;
  for (let y = 0; y < Math.min(a.height, b.height); y++)
    for (let x = 0; x < Math.min(a.width, b.width); x++) {
      const i = (y * a.width + x) * 4;
      const j = (y * b.width + x) * 4;
      let near = true;
      for (let c = 0; c < 4; c++) near &&= Math.abs(a.data[i + c]! - b.data[j + c]!) <= NEAR;
      if (near || (isAround(a, i, b, x, y) && isAround(b, j, a, x, y))) same++;
    }
  return 1 - same / (width * height);
}

const STYLE = /\sstyle="([^"]*)"/g;
const NUMBER = /-?\d+(?:\.\d+)?/g;
const PICTURE = /book:pictures\/[\w.-]+/g;

/** Like `===` for two drawings, except inline numbers by up to 2 and which picture stands somewhere. */
export function isSameDrawing(a: string, b: string): boolean {
  if (a === b) return true;
  const [first, second] = [apart(a), apart(b)];
  return (
    first.text === second.text &&
    first.numbers.length === second.numbers.length &&
    first.numbers.every((number, i) => Math.abs(number - second.numbers[i]!) <= MOVED)
  );
}

const SIZE = /^(\s*"(width|height|x|y)": )(-?\d+(?:\.\d+)?)/gm;

/** The same for two `page.json`. Places follow from the sizes above and before them, so they are not compared. */
export function isSamePage(a: string, b: string): boolean {
  const sizes = (text: string) =>
    [...text.matchAll(SIZE)].filter(([, , name]) => name!.length > 1).map((found) => Number(found[3]));
  const [first, second] = [sizes(a), sizes(b)];
  return (
    a.replace(SIZE, "$1") === b.replace(SIZE, "$1") && first.every((size, i) => Math.abs(size - second[i]!) <= MOVED)
  );
}

function apart(html: string) {
  const numbers: number[] = [];
  const text = html.replace(PICTURE, "book:pictures/").replace(STYLE, (style) =>
    style.replace(NUMBER, (number) => {
      numbers.push(Number(number));
      return "0";
    }),
  );
  return { text, numbers };
}

export interface Changes {
  new: string[];
  changed: string[];
  gone: string[];
}

/** What a run did to the book, by the content of its files before and after. */
export function changes(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
  isSame: (a: string, b: string, file: string) => boolean = (a, b) => a === b,
): Changes {
  const found: Changes = { new: [], changed: [], gone: [] };
  for (const [file, content] of after) {
    const old = before.get(file);
    if (old === undefined) found.new.push(file);
    else if (!isSame(old, content, file)) found.changed.push(file);
  }
  for (const file of before.keys()) if (!after.has(file)) found.gone.push(file);
  for (const list of Object.values(found) as string[][]) list.sort();
  return found;
}

/**
 * The first of the rules two readings of a sheet share that stands in another order in `now`, or null. The later of
 * two rules wins, so a rule that moved can draw every screen wrongly while the book still reads well.
 */
export function movedRule(before: string, now: string): string | null {
  const [was, is] = [blocks(before), blocks(now)].map((rules) => new Set(rules)) as [Set<string>, Set<string>];
  const kept = [...is].filter((rule) => was.has(rule));
  const at = [...was].filter((rule) => is.has(rule)).findIndex((rule, i) => rule !== kept[i]);
  return at < 0 ? null : kept[at]!.split("\n")[0]!;
}
