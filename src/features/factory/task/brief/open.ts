/** Questions that are read and answered on the page of their task, and going there. */
import type { Decision } from "@/platform/ipc";
import { useFactory } from "../../store";
import { showFirstWork } from "../firstWork/open";
import { draftsOf, isBrief } from "./model";

const APPROVE = "approve";
/** Opens the page; the question waits. */
const OPEN = "open";

/** Opens the page of `task`, where what is asked takes the keyboard. */
export const showAsked = (task: number): Promise<void> => showFirstWork(task);

/** Whether `option` leads to the page: also an approval, when the person chose something there and has not sent it. */
export const leadsToPage = (d: Partial<Pick<Decision, "kind">> & Pick<Decision, "task">, option: string): boolean =>
  (d.kind === "firstWork" && option !== "refuse") ||
  (isBrief(d) &&
    (option === OPEN || (option === APPROVE && d.task !== null && draftsOf(d.task, useFactory.getState().drafts))));
