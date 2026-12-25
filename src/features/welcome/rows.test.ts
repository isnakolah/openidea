import { describe, expect, it } from "vitest";
import type { FactoryProject, RecentProject } from "@/platform/ipc";
import { projectKey } from "@/platform/projectList";
import { sectionsOf, type ListedProjects } from "./rows";

const project = (name: string): RecentProject => ({ name, path: `/w/${name}`, branch: null, openedAtMs: null });
const factory = (name: string) =>
  ({ root: `/w/${name}`, title: name, paused: false, running: 1, needsYou: 0 }) as FactoryProject;

const names = (list: Partial<ListedProjects>) =>
  sectionsOf({
    projects: [project("orders"), project("billing"), project("notes")],
    factories: [],
    query: "",
    home: null,
    offers: [],
    offersFirst: false,
    ...list,
  }).map((s) => [
    s.id,
    ...s.entries.map((e) => (e.kind === "project" ? (e.nested ? `- ${e.m.project.name}` : e.m.project.name) : e.key)),
  ]);

describe("sectionsOf", () => {
  it("puts the projects in the factory first and leaves out an empty section", () => {
    expect(names({})).toEqual([["other", "orders", "billing", "notes"]]);
    expect(names({ factories: [factory("billing")] })).toEqual([
      ["factory", "billing"],
      ["other", "orders", "notes"],
    ]);
  });

  it("lists a factory of this computer that is not among the recent projects", () => {
    const [first] = sectionsOf({
      projects: [],
      factories: [factory("hall")],
      query: "",
      home: null,
      offers: [],
      offersFirst: false,
    });
    expect(first!.entries[0]).toMatchObject({ recent: false, m: { project: { name: "hall", path: "/w/hall" } } });
  });

  it("puts open projects first in their section", () => {
    expect(names({ open: new Set([projectKey("/w/notes")]) })).toEqual([["other", "notes", "orders", "billing"]]);
  });

  it("folds into groups only what is not in the factory, and only without a search", () => {
    const groups = [{ name: "Work", paths: ["/w/orders", "/w/billing"], expanded: true }];
    const list = { groups, factories: [factory("billing")] };
    expect(names(list)).toEqual([
      ["factory", "billing"],
      ["other", "group:Work", "- orders", "notes"],
    ]);
    expect(names({ ...list, query: "ord" })).toEqual([["other", "orders"]]);
  });

  it("puts a found folder before the projects and other offers after them", () => {
    const offers = [{ id: "folder", title: "", detail: "", icon: "folder", action: null }] as const;
    expect(names({ offers, offersFirst: true }).map(([id]) => id)).toEqual(["offers", "other"]);
    expect(names({ offers }).map(([id]) => id)).toEqual(["other", "offers"]);
  });
});
