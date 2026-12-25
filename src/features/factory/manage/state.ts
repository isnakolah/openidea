/** Which section and which dialog of this area is open, and the calls its views share. */
import { create } from "zustand";
import type { Delegation, FactoryHost, Limits, RoleSetup } from "@/platform/ipc";
import { setView, viewOf } from "../board/view";
import { openWorkView } from "../board/workViews";
import { refreshFactory, useFactory } from "../store";
import { change } from "./change";
import { changeLimits, changeTeam } from "./changeLimits";
import { keepDraft } from "./drafts";
import type { SectionId, SectionPart } from "./sections";

export { change } from "./change";
export { SECTIONS, sectionOf, type SectionId, type SectionPart } from "./sections";

export type EditRequest = { host: FactoryHost } & (
  | { what: "limits"; value: Limits; save: (value: Limits) => Promise<boolean> }
  | { what: "team"; value: RoleSetup[]; save: (value: RoleSetup[]) => Promise<boolean> }
  | { what: "delegation"; value: Delegation; save: (value: Delegation) => Promise<boolean> }
);

interface ManageState {
  popup: "limits" | "memory" | null;
  /** What the limits popup stands at; the ring in the status bar without it. */
  anchor: Element | null;
  /** The owner's settings being edited in a dialog, over whatever is open. */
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
  anchor: null,
  edit: null,
  restore: null,
  cleaning: false,
  query: "",
  overlays: false,
}));

export const showPopup = (popup: ManageState["popup"], anchor: Element | null = null) =>
  useManage.setState({ popup, anchor });

/** Opens the limits popup at `at` when that is an element, else at the ring. Asked again from there, it closes. */
export function showLimits(at?: unknown): void {
  if (!(at instanceof HTMLElement)) return showPopup("limits");
  const { popup, anchor } = useManage.getState();
  if (popup === "limits" && anchor === at) return showPopup(null);
  // The popup gives the focus back to what had it, and WebKit doesn't focus a clicked button.
  at.focus({ preventScroll: true });
  showPopup("limits", at);
}

/** The kind of the tab the sections had of their own; one that is restored goes on to the Factory view. */
export const MANAGE_TAB = "factory.manage";

interface SectionState {
  section: SectionId;
  /**
   * Taken by the section once it is in view (`part: null`), so that asking again leads there again. For `repos` it
   * is the page that is shown and stays: a repository's id, `connection:` and the connection's, or the list.
   */
  part: SectionPart | (string & {});
  of: string | number | null;
  /** The section that was asked for its fields; one with a draft has them too. */
  editing: "limits" | "team" | null;
}

export const useSection = create<SectionState>(() => ({ section: "health", part: null, of: null, editing: null }));

/** Turns the Factory view to `section`, wherever the person is; what was typed in another one waits there. */
export function showSection(section: "repos", part?: string | null): void;
export function showSection(section: SectionId, part?: SectionPart, of?: string | number | null): void;
export function showSection(
  section: SectionId,
  part: SectionState["part"] = null,
  of: string | number | null = null,
): void {
  const project = useFactory.getState().factory?.projectId;
  if (project) setView(project, { section });
  useSection.setState(({ editing }) => ({ section, part, of, editing: editing === section ? editing : null }));
}

/**
 * Opens Work › Factory at `section`: `openSection("repos")` for the list of repositories, with an id for that one,
 * with `connection:` and an id for the evidence of a connection.
 */
export function openSection(section: "repos", part?: string | null): Promise<void>;
export function openSection(section: SectionId, part?: SectionPart, of?: string | number | null): Promise<void>;
export async function openSection(
  section: SectionId,
  part: SectionState["part"] = null,
  of: string | number | null = null,
): Promise<void> {
  showSection(section, part as SectionPart, of);
  await openWorkView("health", "left");
}

/** Another project opens the section it was left at. */
export function keepSection(): () => void {
  const follow = () => {
    const project = useFactory.getState().factory?.projectId;
    const section = project ? viewOf(project).section : "health";
    useSection.setState({ section, part: null, of: null, editing: null });
  };
  follow();
  return useFactory.subscribe((s, before) => {
    if (s.factory?.projectId !== before.factory?.projectId) follow();
  });
}

/**
 * Edits what the running factory uses now: the section opens with its values as fields. A window without
 * the sections (Settings) has the dialog; before there is a factory, setup opens it with its own values.
 */
export function editNow(what: EditRequest["what"]): void {
  const { factory } = useFactory.getState();
  if (!factory) return;
  if (!useManage.getState().overlays) return editInDialog(what);
  const section = what === "limits" ? "limits" : "team";
  if (factory.external === "none" && factory.host.connected) useSection.setState({ editing: section });
  void openSection(section);
}

/** The fields close, and what was typed in them goes. */
export function leaveEdit(what = useSection.getState().editing): void {
  if (what) keepDraft(what, null);
  if (useSection.getState().editing === what) useSection.setState({ editing: null });
}

/** The same in a dialog, for a page that must not be left: Settings. */
export function editInDialog(what: EditRequest["what"]): void {
  const { factory } = useFactory.getState();
  if (!factory) return;
  const { host } = factory;
  const edit: EditRequest =
    what === "limits"
      ? { what, host, value: factory.limits, save: (limits) => changeLimits(factory, limits) }
      : what === "team"
        ? { what, host, value: factory.team, save: (team) => changeTeam(factory, team) }
        : {
            what,
            host,
            value: factory.delegation,
            save: (delegation) => change({ type: "setDelegation", delegation }),
          };
  useManage.setState({ edit });
}

/** A settings page can be the first part of the factory this window shows. */
export function ensureFactory(): void {
  if (useFactory.getState().factory === undefined) void refreshFactory();
}
