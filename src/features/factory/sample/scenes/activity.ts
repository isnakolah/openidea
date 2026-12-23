/** A task's activity: `/?factory=Comments` and the others, each scrolled to what waits for the person. */
import { executeAction } from "@/platform/actions";
import type { TaskDetail } from "@/platform/ipc";
import { setNow } from "../../shared/format";
import { draftPlace } from "../../shared/comments";
import { loadTask, setDraft } from "../../store";
import { boxPlace } from "../../task/activityState";
import { setActivity } from "../../task/activityState";
import {
  CLEARER,
  deposits,
  draftForIda,
  draftForNoor,
  fromIda,
  fromNoor,
  lateOrders,
  lateOrdersFailed,
  noteOnNow,
  orders,
  orderService,
  OWN_WORDS,
  patches,
  SERVICE,
} from "../activity";
import { at, busy } from "../people";
import type { Scene, Scenes } from "../scene";
import { putFiles } from "../task-files";

interface Of {
  detail: TaskDetail;
  time?: string;
  dark?: boolean;
  /** Who is at work on the task now. */
  working?: { member: string; activity: string };
  then?: () => unknown;
}

function scene({ detail, time = "15:07", dark, working, then }: Of): Scene {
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
    texts: patches,
    dark,
    open: async () => {
      setNow(at(time));
      putFiles({ [SERVICE]: orderService });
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

const writing = () => {
  setActivity(52, { to: "jira", own: OWN_WORDS });
  setDraft(boxPlace(52), CLEARER);
};

const inBoth = (name: string, make: (dark: boolean) => Scene): Scenes => ({
  [name]: () => make(false),
  [`${name}Dark`]: () => make(true),
});

export const activityScenes: Scenes = {
  ...inBoth("Comments", (dark) => scene({ detail: lateOrders(), dark })),
  ...inBoth("CommentsReply", (dark) => scene({ detail: lateOrders(), dark, then: replying })),
  ...inBoth("CommentsSent", (dark) =>
    scene({
      detail: lateOrders([noteOnNow, { ...fromNoor, ...draftForNoor }, { ...fromIda, ...draftForIda }]),
      dark,
    }),
  ),
  ...inBoth("CommentsWrite", (dark) => scene({ detail: lateOrders(), dark, then: writing })),
  ...inBoth("CommentsResolved", (dark) =>
    scene({
      detail: lateOrders([noteOnNow, { ...fromNoor, thread: "resolved", state: "closed" }, fromIda]),
      dark,
    }),
  ),
  // The task's own page has the names Task, TaskFailed and Permission; these show its activity.
  ...inBoth("ActivityFailed", (dark) =>
    scene({
      detail: lateOrdersFailed(),
      time: "14:40",
      dark,
      working: { member: "Tester-1", activity: "Writing down what step 4 answered" },
    }),
  ),
  ...inBoth("ActivityPermission", (dark) => scene({ detail: deposits(), time: "12:46", dark })),
  ...inBoth("ActivityHandover", (dark) => scene({ detail: deposits(true), dark })),
};
