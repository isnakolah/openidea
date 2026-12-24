/** The rows Welcome, the project dropdown and Open Recent list: what is offered, then the projects by section. */
import type { FactoryProject, RecentProject, RecentProjectGroup } from "@/platform/ipc";
import { projectKey } from "@/platform/projectList";
import type { Offer } from "./field";
import { filterRecent, type RecentMatch } from "./recent";

export interface ProjectEntry {
  kind: "project";
  key: string;
  m: RecentMatch;
  /** What its factory does; `null` for a project without one. */
  factory: FactoryProject | null;
  /** A window has it open. */
  open: boolean;
  /** Listed under a group. */
  nested: boolean;
  /** Among the recent projects. A factory of this computer is shown without that too. */
  recent: boolean;
}
export interface GroupEntry {
  kind: "group";
  key: string;
  group: RecentProjectGroup;
  /** Its projects shown under it; those in the factory are in the section above. */
  count: number;
}
export type Entry = { kind: "offer"; key: string; offer: Offer } | GroupEntry | ProjectEntry;

export type SectionId = "offers" | "factory" | "other";
export interface Section {
  id: SectionId;
  entries: Entry[];
}

export interface ListedProjects {
  projects: readonly RecentProject[];
  factories: readonly FactoryProject[];
  /** Project groups to fold the other projects into. */
  groups?: readonly RecentProjectGroup[];
  /** Keys ({@link projectKey}) of the projects open in a window; they come first in their section. */
  open?: ReadonlySet<string>;
  query: string;
  home: string | null;
  offers: readonly Offer[];
  /** The offers come before the projects: a URL, a path that exists. */
  offersFirst: boolean;
}

export function sectionsOf(list: ListedProjects): Section[] {
  const factories = new Map(list.factories.map((f) => [projectKey(f.root), f]));
  const known = new Set(list.projects.map((p) => projectKey(p.path)));
  const unlisted = list.factories
    .filter((f) => !known.has(projectKey(f.root)))
    .map((f): RecentProject => ({ path: f.root, name: f.title, openedAtMs: null, branch: null }));
  const rows = filterRecent([...list.projects, ...unlisted], list.query, list.home).map((m): ProjectEntry => {
    const key = projectKey(m.project.path);
    return {
      kind: "project",
      key: `project:${key}`,
      m,
      factory: factories.get(key) ?? null,
      open: list.open?.has(key) ?? false,
      nested: false,
      recent: known.has(key),
    };
  });
  rows.sort((a, b) => Number(b.open) - Number(a.open));

  const others = rows.filter((r) => !r.factory);
  const sections: Section[] = [
    { id: "factory", entries: rows.filter((r) => r.factory) },
    { id: "other", entries: list.query.trim() ? others : grouped(others, list.groups ?? []) },
  ];
  const offers: Section = {
    id: "offers",
    entries: list.offers.map((offer) => ({ kind: "offer", key: `offer:${offer.id}`, offer })),
  };
  return (list.offersFirst ? [offers, ...sections] : [...sections, offers]).filter((s) => s.entries.length > 0);
}

/** Groups first, their projects under the expanded ones, then the projects of no group. */
function grouped(rows: readonly ProjectEntry[], groups: readonly RecentProjectGroup[]): Entry[] {
  const entries: Entry[] = [];
  const taken = new Set<string>();
  for (const group of groups) {
    const members = rows.filter((r) => group.paths.includes(r.m.project.path) && !taken.has(r.key));
    members.forEach((r) => taken.add(r.key));
    entries.push({ kind: "group", key: `group:${group.name}`, group, count: members.length });
    if (group.expanded) entries.push(...members.map((r) => ({ ...r, nested: true })));
  }
  return [...entries, ...rows.filter((r) => !taken.has(r.key))];
}
