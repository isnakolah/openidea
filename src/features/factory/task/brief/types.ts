/** The brief of a ticket. */
import type { Brief, FactoryAction, TaskDetail } from "@/platform/ipc";

export type {
  Brief,
  BriefChange,
  BriefEvidence,
  BriefKept,
  BriefQuestion,
  BriefRow,
  BriefState,
  BriefStep,
  LandingWay,
  Verdict,
} from "@/platform/ipc";

export type BriefAction = Extract<
  FactoryAction,
  { type: "changeBrief" | "approveBrief" | "planAgain" }
>;
export type WithBrief = { brief?: Brief | null };
export const briefOf = (detail: TaskDetail & WithBrief): Brief | null =>
  detail.brief ?? null;
