/** What Welcome and the project dropdown show of the factories of this computer. */
import type { ProjectFactories } from "@/workbench/contributions";
import { factoryClient } from "../client";
import { inOrder } from "../shared/decide";
import { stateWord } from "../shared/ui";

export const projectFactories: ProjectFactories = {
  list: () => factoryClient().projects(),
  answers: inOrder,
  stateWord,
};
