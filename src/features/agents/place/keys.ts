/** Row keys of the project's own sessions in the agents' list, and what they stand for. */
import { useProject } from "@/platform/project";

const SESSION = "session:";
const COMPARE = "compare:";
const EXTERNAL = "external:";

export const sessionRow = (task: string) => `${SESSION}${task}`;
export const compareRow = (batch: string) => `${COMPARE}${batch}`;

const after = (prefix: string) => (key: string | null) =>
  key !== null && key.startsWith(prefix) ? key.slice(prefix.length) : null;

export const sessionOfRow = after(SESSION);
export const batchOfRow = after(COMPARE);
/** A session another app recorded: its row id is `externalRowId`, which starts the same way. */
export const isExternalRow = (key: string) => key.startsWith(EXTERNAL);

export const isOwnRow = (key: string) => key.startsWith(SESSION) || key.startsWith(COMPARE) || isExternalRow(key);

/** Who a message of your own goes to: an agent in your files, or one in a copy of the project. */
export const OWN_FILES = "own:local";
export const OWN_COPY = "own:worktree";

export const isOwnRecipient = (id: string | null) => id === OWN_FILES || id === OWN_COPY;

/** The recipient that works where `isolation` says; without git there is no copy to work in. */
export function ownRecipient(isolation: "local" | "worktree"): string {
  const project = useProject.getState().project;
  const git = !!project && (project.isGit || !!project.workspace);
  return isolation === "worktree" && git ? OWN_COPY : OWN_FILES;
}
