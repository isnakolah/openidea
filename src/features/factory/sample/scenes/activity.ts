/** A task's activity: `/?factory=Comments` and the others, each scrolled to what waits for the person. */
import { executeAction } from "@/platform/actions";
import type { Round, TaskDetail } from "@/platform/ipc";
import { setNow } from "../../shared/format";
import { draftPlace } from "../../shared/comments";
import { loadTask, setDraft } from "../../store";
import { boxPlace, setActivity } from "../../task/activityState";
import {
  CLEARER,
  deposits,
  draftForIda,
  draftForNoor,
  fromCheck,
  fromIda,
  fromIdaToNoor,
  fromNoor,
  lateOrders,
  lateOrdersFailed,
  noteOnNow,
  orders,
  OWN_WORDS,
  SERVICE,
} from "../activity";
import { orderFile, orderPatches } from "../changes";
import { flowScenes } from "../flows";
import { at, busy } from "../people";
import type { Scene, Scenes } from "../current";
import { putFiles, treeOf } from "../task-files";
import { failedUsageDetail, lateUse } from "../usage";

interface Of {
  detail: TaskDetail;
  time?: string;
  dark?: boolean;
  /** Who is at work on the task now. */
  working?: { member: string; activity: string };
  then?: () => unknown;
}

/** The task with what else its page shows: how its flow went, what it used, since when and where. */
function whole(of: TaskDetail): TaskDetail {
  if (of.card.id !== 52)
    return {
      ...of,
      rounds: [begun("Card deposits", "11:20")],
      workspace: {
        state: "ready",
        path: treeOf("task-50"),
        branch: "task/task-50",
        note: null,
        running: null,
      },
      card: { ...of.card, costUsd: 2.2 },
    };
  const failed = of.card.state === "testing";
  const { usage } = failed ? failedUsageDetail() : { usage: lateUse() };
  const flows = (failed ? flowScenes.Flow!() : flowScenes.FlowLight!()).tasks![52]!.flows;
  return {
    ...of,
    usage,
    flows,
    rounds: [begun("Refuse orders after closing", "14:05")],
    card: { ...of.card, costUsd: usage!.costUsd },
  };
}

const begun = (asked: string, time: string): Round => ({
  number: 1,
  askedMs: at(time),
  readyMs: null,
  asked: [asked],
  changed: [],
  rechecked: [],
  costUsd: null,
  quick: false,
});

function scene({ detail: of, time = "15:07", dark, working, then }: Of): Scene {
  const detail = whole(of);
  const task = detail.card.id;
  const project = orders([detail]);
  return {
    factory: {
      ...project,
      host: { ...project.host, asOfMs: at(time) },
      members: project.members.map((m) =>
        m.name === working?.member ? { ...m, ...busy(task, working.activity, time), session: "sample-session" } : m,
      ),
    },
    tasks: { [task]: detail },
    texts: orderPatches,
    dark,
    open: async () => {
      setNow(at(time));
      putFiles({ [SERVICE]: orderFile });
      await executeAction("factory.board.open");
      await executeAction("factory.task.open", { task });
      await then?.();
    },
  };
}

const replying = async () => {
  setDraft(draftPlace(fromNoor.id), "Good catch, we will add that case.");
  // A comment is found in what was read of its task.
  await loadTask(52);
  await executeAction("factory.comment.reply", { task: 52, comment: fromNoor.id });
};

const asking = async () => {
  await loadTask(52);
  await executeAction("factory.comment.askLead", { task: 52, comment: fromIda.id });
};

const writing = () => {
  setActivity(52, { to: "jira", own: OWN_WORDS });
  setDraft(boxPlace(52), CLEARER);
};

/** `name` opens in the theme it was designed in, which `as` says; the other one has it in its name. */
const inBoth = (name: string, as: "dark" | "light", make: (dark: boolean) => Scene): Scenes => ({
  [name]: () => make(as === "dark"),
  [`${name}${as === "dark" ? "Light" : "Dark"}`]: () => make(as === "light"),
});

export const activityScenes: Scenes = {
  ...inBoth("Comments", "light", (dark) => scene({ detail: lateOrders(), dark })),
  ...inBoth("CommentsReply", "dark", (dark) => scene({ detail: lateOrders(), dark, then: replying })),
  ...inBoth("CommentsSent", "light", (dark) =>
    scene({
      detail: lateOrders([noteOnNow, { ...fromNoor, ...draftForNoor }, { ...fromIda, ...draftForIda }]),
      dark,
    }),
  ),
  ...inBoth("CommentsWrite", "dark", (dark) => scene({ detail: lateOrders(), dark, then: writing })),
  ...inBoth("CommentsResolved", "dark", (dark) =>
    scene({
      detail: lateOrders([noteOnNow, { ...fromNoor, thread: "resolved", state: "closed" }, fromIda]),
      dark,
      then: asking,
    }),
  ),
  /** A long comment in Markdown with escaped signs, and a short one that names people and tickets. */
  ...inBoth("CommentsLong", "dark", (dark) => scene({ detail: lateOrders([fromCheck, fromIdaToNoor]), dark })),
  // The task's own page has the names Task, TaskFailed and Permission; these show its activity.
  ...inBoth("ActivityFailed", "dark", (dark) =>
    scene({
      detail: lateOrdersFailed(),
      time: "14:40",
      dark,
      working: { member: "Tester-1", activity: "Writing down what step 4 answered" },
    }),
  ),
  ...inBoth("ActivityPermission", "dark", (dark) => scene({ detail: deposits(), time: "12:46", dark })),
  ...inBoth("ActivityHandover", "dark", (dark) => scene({ detail: deposits(true), dark })),
};
