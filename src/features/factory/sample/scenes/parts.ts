/** One ticket, several repositories: the question about its brief on the board, then its sub-tasks. */
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot } from "@/platform/ipc";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { NO_FILTER } from "../../board/model";
import { setView } from "../../board/view";
import { setNow } from "../../shared/format";
import { briefQuestion, cancelling } from "../brief";
import type { Scene, Scenes } from "../current";
import { at } from "../people";
import { drawn } from "../press";
import {
  CANCEL,
  cancelParent,
  reposOrders,
  reposTasks,
  reposTickets,
  splitOrders,
  splitTasks,
  splitTickets,
} from "../repos";
import { jiraAnswers, otherTickets } from "../story";

const NOW = "15:06";

/** CRT-820 with its brief written and not answered yet. */
const asked = () => cancelParent({ state: "planned", line: "", order: -3, parts: null, sinceMs: at("14:12") });

function askedOrders(): FactorySnapshot {
  const base = reposOrders();
  const question = {
    ...briefQuestion(CANCEL, cancelling()),
    why: "shared-contracts first, then orders and kitchen-screen. customer-data could not be read; nothing depends on it.",
  };
  return {
    ...base,
    cards: base.cards.map((c) => (c.id === CANCEL ? asked() : c)),
    decisions: [...base.decisions, question],
  };
}

function scene(look: Pick<Scene, "dark" | "light">, split: boolean, then: () => unknown = () => {}): Scene {
  setNow(at(NOW));
  const factory = split ? splitOrders() : askedOrders();
  const tasks = splitTasks();
  const before = {
    ...tasks[CANCEL]!,
    card: asked(),
    moves: [{ state: "planned" as const, atMs: at("14:08") }],
    decisions: factory.decisions.filter((d) => d.task === CANCEL),
    brief: cancelling(),
    parts: [],
  };
  return {
    factory,
    tasks: { ...reposTasks(), ...(split ? tasks : { [CANCEL]: before }) },
    tickets: { ...otherTickets(), ...reposTickets(), ...(split && splitTickets()) },
    answers: jiraAnswers,
    ...look,
    open: async () => {
      setNow(at(NOW));
      setView(factory.projectId, {
        view: "board",
        filter: NO_FILTER,
        searching: false,
        doneOpen: false,
        adding: false,
      });
      await executeAction("factory.board.open");
      toolWindowService().hide(AGENTS_WINDOW);
      await then();
    },
  };
}

const openQuestion = async () => {
  const badge = await drawn(() =>
    document.querySelector<HTMLElement>(`[data-card="${CANCEL}"] [aria-haspopup=dialog]`),
  );
  badge?.click();
};
const openParent = () => executeAction("factory.task.open", { task: CANCEL });

export const partsScenes: Scenes = {
  BriefCard: () => scene({ dark: true }, false, openQuestion),
  BriefCardLight: () => scene({ light: true }, false, openQuestion),
  BriefSubTasks: () => scene({ dark: true }, true),
  BriefSubTasksLight: () => scene({ light: true }, true),
  BriefParent: () => scene({ dark: true }, true, openParent),
  BriefParentLight: () => scene({ light: true }, true, openParent),
};
