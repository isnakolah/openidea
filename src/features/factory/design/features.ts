/** The features of Coming Next: groups of designs that are looked at, and approved, as one. */
import type { DesignBook, DesignGroup, DesignPage } from "@/platform/ipc";
import { framesOn, groupsOn } from "./model";

/** The designs without a group stand together under this name; they are no feature of their own. */
export const OTHER = "";

export interface Feature {
  id: string;
  /** `null` for the designs without a group. */
  group: DesignGroup | null;
  pages: DesignPage[];
}

export const featuresOn = (book: DesignBook): Feature[] =>
  groupsOn(book, "next").map(({ group, pages }) => ({ id: group?.id ?? OTHER, group, pages }));

export const featureOf = (book: DesignBook, page: string): Feature | undefined =>
  featuresOn(book).find((f) => f.pages.some((p) => p.id === page));

/** The sentence that says who wants a feature, and why. */
export const storyOf = (feature: Feature): string | null => feature.group?.story?.trim() || null;

/** What is to be approved: whole features by the id of their group, and designs by the id of their page. */
export interface Wanted {
  groups: readonly string[];
  pages: readonly string[];
}

/** Some designs of a feature. */
export interface Portion {
  feature: Feature;
  pages: DesignPage[];
}

/** The designs that are wanted by their feature, all in the order of the list. */
export function portionsOf(book: DesignBook, { groups, pages }: Wanted): Portion[] {
  return featuresOn(book)
    .map((feature) => {
      const some = feature.pages.filter((p) => pages.includes(p.id));
      return { feature, pages: some.length || !groups.includes(feature.id) ? some : feature.pages };
    })
    .filter((p) => p.pages.length > 0);
}

export const wantedPages = (book: DesignBook, wanted: Wanted): DesignPage[] =>
  portionsOf(book, wanted).flatMap((p) => p.pages);

export interface Part {
  /** `null` for designs that are in no part. */
  title: string | null;
  pages: DesignPage[];
}

/** Designs of one feature by the titles of its rows; those without one come last. */
export function partsOf({ group }: Feature, pages: readonly DesignPage[]): Part[] {
  const known = group?.parts ?? [];
  const names = new Set(known.map((p) => p.id));
  const parts: Part[] = known.map(({ id, title }) => ({ title, pages: pages.filter((p) => p.part === id) }));
  parts.push({ title: null, pages: pages.filter((p) => p.part == null || !names.has(p.part)) });
  return parts.filter((p) => p.pages.length > 0);
}

const MOST_IN_ONE_LOOK = 12;

/** Too many designs to be looked at one by one: the story gets a sub-task for each part. */
export const isBig = (feature: Feature, pages: readonly DesignPage[]): boolean =>
  pages.length > MOST_IN_ONE_LOOK && partsOf(feature, pages).length > 1;

/** As the factory sizes a task: large from the fourth frame on. */
export const sizeFor = (book: DesignBook, pages: readonly DesignPage[]): "medium" | "large" =>
  pages.reduce((n, p) => n + framesOn(book, p).length, 0) > 3 ? "large" : "medium";
