/** Menus of a project and of a project group, and the project's avatar; the same wherever projects are listed. */
import { executeAction } from "@/platform/actions";
import { writeClipboardText } from "@/platform/clipboard";
import { useSyncExternalStore } from "react";
import clsx from "clsx";
import { call, commands, type RecentProject, type RecentProjectGroup } from "@/platform/ipc";
import { fileManagerPath, revealInFileManager, showInFileManagerLabel } from "@/platform/fileManager";
import { parseRemoteLocation } from "@/platform/remote";
import type { MenuItem } from "@/ui";
import { promptInput } from "@/workbench/inputDialogs";
import { confirm, showError } from "@/workbench/messages";
import { describeError } from "@/platform/errorLog";
import { badgedRemote, ProjectAvatar, RemoteProjectCorner } from "@/workbench/ProjectBadge";
import { canChangeProjectIcon, hasCustomProjectIcon, setProjectIcon } from "@/workbench/projectIcon";
import { openProjectColorPicker } from "@/workbench/TabColorPicker";
import { open as openDialog } from "@/platform/dialog";
import { subscribeTabColors, tabColorOverride, tabColorVars, tabColorsVersion } from "@/workbench/tabColors";
import {
  createGroup,
  groupNameError,
  groupOf,
  moveToGroup,
  openRecent,
  removeGroup,
  removeRecent,
  renameGroup,
  useRecent,
} from "./recent";
import styles from "./Welcome.module.css";
import { tx } from "@/platform/i18n";

/**
 * IDEA's "Remove Recent Project" confirmation, then removes it from the list.
 * `before` runs just before the confirmation opens: hosts above the dialog's
 * layer (a popup) pass their closer so the confirmation is not covered (#1883).
 */
export async function askRemoveRecent(project: RecentProject, before?: () => void) {
  before?.();
  const ok = await confirm({
    title: "Remove Recent Project",
    message: tx`Remove '${project.name}' from the list of recent projects?`,
    ok: "Remove",
  });
  if (ok) await removeRecent(project.path);
}

/** Rounded-square project avatar; same colour and initials as the title bar's project widget. */
export function ProjectBadge({
  name,
  path,
  className,
  missing,
}: {
  name: string;
  path: string;
  className?: string;
  missing?: boolean;
}) {
  useSyncExternalStore(subscribeTabColors, tabColorsVersion);
  const remote = badgedRemote(path);
  return (
    <span
      className={clsx(styles.tile, remote && styles.tileRemote, missing && styles.tileMissing, className)}
      style={tabColorVars(name, tabColorOverride(path))}
      data-remote-badge={remote ? "" : undefined}
      data-remote-kind={remote?.target.kind}
      aria-hidden
    >
      <ProjectAvatar name={name} root={path} />
      {remote && <RemoteProjectCorner kind={remote.target.kind} />}
    </span>
  );
}

/** Change Project Icon…: an SVG or PNG for the project, kept in its `.openidea` folder. */
async function chooseProjectIcon(root: string) {
  const remote = parseRemoteLocation(root);
  // The dialog is this computer's: it can show a WSL project's folder, but no other host's.
  const defaultPath =
    !remote || remote.target.kind === "wsl"
      ? fileManagerPath(remote?.path ?? root, undefined, remote?.target ?? null)
      : undefined;
  const file = await openDialog({ defaultPath, filters: [{ name: tx("Image files"), extensions: ["svg", "png"] }] });
  if (typeof file !== "string") return;
  await setProjectIcon(root, file).catch((e: unknown) =>
    showError(tx("Cannot change the project icon"), describeError(e)),
  );
}

async function resetProjectIcon(root: string) {
  await setProjectIcon(root, null).catch((e: unknown) =>
    showError(tx("Cannot reset the project icon"), describeError(e)),
  );
}

/**
 * IDEA's project widget and Welcome screen: Change Project Color…, and for a local
 * project, the remote one open in this window or, on Windows, any WSL one Change Project Icon… (with Reset
 * Project Icon once it is known to have one).
 */
export function projectAppearanceMenu(project: Pick<RecentProject, "path" | "name">): MenuItem[] {
  const items: MenuItem[] = [
    { id: "color", label: "Change Project Color…", run: () => openProjectColorPicker(project.path, project.name) },
  ];
  if (!canChangeProjectIcon(project.path)) return items;
  items.push({ id: "icon", label: "Change Project Icon…", run: () => void chooseProjectIcon(project.path) });
  if (hasCustomProjectIcon(project.path))
    items.push({ id: "resetIcon", label: "Reset Project Icon", run: () => void resetProjectIcon(project.path) });
  return items;
}

/** Show in Finder/Explorer (a local project only) and Copy Path. */
function projectFileMenu(project: Pick<RecentProject, "path">): MenuItem[] {
  const items: MenuItem[] = [];
  if (!parseRemoteLocation(project.path)) {
    items.push({
      id: "reveal",
      label: showInFileManagerLabel(),
      run: () => void revealInFileManager(project.path, null).catch(() => undefined),
    });
  }
  items.push({
    id: "copy",
    label: "Copy Path",
    icon: "copy",
    run: () => void writeClipboardText(project.path).catch(() => undefined),
  });
  return items;
}

/** An open project's menu: its folder actions, colour and icon. */
export function openProjectMenu(project: Pick<RecentProject, "path" | "name">): MenuItem[] {
  return [...projectFileMenu(project), { kind: "separator" }, ...projectAppearanceMenu(project)];
}

/** The tooltip of a recent project whose folder is gone. */
export function unavailableTitle(project: Pick<RecentProject, "path" | "missing">): string | undefined {
  return project.missing ? tx`${project.path} (unavailable)` : undefined;
}

/** New Project Group…: asks for a name; with `path`, that project moves into the new group. */
export async function askNewGroup(path?: string) {
  const name = await promptInput({
    title: "New Project Group",
    label: "Group name:",
    okLabel: "Create",
    validate: (v) => groupNameError(v),
  });
  if (name !== null) await createGroup(name, path);
}

/** Move to Group: the other groups, a new one, or out of its group. */
function moveToGroupMenu(project: RecentProject): MenuItem {
  const groups = useRecent.getState().groups;
  const current = groupOf(project.path, groups)?.name ?? null;
  const others = groups.filter((g) => g.name !== current);
  const submenu: MenuItem[] = [
    ...others.map((g): MenuItem => ({
      label: g.name,
      verbatim: true,
      run: () => void moveToGroup(project.path, g.name),
    })),
    ...(others.length ? [{ kind: "separator" } as const] : []),
    { label: "New Group…", run: () => void askNewGroup(project.path) },
    ...(current
      ? [{ label: tx`Remove from '${current}'`, verbatim: true, run: () => void moveToGroup(project.path, null) }]
      : []),
  ];
  return { label: "Move to Group", icon: "folder", submenu };
}

/** Open All Projects in Group: each project whose folder still exists, in its own window. */
async function openAllInGroup(group: RecentProjectGroup) {
  const missing = new Set(
    useRecent
      .getState()
      .projects.filter((p) => p.missing)
      .map((p) => p.path),
  );
  for (const path of group.paths.filter((p) => !missing.has(p))) {
    // oxlint-disable-next-line no-await-in-loop -- windows open one after another, in the group's order
    await executeAction("file.openInNewWindow", path);
  }
}

/** A project group's actions. */
export function groupMenu(group: RecentProjectGroup): MenuItem[] {
  return [
    ...(group.paths.length
      ? ([
          {
            label: "Open All Projects in Group",
            icon: "folder-open",
            run: () => void openAllInGroup(group),
          },
          { kind: "separator" },
        ] satisfies MenuItem[])
      : []),
    {
      label: "Rename Group…",
      icon: "edit",
      run: () =>
        void promptInput({
          title: "Rename Project Group",
          label: "Group name:",
          initial: group.name,
          okLabel: "Rename",
          validate: (v) => groupNameError(v, group.name),
        }).then((name) => (name === null ? undefined : renameGroup(group.name, name))),
    },
    { label: "New Project Group…", icon: "plus", run: () => void askNewGroup() },
    { kind: "separator" },
    {
      label: "Remove Group",
      icon: "close",
      danger: true,
      run: () => void removeGroup(group.name),
    },
  ];
}

/** `listed`: false for a factory that is not among the recent projects, so there is nothing to group or remove. */
export function recentMenu(
  project: RecentProject,
  onOpened?: () => void,
  onRemove?: () => void,
  listed = true,
): MenuItem[] {
  // A remote project has no local folder.
  const remote = parseRemoteLocation(project.path);
  return [
    {
      id: "open",
      label: "Open",
      icon: "folder-open",
      run: () => void openRecent(project).then((ok) => ok && onOpened?.()),
    },
    remote
      ? {
          id: "openInNewWindow",
          label: "Open in New Window",
          icon: "folder-open",
          run: () =>
            void call(commands.windowOpenRemote(remote.target, remote.path, true, false))
              .then(() => onOpened?.())
              .catch(() => undefined),
        }
      : { kind: "action", action: "file.openInNewWindow", arg: project.path, label: "Open in New Window" },
    ...projectFileMenu(project),
    { kind: "separator" },
    ...projectAppearanceMenu(project),
    ...(listed ? listMenu(project, !!remote, onRemove) : []),
  ];
}

function listMenu(project: RecentProject, remote: boolean, onRemove?: () => void): MenuItem[] {
  return [
    { kind: "separator" },
    // Groups hold local projects (remote ones live in this window's own list).
    ...(remote ? [] : [moveToGroupMenu(project), { kind: "separator" } as const]),
    {
      id: "remove",
      label: "Remove from Recent Projects…",
      icon: "close",
      danger: true,
      run: () => void askRemoveRecent(project, onRemove),
    },
  ];
}
