/** The task's screens: `/?factory=TaskBuilding` and the others, each opened the way a person gets there. */
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot, Member, TaskCard, TaskDetail } from "@/platform/ipc";
import { editorService, pickAgent } from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { setNow } from "../../shared/format";
import { writeToLead } from "../../place/Conversation";
import { LEAD_ROW, taskRow } from "../../place/rows";
import { at, team } from "../people";
import type { Scene, Scenes } from "../scene";
import { card, tableForTwo } from "../table";
import {
  CHECKOUT,
  checkoutAt0930,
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
import { bookingPicture, checkoutPicture, emailPicture, floorPicture, tablePlanPicture } from "../task-pictures";
import { holdDecision, task41, task43Away, task43Handoffs, task44, task47, task50 } from "../task-others";
import { putSessions, type SampleSession } from "../task-sessions";
import { delivery } from "../task-parts";
import { BRANCH, interruptedLine, sessionOf, task42, termsLink, withMessage } from "../task42";

const texts: Record<string, string> = {
  "checkout-a": checkoutPicture("A"),
  "checkout-b": checkoutPicture("B"),
  "checkout-layout": checkoutPicture("layout"),
  "booking-a": bookingPicture(),
  "email-narrow": emailPicture(),
  "floor-plan": floorPicture(),
  "table-plan": tablePlanPicture(),
  "measured-b": "Layout shift with the keyboard opening: 0.02\nAllowed: 0.10",
  "42:A": patchAToB,
  "42:B": patchAToB,
  "41:A": patchAToB,
};

const sessions = {
  builder1At0930: {
    name: "Builder-1",
    title: "Finish mobile checkout",
    branch: BRANCH,
    since: "09:12",
    steps: [
      { title: "Read the approved layout", command: "open checkout-375.png" },
      { title: "Add the order summary", file: "src/checkout/OrderSummary.tsx" },
      { title: "Add the card fields", file: "src/checkout/CardFields.tsx" },
      { title: "Show the declined card", file: "src/checkout/DeclinedNotice.tsx" },
      { title: "Put the page together", file: CHECKOUT, line: 9 },
      { title: "Run the checkout tests", command: "pnpm test checkout" },
      {
        title: "Connect the Pay button to the payment call",
        why: "The button is off while a payment runs, so a retry cannot charge twice",
        file: CHECKOUT,
        line: 25,
        was: `      <button className="pay" onClick={pay}>`,
        wrote: `      <button
        className="pay"
        disabled={payment.busy}
        onClick={() => payment.submit(card)}
      >`,
        running: true,
      },
    ],
  },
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
  /** The one of them in front. */
  front?: string;
  dark?: boolean;
  /** The width of the panel; 400 when left out. */
  panel?: number;
  /** Before the task is opened, with the window as it was. */
  first?: () => void | Promise<void>;
  /** After the task was opened. */
  then?: () => void | Promise<void>;
}

function place(of: Place): Scene {
  const { time, detail, also = [], over, files, sessions: people, tabs = [], front, dark, panel = 400 } = of;
  const task = detail.card.id;
  return {
    factory: project(time, detail, over),
    tasks: Object.fromEntries([...also, detail].map((d) => [d.card.id, d])),
    texts,
    dark,
    open: async () => {
      setNow(at(time));
      useToolWindowLayout.setState((s) => ({ sizes: { ...s.sizes, right: panel } }));
      if (files) putFiles(files);
      if (people) await putSessions(people);
      for (const path of front ? [...tabs, front] : tabs)
        // oxlint-disable-next-line no-await-in-loop -- tabs open in this order
        await editorService().openFile(inRoot(path), { focus: false });
      // Without a file in front, the person comes from the board.
      if (!front) await executeAction("factory.board.open");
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
const look = (view: "overview" | "live", task = 42) => pickAgent(taskRow(task), { view });

const files42 = { [CHECKOUT]: checkoutAt1026, [PAY_FOOTER]: payFooter, [INSET]: insetAt1033 };

const building = (dark = false): Scene =>
  place({
    time: "09:30",
    detail: withMessage(task42("09:30"), "m1", {
      deliveries: [delivery("Builder-1", "Builder-1", "pickedUp", "09:12")],
    }),
    over: { decisions: [] },
    files: { ...files42, [CHECKOUT]: checkoutAt0930 },
    tabs: [CHECKOUT, PAY_FOOTER],
    front: CHECKOUT,
    sessions: [sessions.builder1At0930],
    dark,
  });

const testing = (dark = false, panel?: number): Scene =>
  place({
    panel,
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

/** Every task at work at once, each with a session of its own. */
const TABLE_PLAN = "src/floor/TablePlan.tsx";
const POLISH = "src/layout/header.css";
const others: SampleSession[] = [
  {
    name: "Builder-3",
    task: 43,
    title: "Table plan drag",
    branch: "factory/43-table-plan",
    since: "09:40",
    steps: [
      { title: "Read the floor plan", command: "open floor-plan.png" },
      {
        title: "Drop a table where it fits",
        file: TABLE_PLAN,
        line: 5,
        was: "    onMove(held.id, at);",
        wrote: `    const spot = snap(at, 40);
    if (overlaps(spot, held.id)) return putBack(held);
    onMove(held.id, spot);`,
        running: true,
      },
    ],
  },
  {
    name: "Builder-2",
    task: 44,
    title: "Payment recovery copy",
    branch: "factory/44-payment-copy",
    since: "09:32",
    steps: [
      {
        title: "Say what happened, and what to do",
        file: DECLINED,
        line: 6,
        was: `        Your card was declined.`,
        wrote: `        That card did not work. Your table is still held.`,
        running: true,
      },
    ],
  },
  {
    name: "Builder-1",
    task: 46,
    title: "Phone layout polish",
    branch: "factory/46-phone-layout",
    since: "10:01",
    steps: [
      {
        title: "Keep a long title on one line",
        file: POLISH,
        line: 7,
        wrote: `  overflow: hidden;
  text-overflow: ellipsis;`,
        running: true,
      },
    ],
  },
];
const otherFiles = {
  [TABLE_PLAN]: `export function TablePlan({ tables, onMove }: Props) {
  const [held, setHeld] = useState<Held | null>(null);

  function drop(at: Point) {
    if (!held) return;
    const spot = snap(at, 40);
    if (overlaps(spot, held.id)) return putBack(held);
    onMove(held.id, spot);
  }

  return (
    <div className="plan" onPointerUp={(e) => drop(pointIn(e))}>
      {tables.map((table) => (
        <Table key={table.id} table={table} onHold={setHeld} />
      ))}
    </div>
  );
}
`,
  [DECLINED]: declinedMessage.replace("Your card was declined.", "That card did not work. Your table is still held."),
  [POLISH]: `.header {
  padding: 0 12px;
  height: 48px;
}
.title {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}
`,
};
const allLive = (dark = false): Scene => {
  const testing = task42("10:10");
  const base = place({
    time: "10:10",
    detail: testing,
    files: { ...files42, ...otherFiles },
    tabs: [CHECKOUT],
    sessions: [sessions.tester1, ...others],
    dark,
    then: () => pickAgent(LEAD_ROW, { view: "all" }),
  });
  const { factory } = base;
  return {
    ...base,
    factory: factory && {
      ...factory,
      decisions: [holdDecision],
      members: factory.members.map((m) => {
        const session = others.find((o) => o.name === m.name);
        return session
          ? { ...m, task: session.task!, session: sessionOf(m.name), state: "working" as const, branch: session.branch }
          : m;
      }),
    },
  };
};

export const taskScenes: Scenes = {
  AllLive: () => allLive(),
  AllLiveDark: () => allLive(true),
  TaskPlanned: () => place({ time: "10:10", detail: task47() }),
  TaskBuilding: () => building(),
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
      then: () => look("live"),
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
  TaskHistory: () =>
    place({
      time: "10:58",
      detail: task42("10:58"),
      then: async () => {
        await executeAction("factory.task.history", { task: 42 });
      },
    }),
  TaskDone: () => place({ time: "10:10", detail: task41() }),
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
  TaskSmall: () => testing(false, 320),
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
