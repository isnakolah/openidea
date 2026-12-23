/** Which dialog of this area is open, and the calls its views share. */
import { create } from "zustand";
import type { Delegation, FactoryAction, FactoryHost, Limits, RoleSetup } from "@/platform/ipc";
import { maybeEditorService } from "@/workbench/contributions";
import { act, refreshFactory, useFactory } from "../store";

export type EditRequest = { host: FactoryHost } & (
  | { what: "limits"; value: Limits; save: (value: Limits) => Promise<boolean> }
  | { what: "team"; value: RoleSetup[]; save: (value: RoleSetup[]) => Promise<boolean> }
  | { what: "delegation"; value: Delegation; save: (value: Delegation) => Promise<boolean> }
);

interface ManageState {
  popup: "limits" | "delegation" | "access" | "memory" | null;
  /** The owner's settings being edited, over whatever is open. */
  edit: EditRequest | null;
  /** The version whose restore is being looked at. */
  restore: number | null;
  cleaning: boolean;
  /** What the history search starts with. */
  query: string;
  /** This window draws the overlays; the standalone Settings window has none. */
  overlays: boolean;
}

export const useManage = create<ManageState>(() => ({
  popup: null,
  edit: null,
  restore: null,
  cleaning: false,
  query: "",
  overlays: false,
}));

export const showPopup = (popup: ManageState["popup"]) => useManage.setState({ popup });

export const change = async (action: FactoryAction): Promise<boolean> => (await act(action)) !== null;

/** Edits what the running factory uses now. */
export function editNow(what: EditRequest["what"]): void {
  const { factory } = useFactory.getState();
  if (!factory) return;
  const { host } = factory;
  const edit: EditRequest =
    what === "limits"
      ? { what, host, value: factory.limits, save: (limits) => change({ type: "setLimits", limits }) }
      : what === "team"
        ? { what, host, value: factory.team, save: (team) => change({ type: "setTeam", team }) }
        : {
            what,
            host,
            value: factory.delegation,
            save: (delegation) => change({ type: "setDelegation", delegation }),
          };
  useManage.setState({ edit });
}

export const SECTIONS = ["usage", "team", "edits", "versions", "retro", "access", "skills", "sources"] as const;
export type SectionId = (typeof SECTIONS)[number];

export const MANAGE_TAB = "factory.manage";

export const sectionOf = (data: unknown): SectionId => {
  const id = (data as { section?: unknown } | undefined)?.section;
  return SECTIONS.find((s) => s === id) ?? "usage";
};

/** One tab for all sections; asking for another section turns the open tab to it. */
export const useSection = create<{ section: SectionId; part: "days" | null }>(() => ({ section: "usage", part: null }));

/** `part`: what of the section to bring into view. */
export async function openSection(section: SectionId, part: "days" | null = null): Promise<void> {
  useSection.setState({ section, part });
  await maybeEditorService()?.openInput({ kind: MANAGE_TAB, key: MANAGE_TAB, data: { section } }, { preview: false });
}

/** A settings page can be the first part of the factory this window shows. */
export function ensureFactory(): void {
  if (useFactory.getState().factory === undefined) void refreshFactory();
}
