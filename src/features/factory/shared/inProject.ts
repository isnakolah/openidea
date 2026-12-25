/** What is kept by the key of a ticket: another project's Jira or Git may know another ticket by it. */
import { projectIdentity, useProject } from "@/platform/project";

const within = (root: string | null, key: string) => `${root ?? ""}\n${key}`;

/** `key` in the project this window shows. A worktree of the project is the same project. */
export const inProject = (key: string): string => within(projectIdentity(useProject.getState().project), key);

/** The same for a component, which is drawn again when the window shows another project. */
export const useInProject = (key: string | null): string | null =>
  useProject((s) => (key === null ? null : within(projectIdentity(s.project), key)));
