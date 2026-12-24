/**
 * One field over one list of projects, for Welcome, the project dropdown and Open Recent: what was typed, the
 * rows it leaves, which one is highlighted, and the keys. The field keeps the focus.
 */
import { useId, useMemo, useState, type KeyboardEvent } from "react";
import { useActions } from "@/platform/actions";
import type { RecentProject, RecentProjectGroup } from "@/platform/ipc";
import { projectKey } from "@/platform/projectList";
import { remoteLocation, useRemote } from "@/platform/remote";
import { listNavigate, showContextMenu, type MenuItem } from "@/ui";
import { useProjectFactories } from "@/workbench/contributions";
import { projectWindowOverride, type ModifierKeys, type ProjectWindowOverride } from "@/workbench/projectWindow";
import { offersFor, readField, type Offer, type Typed } from "./field";
import { askRemoveRecent, groupMenu, openProjectMenu, recentMenu } from "./projectMenu";
import { setGroupExpanded, useRecent } from "./recent";
import { sectionsOf, type Entry, type ProjectEntry, type Section } from "./rows";
import { useTypedPath } from "./typedPath";

export interface ProjectListOptions {
  projects: readonly RecentProject[];
  /** Folds the projects outside the factory into the person's groups. */
  groups?: readonly RecentProjectGroup[];
  /** The project this window shows, in a list of the others. */
  exclude?: string | null;
  /** Keys (`projectKey`) of the projects open in a window. */
  open?: ReadonlySet<string>;
  /** The row's key highlighted until the person moves; the first row without it. */
  start?: string;
  /** Only the projects: no clone, open or new project for what is typed. */
  projectsOnly?: boolean;
  onOpen(entry: ProjectEntry, override: ProjectWindowOverride | null): void;
  onOffer?(offer: Offer): void;
  /** Closes the popup the list is in, before a dialog opens over it and once a project opened. */
  onDone?(): void;
  pageSize?: number;
}

export interface ProjectList {
  id: string;
  query: string;
  setQuery(query: string): void;
  typed: Typed;
  /** A typed path is still being looked up. */
  looking: boolean;
  sections: Section[];
  current: Entry | undefined;
  optionId(entry: Entry): string;
  select(entry: Entry): void;
  activate(entry: Entry, keys: ModifierKeys): void;
  menu(entry: Entry): MenuItem[];
  /** For the field, and for the list itself: typing there goes on in the field. */
  onKeyDown(e: KeyboardEvent<HTMLElement>): void;
}

const NONE: readonly RecentProjectGroup[] = [];

export function useProjectList(options: ProjectListOptions): ProjectList {
  const { projects, groups = NONE, exclude, open, start, projectsOnly } = options;
  const { onOpen, onOffer, onDone, pageSize = 8 } = options;
  const id = useId();
  const home = useRecent((s) => s.home);
  const actions = useActions((s) => s.actions);
  const all = useProjectFactories();
  const target = useRemote((s) => s.session?.target ?? null);
  const factories = useMemo(() => {
    // A remote window hears of the factories of its host, at paths there.
    const here = target ? all.map((f) => ({ ...f, root: remoteLocation(target, f.root) })) : all;
    return exclude ? here.filter((f) => projectKey(f.root) !== projectKey(exclude)) : here;
  }, [all, target, exclude]);
  const [query, setText] = useState("");
  const [active, setActive] = useState<string | null>(null);

  const typed = useMemo(() => readField(query, home), [query, home]);
  const at = useTypedPath(!projectsOnly && typed.kind === "path" ? typed.path : null);
  const sections = useMemo(() => {
    const offers = projectsOnly ? [] : offersFor(typed, at ?? null, (action) => actions.has(action));
    // An address names no project of the list. A path filters it by what is typed, `~` and all.
    const listed = typed.kind === "url" && offers.length ? { projects: [], factories: [] } : { projects, factories };
    return sectionsOf({ ...listed, groups, open, query, home, offers, offersFirst: typed.kind === "path" });
  }, [projectsOnly, typed, at, actions, projects, factories, groups, open, query, home]);
  const entries = useMemo(() => sections.flatMap((s) => s.entries), [sections]);
  const wanted = active ?? (query ? null : start);
  const index = Math.max(
    0,
    entries.findIndex((e) => e.key === wanted),
  );
  const current = entries[index];

  const optionId = (entry: Entry) => `${id}-${entries.indexOf(entry)}`;
  const setQuery = (text: string) => {
    setText(text);
    setActive(null);
  };
  const activate = (entry: Entry, keys: ModifierKeys) => {
    if (entry.kind === "group") void setGroupExpanded(entry.group.name, !entry.group.expanded);
    else if (entry.kind === "offer") onOffer?.(entry.offer);
    else onOpen(entry, projectWindowOverride(keys));
  };
  const menu = (entry: Entry): MenuItem[] => {
    if (entry.kind === "group") return groupMenu(entry.group);
    if (entry.kind === "offer") return [];
    // An open project is switched to, not opened or removed: its folder actions, colour and icon.
    if (entry.open) return openProjectMenu(entry.m.project);
    return recentMenu(entry.m.project, onDone, onDone, entry.recent);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.nativeEvent.isComposing) return;
    // A button in a row or beside the field handles its own keys.
    const field = e.target instanceof HTMLInputElement ? e.target : null;
    if (!field && e.target !== e.currentTarget) return;
    const taken = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    const move = listNavigate(e.key, { items: entries, active: index, pageSize });
    if (e.key === "Escape" && query) {
      taken();
      setQuery("");
    } else if (e.key === "Enter") {
      taken();
      if (current) activate(current, e);
    } else if (!query && current?.kind === "group" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      taken();
      void setGroupExpanded(current.group.name, e.key === "ArrowRight");
    } else if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
      taken();
      const items = current ? menu(current) : [];
      const row = current && document.getElementById(optionId(current))?.getBoundingClientRect();
      if (items.length) showContextMenu({ x: (row?.right ?? 0) - 40, y: (row?.top ?? 0) + 24 }, items);
    } else if (removes(e, field, query)) {
      if (current?.kind !== "project" || current.open || !current.recent) return;
      taken();
      void askRemoveRecent(current.m.project, onDone);
    } else if (move !== null && !(field?.value && (e.key === "Home" || e.key === "End"))) {
      taken();
      setActive(entries[move]!.key);
    } else if (!field && e.key === "Backspace" && query) {
      taken();
      setQuery(e.metaKey ? "" : query.slice(0, -1));
    } else if (!field && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && (query || e.key !== " ")) {
      taken();
      setQuery(query + e.key);
      document.querySelector<HTMLInputElement>(`input[aria-controls="${id}-list"]`)?.focus();
    }
  };

  return {
    id,
    query,
    setQuery,
    typed,
    looking: at === undefined,
    sections,
    current,
    optionId,
    select: (entry) => setActive(entry.key),
    activate,
    menu,
    onKeyDown,
  };
}

/** Delete takes the project off the list only when there is no text for it to delete: the caret is at the end. */
function removes(e: KeyboardEvent, field: HTMLInputElement | null, query: string): boolean {
  if (e.key === "Backspace") return e.metaKey && !query;
  if (e.key !== "Delete") return false;
  return !field || (field.selectionStart === field.value.length && field.selectionEnd === field.value.length);
}
