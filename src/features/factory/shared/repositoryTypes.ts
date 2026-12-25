/** What the host tells of the factory's repositories, and the names the window has for them. */
import type { FactoryAction, RepositorySummary } from "@/platform/ipc";

export type {
  PrepareStep,
  RepositoryFound,
  RepositoryLanding,
  RepositorySource,
  RepositorySummary,
  RepositoryWork,
  Terms,
  TermsChange,
} from "@/platform/ipc";

/** The name a repository has in this factory, given once. */
export type RepositoryId = string;
/** Home where every repository is named; a card in home has none. */
export const HOME: RepositoryId = "home";

export type RepositoryAction = Extract<
  FactoryAction,
  {
    type:
      | "addRepository"
      | "setTaskRepository"
      | "unplaceTask"
      | "approveWork"
      | "editTerms"
      | "refuseWork"
      | "stopWork";
  }
>;
/** What of a card, a member or a pull request says where it is. */
export type InRepository = { repository?: RepositoryId | null };
/** What of a snapshot has the repositories: home first, and none while home is alone. */
export type WithRepositories = {
  projectId: string;
  repositories?: readonly RepositorySummary[];
};
