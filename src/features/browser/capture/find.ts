/** Finds the screens of a product by its links, for the design book's list. It reads and follows; it presses nothing. */
import type { DesignScreen } from "@/platform/ipc";

export interface FoundLink {
  /** Path and query. */
  address: string;
  name: string;
}

/** What opening an address showed; null when there is no page to draw. */
export type Look = (address: string) => Promise<{ address: string; links: readonly FoundLink[] } | null>;

const MOST = 40;
const DEEP = 2;
const WIDTH = 1280;

const ENDS = /\b(?:sign|log)[\s_-]?(?:out|off)\b|\b(?:delete|remove)\b/i;
const ENDS_AT = /(?:^|[/_-])(?:(?:sign|log)[_-]?(?:out|off)|delete|remove)(?=$|[/._-])/i;
const PAGES = /\.(?:html?|php|aspx?|jsp)$/i;

const pathOf = (address: string) => address.split(/[?#]/)[0]!;
const segments = (path: string) => path.split("/").filter(Boolean);

/** Whether a link only shows something. */
export function isSafe({ address, name }: FoundLink): boolean {
  const path = pathOf(address);
  const last = segments(path).at(-1) ?? "";
  return !ENDS.test(name) && !ENDS_AT.test(path) && (!/\.[a-z\d]{2,5}$/i.test(last) || PAGES.test(last));
}

const GUID = /[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/gi;

/** `/orders/123` and `/orders/124?tab=lines` show the same screen. */
export const shapeOf = (address: string) =>
  pathOf(address)
    .replace(GUID, "#")
    .replace(/\d+/g, "#")
    .replace(/(.)\/$/, "$1")
    .toLowerCase();

const slug = (text: string, otherwise: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z\d]+/g, "-")
    .slice(0, 48)
    .replace(/^-+|-+$/g, "") || otherwise;

const titled = (segment: string) => {
  let words = segment.replace(PAGES, "");
  try {
    words = decodeURIComponent(words);
  } catch {
    // A percent sign that stands for itself.
  }
  return words
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ");
};

/** One that shows one of many is not called after that one: its link says an order's number or a person's name. */
function titleOf({ address, name }: FoundLink): string {
  const parts = segments(pathOf(address));
  if (!parts.length) return "Home";
  if (shapeOf(address).includes("#")) {
    const kind = parts.filter((part) => !shapeOf(part).includes("#")).at(-1);
    return kind ? `${titled(kind)} Detail` : "Detail";
  }
  const said = name.replace(/\s+/g, " ").trim();
  return said && said.length <= 60 ? said : titled(parts.at(-1)!);
}

/** Those of `links` that the list lacks, in their order. */
function asScreens(links: readonly FoundLink[], listed: readonly DesignScreen[]): DesignScreen[] {
  const taken = new Set(listed.map((screen) => screen.id));
  return links.map((link) => {
    const [first] = segments(pathOf(link.address));
    const isPlain = first !== undefined && !shapeOf(first).includes("#");
    const page = isPlain ? titled(first) : "Home";
    const title = titleOf(link);
    const under = slug(page, "page");
    // The book keeps this one for itself.
    const start = `${under === "book" ? "book-page" : under}/${slug(title, "screen")}`;
    let id = start;
    for (let more = 2; taken.has(id); more++) id = `${start}-${more}`;
    taken.add(id);
    return {
      id,
      title,
      page,
      group: null,
      row: null,
      caption: null,
      place: null,
      address: link.address,
      width: WIDTH,
      height: null,
      part: null,
      states: [{ id: "usual", title: "Usual", address: null, width: null, height: null, steps: [] }],
      problem: null,
    };
  });
}

/**
 * Follows the links of the product from `/`, two deep. Answers at most 40 screens the list does not have; null when
 * the product shows nothing at `/`.
 */
export async function findScreens(look: Look, listed: readonly DesignScreen[]): Promise<DesignScreen[] | null> {
  const home = await look("/");
  if (!home) return null;
  const known = new Set(listed.map((screen) => shapeOf(screen.address)));
  const seen = new Set([shapeOf("/"), shapeOf(home.address)]);
  const found: FoundLink[] = [];
  const add = (link: FoundLink) => {
    if (!known.has(shapeOf(link.address)) && found.length < MOST) found.push(link);
  };
  add({ address: home.address, name: "" });
  let level = home.links;
  for (let deep = 1; deep <= DEEP && level.length && found.length < MOST; deep++) {
    const next: FoundLink[] = [];
    for (const link of level) {
      const shape = shapeOf(link.address);
      if (found.length >= MOST || seen.has(shape) || !isSafe(link)) continue;
      seen.add(shape);
      if (deep === DEEP) {
        add(link);
        continue;
      }
      // oxlint-disable-next-line no-await-in-loop -- one page at a time: the product is the person's own
      const page = await look(link.address);
      // One that leads elsewhere is that other page, which has its own link or is listed already.
      if (!page || (shapeOf(page.address) !== shape && seen.has(shapeOf(page.address)))) continue;
      seen.add(shapeOf(page.address));
      add({ ...link, address: page.address });
      next.push(...page.links);
    }
    level = next;
  }
  return asScreens(found, listed);
}
