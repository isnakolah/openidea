/**
 * Reads `sorted.json`: what of each topic goes on Coming Next, as `design/book/SORTING.md` decided it. An entry with
 * `wanted: "next"` is one group of the book, and each of its `boards` one page, but for `choices` and `statesOf`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Job } from "./convert.ts";

/** One pile of a topic. Without `boards` it means every board of the topic that no other entry names. */
export interface SortedEntry extends Omit<Job, "folder"> {
  /** Missing when the boards are only on a canvas. */
  folder?: string;
  /** The branch that has them, when this checkout has not, or has older ones. */
  branch?: string;
  group: string;
  wanted: "next" | "built" | "dropped";
  why: string;
  /** What the sorter was not sure of. */
  unsure?: { boards: string[]; note: string }[];
  note?: string;
}

export const readSorted = (): SortedEntry[] =>
  JSON.parse(readFileSync(path.join(import.meta.dirname, "sorted.json"), "utf8")) as SortedEntry[];

export interface Asked {
  root: string;
  /** Only this topic. */
  topic?: string;
  /** Where a topic's boards are, when not where `sorted.json` says. */
  folders: Record<string, string>;
  /** Only these boards. */
  boards?: string[];
  /** Another group for all of them. */
  group?: string;
  pictures: string[];
}

/** The jobs for what is wanted. */
export function jobsOf(sorted: SortedEntry[], asked: Asked): Job[] {
  if (asked.topic && !sorted.some((entry) => entry.topic === asked.topic)) {
    const topics = [...new Set(sorted.map((entry) => entry.topic))].join(", ");
    throw new Error(`sorted.json has no topic “${asked.topic}”. It has ${topics}`);
  }
  return sorted
    .filter((entry) => entry.wanted === "next" && (!asked.topic || entry.topic === asked.topic))
    .flatMap((entry): Job[] => {
      const only = asked.boards;
      const boards = only ? withCompany(entry, only) : entry.boards;
      if (only && !boards?.length) return [];
      const given = asked.folders[entry.topic];
      if (!given && !entry.folder) throw new Error(`${entry.topic}: say where its boards are, with --at`);
      const at = (folder: string) => path.resolve(asked.root, folder);
      const { branch: _branch, wanted: _wanted, unsure: _unsure, note: _note, ...job } = entry;
      const isIn = (board: string) => boards?.includes(board) ?? true;
      const statesOf = Object.entries(entry.statesOf ?? {}).filter(([name]) => isIn(name));
      const choices = entry.choices?.filter(({ options }) => options.some(({ board }) => isIn(board)));
      return [
        {
          ...job,
          folder: at(given ?? entry.folder!),
          boards,
          statesOf: Object.fromEntries(statesOf),
          choices,
          group: asked.group ?? entry.group,
          pictures: [...(entry.pictures ?? []), ...asked.pictures].map(at),
        },
      ];
    });
}

/** The asked boards with all that stand on the same pages, so that no page is written with a part of it missing. */
function withCompany(entry: SortedEntry, asked: string[]): string[] {
  const pages = [
    ...(entry.choices ?? []).map(({ options }) => options.map(({ board }) => board)),
    ...Object.entries(entry.statesOf ?? {}),
  ];
  const wanted = new Set(asked);
  for (let before = -1; before < wanted.size;) {
    before = wanted.size;
    for (const page of pages) if (page.some((board) => wanted.has(board))) for (const board of page) wanted.add(board);
  }
  return (entry.boards ?? []).filter((board) => wanted.has(board));
}
