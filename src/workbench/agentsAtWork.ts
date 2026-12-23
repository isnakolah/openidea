/**
 * Who works in a folder right now, and the question before Git changes the files under them. The
 * factory tells who works where; without one nobody is asked anything.
 */
import { tx } from "@/platform/i18n";
import { isSameOrInside } from "@/platform/paths";
import { samePath, useProject } from "@/platform/project";
import { placeOfRoot, useWorkPlaces } from "./contributions";
import { ask } from "./messages";
import { placeFolder } from "./PlaceItem";

export interface AgentAtWork {
  /** The folder it works in. */
  folder: string;
  /** "Builder 1". */
  name: string;
  /** "CRT-733"; `null` when it is on no task. */
  task: string | null;
}

let source: (() => readonly AgentAtWork[]) | null = null;

export function provideAgentsAtWork(read: () => readonly AgentAtWork[]): () => void {
  source = read;
  return () => {
    if (source === read) source = null;
  };
}

/** The agents whose files are in the repository or worktree at `root`. */
export function agentsIn(root: string): AgentAtWork[] {
  const project = useProject.getState().project?.root;
  const isOfProject = !!project && isSameOrInside(project, root);
  return (source?.() ?? []).filter(({ folder }) =>
    // Worktrees can lie in the project's folder: their agents do not work in the project itself.
    isOfProject ? samePath(folder, project) || samePath(folder, root) : isSameOrInside(folder, root),
  );
}

/** The agents that have `path` in their folder, or their folder in `path`. */
export function agentsAt(path: string): AgentAtWork[] {
  const project = useProject.getState().project?.root;
  return (source?.() ?? []).filter(({ folder }) => {
    if (isSameOrInside(folder, path)) return true;
    if (!isSameOrInside(path, folder)) return false;
    // Worktrees can lie in the project's folder: an agent in the project itself has none of their files.
    const { places } = useWorkPlaces.getState();
    return !project || !samePath(folder, project) || !places.some((p) => !p.isProject && isSameOrInside(path, p.root));
  });
}

/** "orders.worktrees/CRT-733", as the title bar and the branch menu name it. */
function folderName(root: string): string {
  const known = placeOfRoot(root) ?? useWorkPlaces.getState().places.find((p) => isSameOrInside(p.root, root));
  return known
    ? placeFolder(known)
    : root
        .split(/[\\/]+/)
        .filter(Boolean)
        .slice(-2)
        .join("/");
}

/**
 * Whether the files or the branch in the repositories or worktrees at `roots`, and the files and folders
 * at `paths`, may be changed. It asks when an agent works there, and the answer is No unless the person
 * says otherwise.
 */
export async function mayDisturbAgents(roots: readonly string[], paths: readonly string[] = []): Promise<boolean> {
  const busy = [
    ...roots.flatMap((root) => agentsIn(root).map((agent) => ({ ...agent, root }))),
    ...paths.flatMap((path) => agentsAt(path).map((agent) => ({ ...agent, root: agent.folder }))),
  ];
  if (!busy.length) return true;
  const said = busy.map(({ name, task, root }) => {
    const folder = folderName(root);
    return task === null ? tx`${name} works in ${folder}.` : tx`${name} works on ${task} in ${folder}.`;
  });
  const lines = [...new Set(said)];
  const { button } = await ask({
    title: tx("An Agent Works in This Folder"),
    body: `${lines.join("\n")}\n\n${tx("This changes the files there, and work that is not committed yet can be lost.")}`,
    icon: "warning",
    focusCancel: true,
    buttons: [{ id: "go", label: "Continue Anyway" }],
  });
  return button === "go";
}
