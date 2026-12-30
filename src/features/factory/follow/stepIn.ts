/** What the person does to the followed work from the Follow tab. Each control has one way into the factory. */
import { contextFor, executeAction, getAction, isActionEnabled } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import type { FactoryModels, FactorySnapshot, Member, Message, ModelTrouble, WaitingStart } from "@/platform/ipc";
import { isAbsolutePath } from "@/platform/paths";
import { editorService, toolWindowService } from "@/workbench/contributions";
import { isDrawingStep, openDrawn } from "../design/canvasFollow";
import { startNow } from "../manage/changeLimits";
import { choicesFor } from "../manage/team";
import { writeToLead } from "../place/Conversation";
import { isMissing, sameModel } from "../shared/models";
import { taskName } from "../shared/names";
import { act } from "../store";
import { openTask } from "../task/open";
import { openProjectFile } from "../task/ticket";
import type { WorkStep } from "./types";

/** Stops a member at its next step, or lets it go on. */
export const holdMember = async (member: string, hold: boolean): Promise<boolean> =>
  (await act({ type: "holdMember", member, hold })) !== null;

/** The Lead answers in its own talk, and the Committer has no session that reads. */
export const canHold = ({ role }: Pick<Member, "role">): boolean => role !== "lead" && role !== "committer";

/** Sends the person's words to who works on `task`. `false`: they were not taken. */
export async function writeTo(task: number, { name, role }: Pick<Member, "name" | "role">, text: string) {
  const words = text.trim();
  if (!words) return false;
  const sent =
    role === "committer"
      ? await act({ type: "askInTask", task, text: words, about: null, proof: [] })
      : await act({ type: "post", task, text: `@${name} ${words}`, replyTo: null, proof: [], pin: null });
  return sent !== null;
}

export const writeToTheLead = (): void => writeToLead(null);

/** Whether somebody of the team took the person's message; `null` for one that asks nobody. */
export function isRead({ deliveries }: Pick<Message, "deliveries">): boolean | null {
  if (deliveries.length === 0) return null;
  return deliveries.some((d) => d.state === "pickedUp" || d.state === "answered");
}

/** What a waiting start is called: its task, else its own words. */
export const goOnNow = (start: WaitingStart, id: string) =>
  startNow(id, start.task === null ? (start.config ?? start.what ?? "") : taskName(start.task));

/** The models a role can go on with, the team's own fallback first. The refused one is not among them. */
export function modelsInstead(
  { team }: Pick<FactorySnapshot, "team">,
  { role, model }: ModelTrouble,
  offers: readonly FactoryModels[] | null,
): string[] {
  const setup = team.find((r) => r.role === role);
  if (!setup) return [];
  const all = [...setup.fallback, ...choicesFor(team, setup, offers)];
  return all.filter(
    (m, i) =>
      !sameModel(m, model) && !isMissing(offers, setup.provider, m) && all.findIndex((o) => sameModel(o, m)) === i,
  );
}

export const goOnWith = (member: string, model: string) =>
  act({ type: "setModel", member, model, effort: null, reason: tx("The usual model is not allowed here") });

const TAKE_OVER = "run.takeOverAt";

/** A run of the IDE that a member has in the place of this step. A command in its own shell belongs to nobody else. */
export function hasRun({ place }: Pick<WorkStep, "place">): boolean {
  const action = getAction(TAKE_OVER);
  const arg = { root: place };
  return place !== null && !!action && isActionEnabled(action, contextFor(arg), arg);
}

/** The run, or the product in the browser, becomes the person's. */
export async function takeOver(step: WorkStep): Promise<void> {
  if (step.kind === "run") return void (await executeAction(TAKE_OVER, { root: step.place }));
  if (await holdMember(step.member, true)) await executeAction("factory.browser.open", { task: step.task });
}

interface Opening {
  tip: string;
  run: () => unknown;
}

const TICKET = /^[A-Z][A-Z0-9_]*-\d+$/;

/** Where the thing in the picture lives in the IDE; `null` when it lives nowhere. */
export function openingOf(step: WorkStep): Opening | null {
  const { kind, task, path, place, object, lines } = step;
  switch (kind) {
    case "read":
    case "edit":
      if (!path) return null;
      return {
        tip: "Open the File",
        run: () => {
          const whole = isAbsolutePath(path) ? path : place && `${place}/${path}`;
          if (!whole) return openProjectFile(path, task);
          return editorService().openFile(whole, lines ? { selection: { line: lines.from, col: 0 } } : undefined);
        },
      };
    case "run":
      return hasRun(step) ? { tip: "Open the Console", run: () => toolWindowService().show("run", true) } : null;
    case "tests":
    case "criteria":
      return task === null
        ? null
        : { tip: "Open the Checks", run: () => executeAction("factory.task.checks", { task }) };
    case "build":
      return { tip: "Open the Build Window", run: () => toolWindowService().show("build", true) };
    case "page":
      return { tip: "Open in the Browser", run: () => executeAction("factory.browser.open", { task }) };
    case "commits":
    case "review":
      return task === null
        ? null
        : { tip: "Open the Changes", run: () => executeAction("factory.task.changes", { task }) };
    case "plan": {
      if (object && TICKET.test(object))
        return { tip: "Open the Ticket", run: () => executeAction("factory.ticket.open", { key: object }) };
      const id = Number(/^#(\d+)$/.exec(object ?? "")?.[1]);
      return id ? { tip: "Open the Task", run: () => openTask(id) } : null;
    }
    default:
      return isDrawingStep(step) ? { tip: "Open on the Canvas", run: () => openDrawn(step) } : null;
  }
}
