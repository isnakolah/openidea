/**
 * The sections of the Factory view: their order, names and icons, and what older names of them mean now.
 * It knows nothing of the stores, so that the board's kept view can read it too.
 */
import { t, tx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";

export const SECTIONS = [
  "health",
  "limits",
  "team",
  "repos",
  "access",
  "edits",
  "versions",
  "skills",
  "sources",
] as const;
export type SectionId = (typeof SECTIONS)[number];

/** What of a section to bring into view; `of` says which one, where there are several. */
export type SectionPart = "days" | "retro" | "suggestions" | "edit" | "workspace" | null;

/** The connection that `repos` shows, as its part: "connection:orders>payments:endpoint:post-refunds". */
const CONNECTION = "connection:";

/** What the page of the repositories shows by its part: the list, one repository or one connection. */
export function repositoryPlace(part: string | null): { repository: string | null; connection: string | null } {
  const connection = part?.startsWith(CONNECTION) ? part.slice(CONNECTION.length) : null;
  return { repository: connection === null ? part : null, connection };
}

/** Names of an earlier version, kept in tabs, in stored state and in shortcuts. */
const OLDER: Readonly<Record<string, { section: SectionId; part: SectionPart }>> = {
  usage: { section: "limits", part: null },
  retro: { section: "health", part: "retro" },
};

const nameIn = (data: unknown): unknown =>
  typeof data === "string" ? data : (data as { section?: unknown } | null | undefined)?.section;

/** Any name a section has or had, alone or as `{ section }`; what nobody knows is Health. */
export function sectionOf(data: unknown): SectionId {
  const name = nameIn(data);
  return SECTIONS.find((s) => s === name) ?? older(name)?.section ?? "health";
}

/** The part an older name stands for. */
export const partOf = (data: unknown): SectionPart => older(nameIn(data))?.part ?? null;

const older = (name: unknown) => (typeof name === "string" && Object.hasOwn(OLDER, name) ? OLDER[name] : undefined);

/** A number beside a section's name: something to look at, or in amber something that waits. */
export interface SectionCount {
  n: number;
  tone: "info" | "warning";
}

const ABOUT: Readonly<Record<SectionId, { title: string; icon: string }>> = {
  health: { title: "Health", icon: "pulse" },
  limits: { title: "Limits and use", icon: "gauge" },
  team: { title: "Team and delegation", icon: "people" },
  repos: { title: "Repositories", icon: "repository" },
  access: { title: "Access given", icon: "lock" },
  edits: { title: "Your edits", icon: "edit" },
  versions: { title: "Versions", icon: "commit" },
  skills: { title: "Skills", icon: "idea" },
  sources: {
    get title() {
      return t("factory.sources");
    },
    icon: "layers",
  },
};

/** The name of a section, translated. */
export const titleOfSection = (id: SectionId): string => tx(ABOUT[id].title);
export const iconOfSection = (id: SectionId): string => ABOUT[id].icon;

/** What the list says of a section whose page brings no words of its own. */
export function tipOfSection(id: SectionId, factory: FactorySnapshot): string {
  const edits = id === "edits" ? factory.unassigned.length : 0;
  return edits > 0 ? t("factory.view.edits", { count: edits }) : titleOfSection(id);
}
