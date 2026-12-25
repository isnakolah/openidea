/** Work that turned out to belong in another repository. */
import type { Decision, FactoryAction, Left, TaskDetail } from "@/platform/ipc";
import type { RepositoryId } from "../../shared/repositoryTypes";

export type { Left } from "@/platform/ipc";

export type WithLeft = { left?: Left[] };
export type AboutRepository = Decision & { repository?: RepositoryId | null };

export type WrongRepositoryAction = Extract<
  FactoryAction,
  { type: "moveTask" | "needsBoth" | "stayHere" }
>;
export const leftOf = (detail: TaskDetail & WithLeft): readonly Left[] =>
  detail.left ?? [];
export const isWrongRepository = (d: Pick<Decision, "kind">): boolean =>
  (d.kind as string) === "wrongRepository";
