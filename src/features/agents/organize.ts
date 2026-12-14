/**
 * The groups and pins the Agents tool window used to arrange the project's tasks with. The
 * panel now lists sessions as Sessions does; work items still read the saved groups, so the
 * state keeps loading, pruning and saving as earlier versions wrote it. Kept per project in
 * `localStorage`; the tasks themselves stay the backend's.
 */
import type { AgentTask } from "@/bindings";
import { parseRemoteLocation } from "@/platform/remote";

const PINNED_SECTION = "pinned";

const STATUS_SECTIONS = new Set<string>([
  "g:needsInput",
  "g:failed",
  "g:limited",
  "g:running",
  "g:interrupted",
  "g:stopped",
  "g:ready",
  "g:automated",
  "g:archived",
]);

/** A group the user made ("Frontend", "Docs"…). */
interface OrganizeGroup {
  id: string;
  name: string;
}

export interface TaskOrganize {
  /** The user's groups, in the order they are shown. */
  groups: OrganizeGroup[];
  /** Group of each task, by task id. */
  groupOf: Record<string, string>;
  /** Pinned tasks, by task id: they are shown above every group. */
  pinned: string[];
  /** Manual task order per section (`pinned`, `ug:<id>`, `g:<status>`). Absent means default sort. */
  order?: Record<string, string[]>;
}

export const EMPTY_ORGANIZE: TaskOrganize = {
  groups: [],
  groupOf: {},
  pinned: [],
};

function isKnownSection(section: string, knownGroups: ReadonlySet<string>): boolean {
  return (
    section === PINNED_SECTION ||
    STATUS_SECTIONS.has(section) ||
    (section.startsWith("ug:") && knownGroups.has(section.slice(3)))
  );
}

const KEY_PREFIX = "openidea.agents.organize.v1:";

const key = (root: string) => `${KEY_PREFIX}${root}`;

/** A saved copy, with anything unrecognised dropped (it is user-editable storage). */
export function parseOrganize(saved: unknown): TaskOrganize {
  const record = (saved ?? {}) as Partial<Record<keyof TaskOrganize, unknown>>;
  const groups = Array.isArray(record.groups)
    ? record.groups.flatMap((g): OrganizeGroup[] => {
        const group = (g ?? {}) as Partial<OrganizeGroup>;
        return typeof group.id === "string" && typeof group.name === "string"
          ? [{ id: group.id, name: group.name }]
          : [];
      })
    : [];
  const known = new Set(groups.map((g) => g.id));
  const groupOf: Record<string, string> = {};
  if (record.groupOf && typeof record.groupOf === "object")
    for (const [task, group] of Object.entries(record.groupOf))
      if (typeof group === "string" && known.has(group)) groupOf[task] = group;
  const pinned = Array.isArray(record.pinned) ? record.pinned.filter((id): id is string => typeof id === "string") : [];
  const order: Record<string, string[]> = {};
  if (record.order && typeof record.order === "object" && !Array.isArray(record.order)) {
    for (const [section, list] of Object.entries(record.order)) {
      if (!isKnownSection(section, known) || !Array.isArray(list)) continue;
      const seen = new Set<string>();
      const ids = list.filter((id): id is string => typeof id === "string" && !seen.has(id) && (seen.add(id), true));
      if (ids.length) order[section] = ids;
    }
  }
  return Object.keys(order).length ? { groups, groupOf, pinned, order } : { groups, groupOf, pinned };
}

/** The storage key of the organisation saved for `root`. */
export const organizeStorageKey = key;

/**
 * The organisation of the project `root`, shared by the windows of its checkouts. A worktree
 * (`checkout`) that kept one of its own, from when it was a project of its own, gives it to
 * the project when the project has none.
 */
export function loadProjectOrganize(root: string | null | undefined, checkout?: string | null): TaskOrganize {
  const own = loadOrganize(root);
  if (own !== EMPTY_ORGANIZE || !checkout || checkout === root) return own;
  const carried = loadOrganize(checkout);
  if (carried !== EMPTY_ORGANIZE) saveOrganize(root, carried);
  return carried;
}

export function loadOrganize(root: string | null | undefined): TaskOrganize {
  if (!root) return EMPTY_ORGANIZE;
  try {
    const legacy = parseRemoteLocation(root)?.path;
    const raw =
      globalThis.localStorage?.getItem(key(root)) ?? (legacy ? globalThis.localStorage?.getItem(key(legacy)) : null);
    return raw == null ? EMPTY_ORGANIZE : parseOrganize(JSON.parse(raw));
  } catch {
    return EMPTY_ORGANIZE;
  }
}

export function saveOrganize(root: string | null | undefined, organize: TaskOrganize): void {
  if (!root) return;
  try {
    globalThis.localStorage?.setItem(key(root), JSON.stringify(organize));
  } catch {
    /* storage unavailable */
  }
}

/**
 * `organize` without the tasks that no longer exist; the same object when it is already
 * clean. Groups stay even when empty: a just-created one is where tasks are about to go.
 */
export function pruneOrganize(organize: TaskOrganize, tasks: Iterable<AgentTask>): TaskOrganize {
  const ids = new Set([...tasks].map((t) => t.id));
  const known = new Set(organize.groups.map((g) => g.id));
  const groupOf: Record<string, string> = {};
  for (const [task, group] of Object.entries(organize.groupOf))
    if (ids.has(task) && known.has(group)) groupOf[task] = group;
  const pinned = organize.pinned.filter((id) => ids.has(id));
  let orderChanged = false;
  let nextOrder: Record<string, string[]> | undefined;
  if (organize.order) {
    const cleaned: Record<string, string[]> = {};
    for (const [section, list] of Object.entries(organize.order)) {
      if (!isKnownSection(section, known)) {
        orderChanged = true;
        continue;
      }
      const kept = list.filter((id) => ids.has(id));
      if (kept.length !== list.length || kept.length === 0) orderChanged = true;
      if (kept.length) cleaned[section] = kept;
    }
    nextOrder = Object.keys(cleaned).length ? cleaned : undefined;
    if (!nextOrder) orderChanged = true;
  }
  const same =
    !orderChanged &&
    pinned.length === organize.pinned.length &&
    Object.keys(groupOf).length === Object.keys(organize.groupOf).length;
  if (same) return organize;
  return nextOrder
    ? { groups: organize.groups, groupOf, pinned, order: nextOrder }
    : { groups: organize.groups, groupOf, pinned };
}
