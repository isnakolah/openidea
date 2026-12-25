/** The task's screens: `/?factory=TaskTesting` and the others, each opened the way a person gets there. */
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot, Member, TaskCard, TaskDetail } from "@/platform/ipc";
import { editorService } from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { setNow } from "../../shared/format";
import { writeToLead } from "../../place/Conversation";
import { at, team } from "../people";
import type { Scene, Scenes } from "../current";
import { card, tableForTwo } from "../table";
import {
  CHECKOUT,
  checkoutAt1026,
  DECLINED,
  declinedMessage,
  HOLD,
  holdRule,
  INSET,
  inRoot,
  insetAt1033,
  patchAToB,
  PAY_FOOTER,
  payFooter,
  putFiles,
} from "../task-files";
import { checkoutPicture, floorPicture, tablePlanPicture } from "../task-pictures";
import { holdDecision, task43Away, task43Handoffs, task44, task50 } from "../task-others";
import { putSessions, type SampleSession } from "../task-sessions";
import { BRANCH, interruptedLine, task42, termsLink } from "../task42";

const texts: Record<string, string> = {
  "checkout-a": checkoutPicture("A"),
  "checkout-b": checkoutPicture("B"),
  "checkout-layout": checkoutPicture("layout"),
  "floor-plan": floorPicture(),
  "table-plan": tablePlanPicture(),
  "measured-b": "Layout shift with the keyboard opening: 0.02\nAllowed: 0.10",
  "42:A": patchAToB,
  "42:B": patchAToB,
  "42:B:A": patchAToB,
};

const sessions = {
  builder1At1024: {
    name: "Builder-1",
    title: "Finish mobile checkout",
    branch: BRANCH,
    since: "10:16",
    steps: [
      { title: "Read what the Tester saw", command: "open recording-a" },
      {
        title: "Take the footer out of its fixed position",
        why: "The Designer confirmed that Pay belongs below the order summary",
        file: PAY_FOOTER,
        line: 9,
        was: `    <footer className={styles.fixed}>`,
        wrote: `    <footer className={styles.footer}>`,
        running: true,
      },
    ],
  },
  builder1At1033: {
    name: "Builder-1",
    title: "Finish mobile checkout",
    branch: BRANCH,
    since: "10:16",
    steps: [
      { title: "Read what the Tester saw", command: "open recording-a" },
      { title: "Take the footer out of its fixed position", file: PAY_FOOTER, line: 9 },
      { title: "Keep Pay below the order summary", file: CHECKOUT, line: 17 },
      {
        title: "Keep Pay above the keyboard when the page scrolls",
        why: "Editing the shared helper, then running the shared layout tests",
        file: INSET,
        line: 23,
        running: true,
      },
    ],
  },
  tester1: {
    name: "Tester-1",
    title: "Check candidate A",
    branch: BRANCH,
    since: "09:59",
    steps: [
      { title: "Check 1: order summary", command: "visit check-1" },
      { title: "Check 2: Pay is visible", command: "visit check-2" },
      {
        title: "Check 6: no layout jump when the keyboard opens",
        why: "Opening the keyboard on the card field and measuring the shift",
        command: "visit check-6",
        running: true,
      },
    ],
  },
} satisfies Record<string, SampleSession>;

type Over = Partial<FactorySnapshot> & { card42?: Partial<TaskCard>; members?: Member[] };

/** The project at `time`, with #42 as its detail says. */
function project(time: string, detail: TaskDetail, over: Over = {}): FactorySnapshot {
  const base = tableForTwo();
  const { id } = detail.card;
  const later =
    at(time) >= at("10:33") ? [card(48, { order: 4 }), card(51, { order: 5, line: "after the release" })] : [];
  const cards = [...base.cards.filter((c) => c.id !== id), detail.card, ...later];
  const members = team.map((m) => detail.people.find((p) => p.name === m.name) ?? m);
  return { ...base, cards, members, host: { ...base.host, asOfMs: at(time) }, ...over };
}

interface Place {
  time: string;
  detail: TaskDetail;
  /** Other tasks that can be opened. */
  also?: TaskDetail[];
  over?: Over;
  files?: Record<string, string>;
  sessions?: SampleSession[];
  /** Files open in the window before the task is. */
  tabs?: string[];
  dark?: boolean;
  /** Before the task is opened, with the window as it was. */
  first?: () => void | Promise<void>;
  /** After the task was opened. */
  then?: () => void | Promise<void>;
}

export function place(of: Place): Scene {
  const { time, detail, also = [], over, files, sessions: people, tabs = [], dark } = of;
  const task = detail.card.id;
  return {
    factory: project(time, detail, over),
    tasks: Object.fromEntries([...also, detail].map((d) => [d.card.id, d])),
    texts,
    dark,
    open: async () => {
      setNow(at(time));
      useToolWindowLayout.setState((s) => ({ sizes: { ...s.sizes, right: 400 } }));
      if (files) putFiles(files);
      if (people) await putSessions(people);
      for (const path of tabs)
        // oxlint-disable-next-line no-await-in-loop -- tabs open in this order
        await editorService().openFile(inRoot(path), { focus: false });
      await executeAction("factory.board.open");
      await of.first?.();
      await executeAction("factory.task.open", { task });
      await of.then?.();
    },
  };
}

const show = (path: string, line?: number) =>
  editorService().openFile(inRoot(path), {
    focus: false,
    selection: line === undefined ? undefined : { line: line - 1, col: 0 },
  });

const files42 = { [CHECKOUT]: checkoutAt1026, [PAY_FOOTER]: payFooter, [INSET]: insetAt1033 };

const testing = (dark = false): Scene =>
  place({
    time: "10:10",
    detail: task42("10:10"),
    files: files42,
    tabs: [CHECKOUT, PAY_FOOTER],
    sessions: [sessions.tester1],
    dark,
  });

const returned = (time = "10:24") => task42(time);

const decided = (over: Partial<TaskDetail> = {}, time = "10:12"): Place => ({
  time,
  detail: task50(over),
  over: { decisions: [holdDecision] },
  files: { [HOLD]: holdRule },
});

export const taskScenes: Scenes = {
  TaskTyping: () =>
    place({
      time: "10:24",
      detail: returned(),
      files: files42,
      tabs: [CHECKOUT, PAY_FOOTER],
      then: async () => {
        await show(CHECKOUT, 19);
        writeToLead(42, "Please keep the phone number in the footer. Guests call it when they");
      },
    }),
  TaskTesting: () => testing(),
  TaskReturn: () =>
    place({
      time: "10:24",
      detail: returned(),
      files: files42,
      tabs: [CHECKOUT, PAY_FOOTER],
      sessions: [sessions.builder1At1024],
    }),
  TaskScope: () =>
    place({
      time: "10:33",
      detail: task42("10:33"),
      files: files42,
      tabs: [PAY_FOOTER, INSET],
      sessions: [sessions.builder1At1033],
    }),
  TaskGrant: () => {
    const detail = task42("10:41");
    return place({
      time: "10:41",
      detail: { ...detail, messages: detail.messages.filter((m) => m.id !== "m17") },
      files: files42,
      tabs: [PAY_FOOTER, INSET],
      then: async () => {
        await executeAction("factory.task.changes", { task: 42, grant: "grant-inset" });
      },
    });
  },
  TaskPassed: () =>
    place({
      time: "10:58",
      detail: task42("10:58"),
      files: files42,
      tabs: [CHECKOUT, PAY_FOOTER],
    }),
  TaskUnavailable: () => {
    const factory = tableForTwo();
    return place({
      time: "10:23",
      detail: task43Away(),
      over: { host: { ...factory.host, connected: false, asOfMs: at("10:20") } },
    });
  },
  TaskInterrupted: () => {
    const detail = task42("10:07");
    return place({
      time: "10:07",
      detail: { ...detail, messages: [...detail.messages, interruptedLine()] },
      over: {
        resumed: {
          downMs: at("10:06"),
          upMs: at("10:07"),
          reason: "atlas restarted the browser runner.",
          tasks: [
            {
              task: 42,
              title: "Finish mobile checkout",
              member: "Tester-1",
              saved: "The results of checks 1 to 3, as recorded before the restart.",
              cutOff: "check 4",
              resumedAt: "from check 4, on the same candidate.",
            },
          ],
          kept: [],
          redone: [],
          held: [],
        },
      },
      files: files42,
      tabs: [CHECKOUT, PAY_FOOTER],
    });
  },
  TaskDark: () => testing(true),
  Handoffs: () => {
    const detail = task43Handoffs();
    return place({ time: "11:20", detail });
  },
  Decision: () => place(decided()),
  GrantDenied: () =>
    place({
      time: "10:20",
      detail: task44(),
      files: { [DECLINED]: declinedMessage, [CHECKOUT]: checkoutAt1026 },
      tabs: [CHECKOUT, DECLINED],
      then: () => show(DECLINED, 23),
    }),
  OwnerException: () =>
    place({
      ...decided({}, "10:02"),
      then: () => show(HOLD, 1),
    }),
  Links: () =>
    place({
      time: "10:36",
      detail: { ...task42("10:36"), messages: [...task42("10:36").messages, termsLink()] },
      files: files42,
      tabs: [CHECKOUT, PAY_FOOTER],
      then: async () => {
        await executeAction("factory.task.links", { task: 42 });
      },
    }),
};
