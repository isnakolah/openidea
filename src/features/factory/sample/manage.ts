/** Table for Two two days on, 24 December: what it remembers, learned, cleaned up and may use. */
import type {
  CleanupReceipt,
  FactorySnapshot,
  GoalMet,
  Grant,
  Lesson,
  ManualEdit,
  MemoryHit,
  ResumeReport,
  Retro,
  Skill,
  SkillVersion,
  TaskDetail,
  Usage,
} from "@/platform/ipc";
import { at, busy, member, team } from "./people";
import { card, columns, decision, landed, leadChange, message, meter, tableForTwo } from "./table";
import { grant } from "./task-parts";
import { task42 } from "./task42";

const GB = 1e9;

/** 10:10 with a record behind it and the disk question open. */
export const usage = (): Usage => ({
  spendUsd: meter(21, 60, { reserved: 28, enforced: false }),
  cpuCores: meter(5, 8, { reserved: 6, peak: 7 }),
  memoryGb: meter(11, 16, { reserved: 13, peak: 13.4 }),
  diskGb: meter(18, 40, { reserved: 26, peak: 19, enforced: false }),
  record: [
    {
      atMs: at("02:10", -1),
      kind: "cleanup",
      text: "Cleaned up the worktrees of #36 and #37",
      task: 37,
      bytes: 2.2 * GB,
    },
    {
      atMs: at("08:50"),
      kind: "peak",
      text: "Disk reached 19 GB while #41 was built for the last time",
      task: 41,
      bytes: null,
    },
    {
      atMs: at("09:41"),
      kind: "peak",
      text: "Memory reached 13.4 GB with 3 Builders and 2 Testers at work",
      task: null,
      bytes: null,
    },
    {
      atMs: at("10:01"),
      kind: "wait",
      text: "A fourth Builder waits for memory. It needs about 4 GB",
      task: null,
      bytes: null,
    },
  ],
  byTask: [
    { task: 41, title: "Booking form", usd: 3.2, estimate: false, done: true },
    { task: 40, title: "Menu page", usd: 4.05, estimate: false, done: true },
    { task: 38, title: "Home page", usd: 2.1, estimate: false, done: true },
    { task: 37, title: "Site header and footer", usd: 1.4, estimate: false, done: true },
    { task: 36, title: "Table and booking records", usd: null, estimate: false, done: true },
    { task: 47, title: "Email confirmation", usd: 4, estimate: true, done: false },
  ],
  days: [
    { day: "2026-12-19", usd: 3.7, peakCpu: 4, peakMemoryGb: 8.1, peakDiskGb: 9 },
    { day: "2026-12-20", usd: 3.5, peakCpu: 6, peakMemoryGb: 10.4, peakDiskGb: 13 },
    { day: "2026-12-21", usd: 5.6, peakCpu: 7, peakMemoryGb: 12.2, peakDiskGb: 16 },
    { day: "2026-12-22", usd: 8.2, peakCpu: 7, peakMemoryGb: 13.4, peakDiskGb: 19 },
  ],
  suggestion: "#47 Email confirmation: about $4, based on #40 and #41.",
});

export const diskQuestion = decision("limit-disk-1", "Raise disk from 40 to 60 GB?", at("10:04"), {
  kind: "limit",
  task: 52,
  why: "#52 Staff view of the day needs about 16 GB. With the 26 GB reserved, that passes 40 GB. Only #52 waits for this.",
  options: [
    { id: "raise", label: "Raise to 60 GB", detail: null, recommended: false },
    { id: "no", label: "Not now", detail: "#52 keeps waiting.", recommended: false },
  ],
  blocks: [52],
});

export const grants = (): Grant[] => [
  grant("g45", 45, "Tester-2", "atlas", "Slow-connection runs need a real browser.", "10:31", {
    action: "Start a browser on",
    state: "active",
    until: "End of this run, 11:15 at the latest",
    answeredMs: at("10:31"),
    used: "1 of 3 measurements so far",
  }),
  grant("g42", 42, "Builder-1", "src/layout/keyboardInset.ts", "Pay is hidden by the keyboard.", "10:26", {
    action: "Edit",
    state: "ended",
    until: "Ended at handoff",
    answeredMs: at("10:26"),
    endedMs: at("10:41"),
    used: "1 file changed. The shared layout tests passed.",
  }),
  grant("g44b", 44, "Builder-2", "src/payments/charge.ts", "To change what a declined card says.", "10:05", {
    action: "Edit",
    state: "denied",
    answeredMs: at("10:06"),
    endedMs: null,
    note: "Never used. The wording stayed in checkout.",
    used: null,
  }),
  grant("g44a", 44, "Builder-2", "src/layout/MessageBar.tsx", "The message needs two lines.", "09:42", {
    action: "Edit",
    state: "revoked",
    until: "Ended early",
    answeredMs: at("09:42"),
    endedMs: at("10:17"),
    used: "1 file changed, then undone. Shared layout tests failed.",
  }),
];

export const delegated = () => {
  const base = tableForTwo();
  return {
    delegation: { ...base.delegation, goal: "Usable mobile checkout", mayChange: ["src/checkout/**", "tests/**"] },
    plan: {
      ...base.plan,
      changes: [
        leadChange(
          "c3",
          at("10:26"),
          "Gave Builder 1 one shared file on #42",
          "The checkout component alone cannot keep Pay visible.",
          { task: 42, undoable: false },
        ),
        leadChange(
          "c2",
          at("10:16"),
          "Approved #48 Regression test",
          "Check 2 failed on #42. A test stops it from coming back. Small, inside the goal.",
          { task: 48 },
        ),
        leadChange("c1", at("09:20"), "Moved #53 behind #52", "The staff view needs the opening hours only later.", {
          task: 53,
        }),
      ],
    },
  };
};

export const ownEdits: ManualEdit[] = [
  {
    id: "edit-menu",
    files: ["src/menu/MenuList.css"],
    added: 4,
    removed: 1,
    atMs: at("10:31"),
    worktree: "/home/factory/table-for-two",
    task: null,
    suggestion: 46,
  },
];

/** #42 after a wider footer and new words were written into its worktree by hand. */
export const withOwnEdit = (detail: TaskDetail): TaskDetail => ({
  ...detail,
  messages: [
    ...detail.messages,
    message(
      "edit-footer",
      "You",
      at("10:37"),
      "You edited 2 files: src/checkout/PayFooter.tsx, src/checkout/PayFooter.css",
      {
        kind: "manualEdit",
        round: 2,
        deliveries: [
          {
            id: "edit-footer-Builder-1",
            to: "Builder-1",
            member: "Builder-1",
            state: "forInformation",
            atMs: at("10:37"),
            reason: null,
            answer: null,
            attempts: 0,
          },
        ],
      },
    ),
  ],
});

export const restarted: ResumeReport = {
  downMs: at("03:02", 2),
  upMs: at("03:05", 2),
  reason: "atlas was updated and started again.",
  tasks: [
    {
      task: 43,
      title: "Table plan drag",
      member: "Builder-3",
      saved: "Step 2 of 6, saved 03:01",
      cutOff: "Nothing",
      resumedAt: "Step 3",
    },
  ],
  kept: ["One message on #43 for Tester 2. It was delivered at 03:07, once."],
  redone: [],
  held: [],
};

export const editTexts = {
  footer: `diff --git a/src/checkout/PayFooter.tsx b/src/checkout/PayFooter.tsx
--- a/src/checkout/PayFooter.tsx
+++ b/src/checkout/PayFooter.tsx
@@ -11,8 +11,8 @@
 export function PayFooter({ phone }: Props) {
   return (
-    <footer className="pay-footer">
+    <footer className="pay-footer" id="help">
       <span>Questions? Call {phone}</span>
-      <Link to="/terms">Terms</Link>
+      <Link to="/terms">Booking terms</Link>
     </footer>
   );
 }
diff --git a/src/checkout/PayFooter.css b/src/checkout/PayFooter.css
--- a/src/checkout/PayFooter.css
+++ b/src/checkout/PayFooter.css
@@ -8,5 +8,5 @@
 .pay-footer {
   position: static;
-  padding: 8px 12px;
+  padding: 12px 16px;
   justify-content: space-between;
 }
`,
  "edit-menu": `diff --git a/src/menu/MenuList.css b/src/menu/MenuList.css
--- a/src/menu/MenuList.css
+++ b/src/menu/MenuList.css
@@ -12,5 +12,8 @@
 .menu-list {
   display: grid;
-  gap: 8px;
+  gap: 12px;
+  padding: 0 16px;
+  scroll-margin-top: 64px;
+  align-items: start;
 }
`,
};

/** What a cleanup at 10:10 would take. */
export const cleaning = (): CleanupReceipt => ({
  atMs: at("10:10"),
  freedBytes: 6.1 * GB,
  reclaimed: [
    { what: "Worktree tft-41", why: "#41 is done and version 6 holds all of its files", bytes: 1.4 * GB },
    { what: "Worktree tft-40", why: "#40 is done and version 5 holds all of its files", bytes: 1.2 * GB },
    { what: "Build caches", why: "Nothing used them for a day", bytes: 3.5 * GB },
  ],
  kept: [{ what: "Versions, proof and conversations", why: "They are never cleaned up", bytes: null }],
  leftAlone: [
    { what: "Worktree tft-43", why: "Builder 3 is at work in it", bytes: null },
    { what: "Shared dependency cache", why: "In use by 3 worktrees", bytes: null },
  ],
});

const DAY3 = 2;
const HOUR = 3_600_000;

/** What the team remembers: one lesson that helped, one that nobody was told yet. */
export const lessons = (): Lesson[] => [
  {
    id: "l1",
    text: "At 375 px a fixed footer covers the last button. Leave its height free below the form.",
    why: "#42 came back once: the footer covered Pay.",
    paths: ["src/checkout/**"],
    task: 42,
    by: "Factory",
    atMs: at("11:08"),
    given: [44, 46],
    cameBack: [],
    retired: false,
  },
  {
    id: "l2",
    text: "Photos of the menu load slowly on a phone. Check them on a slow connection.",
    why: "#45 fixed what #40 was accepted with.",
    paths: ["src/menu/**"],
    task: 45,
    by: "Lead",
    atMs: at("15:20"),
    given: [],
    cameBack: [],
    retired: false,
  },
];

export const met = (): GoalMet => ({
  atMs: at("16:35", DAY3),
  by: "Lead",
  note: "#56 booked a table and paid on a phone, start to end.",
  version: 14,
  items: [
    { text: "Booking", tasks: [41, 44], note: null },
    { text: "Deposit", tasks: [42, 50], note: "Tried with a declined card, too." },
    { text: "Confirmation", tasks: [47], note: null },
  ],
});

/** The board on 24 December, 09:15. */
export function later(over: Partial<FactorySnapshot> = {}): FactorySnapshot {
  const base = tableForTwo();
  const line = (text: string) => ({ text, task: null, message: null, atMs: null });
  return {
    ...base,
    revision: 204,
    host: { ...base.host, asOfMs: at("09:15", DAY3) },
    columns: columns({ building: 3, testing: 2, needsYou: 3 }),
    decisions: [],
    flow: { ...base.flow, doneToday: 0, sentBack: 0 },
    cards: [
      card(52, { next: true, line: "Next. Needs the booking list from #41." }),
      card(53, { order: 1, line: "Later, before polish." }),
      card(51, { order: 2, line: "After the release." }),
      card(43, {
        state: "building",
        checksTotal: 0,
        line: "Dragging a table onto the floor plan.",
        people: ["Builder-3"],
        sinceMs: at("08:20", DAY3),
      }),
      card(47, {
        state: "building",
        order: 1,
        checksTotal: 0,
        line: "Writing the message guests get.",
        people: ["Builder-2"],
        sinceMs: at("08:41", DAY3),
      }),
      card(48, {
        state: "testing",
        line: "Running on candidate A.",
        people: ["Tester-1"],
        checksTotal: 2,
        checksPassed: 1,
        candidate: "A",
        sinceMs: at("09:07", DAY3),
      }),
      landed(46, 10, 1.9, at("17:12", 1), { people: ["Builder-1", "Tester-2"] }),
      landed(45, 9, 1.6, at("11:40", 1), { order: 1, people: ["Builder-1", "Tester-2"] }),
      landed(44, 8, 2.75, at("14:20"), { order: 2, people: ["Builder-2", "Tester-1"] }),
      landed(42, 7, 4.1, at("10:58"), { order: 3, people: ["Builder-1", "Tester-1"] }),
      landed(41, 6, 3.2, at("08:52"), { order: 4 }),
      landed(40, 5, 4.05, at("16:20", -1), { order: 5 }),
      landed(38, 4, 2.1, at("15:05", -2), { order: 6 }),
    ],
    members: team.map((m) =>
      m.name === "Builder-3"
        ? { ...m, sinceMs: at("08:20", DAY3) }
        : m.name === "Builder-2"
          ? member("builder", 2, { ...busy(47, "Email confirmation", "08:41"), sinceMs: at("08:41", DAY3) })
          : m.name === "Tester-1"
            ? { ...m, ...busy(48, "Regression test", "09:07"), sinceMs: at("09:07", DAY3) }
            : m.role === "builder" || m.role === "tester"
              ? { ...m, state: "idle" as const, task: null, activity: null, sinceMs: null }
              : m,
    ),
    briefing: {
      atMs: at("09:05", DAY3),
      sinceMs: at("17:30", 1),
      now: [line("2 building, 1 in testing.")],
      since: [line("Since yesterday 17:30: #46 is done.")],
      next: [line("#52 Staff view of the day.")],
      watch: [],
      needsYou: [],
    },
    versions: [
      [10, 46, "Phone layout polish", "a90c2e1", at("17:12", 1)],
      [9, 45, "Menu photos load fast", "71fe0b3", at("11:40", 1)],
      [8, 44, "Payment recovery copy", "c04d9aa", at("14:20")],
      [7, 42, "Finish mobile checkout", "e2b7a90", at("10:58")],
      [6, 41, "Booking form", "8c1f0aa", at("08:52")],
      [5, 40, "Menu page", "51d2be3", at("16:20", -1)],
      [4, 38, "Home page", "e07a9c4", at("15:05", -2)],
    ].map(([number, task, title, commit, atMs]) => ({
      number: number as number,
      task: task as number,
      title: title as string,
      commit: commit as string,
      atMs: atMs as number,
      current: number === 10,
      playable: true,
      restores: null,
      neededBy: number === 6 ? [7] : [],
    })),
    ...over,
  };
}

/** #42 after its worktree went: cleaned up, or made again without its dependencies. */
export function task42Later(state: "reclaimed" | "ready"): TaskDetail {
  const detail = task42("10:58");
  return {
    ...detail,
    workspace: {
      state,
      path: state === "ready" ? "~/factory/tft-42" : null,
      branch: "factory/42-mobile-checkout",
      note:
        state === "ready"
          ? "Dependencies are not installed: the package registry could not be reached from atlas at 09:17. The code can be read and edited; running the page needs the install."
          : null,
      running: null,
    },
    cleanup: {
      atMs: at("02:10", 1),
      freedBytes: 1.3 * GB,
      reclaimed: [
        { what: "Worktree tft-42", why: "#42 is done and version 7 holds all of its files", bytes: 1.3 * GB },
      ],
      kept: [
        { what: "Conversation", why: "Every message, from 09:12 to 10:58", bytes: null },
        { what: "Proof", why: "2 recordings, the screenshot, the measurements", bytes: null },
        { what: "Transcripts", why: "Lead, Builder 1, Tester 1, Designer", bytes: null },
        { what: "Version 7", why: "The recovery point on main", bytes: null },
      ],
      leftAlone: [
        { what: "Worktree tft-43", why: "Builder 3 has uncommitted work in it", bytes: null },
        { what: "Worktree tft-46", why: "You edited a file in it", bytes: null },
        { what: "Shared dependency cache", why: "In use by 2 worktrees", bytes: null },
      ],
    },
  };
}

const hit = (
  id: string,
  kind: MemoryHit["kind"],
  text: string,
  who: string | null,
  task: number | null,
  atMs: number,
  over: Partial<MemoryHit> = {},
): MemoryHit => ({
  id,
  kind,
  text,
  who,
  task,
  taskTitle: task === 42 ? "Finish mobile checkout" : task === 38 ? "Home page" : null,
  atMs,
  message: null,
  partial: false,
  why: ["In the text"],
  ...over,
});

/** The message of #42 in which Tester 1 sent candidate A back. */
export function footerHits(): MemoryHit[] {
  const said = task42("10:58").messages.filter((m) => /footer/i.test(m.text));
  const best = said.find((m) => m.author === "Tester-1" && m.atMs >= at("10:14")) ?? said[0];
  return [
    hit(
      "message:best",
      "message",
      "The footer covers Pay at 375 px. Recording attached.",
      "Tester-1",
      42,
      at("10:14"),
      { message: best?.id ?? null },
    ),
    hit(
      "message:asked",
      "message",
      "At 375 px the footer is fixed to the bottom and covers Pay.",
      "Tester-1",
      42,
      at("10:09"),
      {
        message: said.find((m) => m.author === "Tester-1" && m !== best)?.id ?? null,
      },
    ),
    hit("design:layout", "design", "Footer scrolls, never fixed", "Designer", 42, at("10:24"), {
      why: ["In the text", "Changes checkout-375-annotated.png"],
    }),
    hit(
      "message:38",
      "message",
      "The footer uses the same spacing as the header now.",
      "Builder-2",
      38,
      at("15:20", -3),
      {
        why: ["In the text", "Builder-1 took over from Builder-2 later"],
      },
    ),
    hit("version:old", "version", "Add site footer with phone number", null, null, at("12:00", -19), { partial: true }),
  ];
}

export const buildRetro = (): Retro => ({
  id: "retro-build",
  title: "Build",
  fromMs: at("09:00", -4),
  toMs: at("09:20", DAY3),
  askedBy: "You",
  done: 7,
  time: [
    { what: "Building", ms: 7 * HOUR + 40 * 60_000 },
    { what: "Testing", ms: 2 * HOUR + 10 * 60_000 },
    { what: "Waiting for a Tester", ms: 52 * 60_000 },
    { what: "Fixing returns", ms: 41 * 60_000 },
  ],
  returns: [
    {
      text: "#42 once: layout at 375 px. The footer covered Pay. 41 minutes from the failed check to six of six.",
      task: 42,
      message: null,
      atMs: null,
    },
  ],
  foundLate: [
    {
      text: "#40 was accepted with slow photos. #45 fixed them a day later. #40 had no check for loading time.",
      task: 40,
      message: null,
      atMs: null,
    },
  ],
  models: [
    { work: "Medium tasks", model: "Sonnet 5.6, high effort", tasks: [40, 41, 42, 44], sentBack: 1, costUsd: 14.1 },
    { work: "Small tasks", model: "Sonnet 5.6, medium effort", tasks: [38, 45, 46], sentBack: 0, costUsd: null },
  ],
  proposals: [
    {
      id: "p1",
      title: "Run a 375 px check on every checkout change",
      why: "The Builder runs it before asking for a Tester. On #42 it would have caught the footer before Testing and saved one return, 41 minutes.",
      from: [42],
      approved: null,
      effect: null,
    },
    {
      id: "p2",
      title: "Add a loading time check to every page with photos",
      why: "It would have caught the slow menu photos before #40 was accepted.",
      from: [40, 45],
      approved: null,
      effect: null,
    },
    {
      id: "p3",
      title: "Keep one Tester free while a High card is being built",
      why: "It would have removed most of the 52 minutes of waiting.",
      from: [44, 46],
      approved: null,
      effect: null,
    },
  ],
  earlier: [
    {
      id: "p0",
      title: "Compare every checkout change at 1280 px",
      why: "Approved on 14 December.",
      from: [],
      approved: true,
      effect:
        "4 checkout tasks, 0 layout returns at that width. The return on #42 was at 375 px, which it does not cover.",
    },
  ],
  costs: [],
  limitsHit: [],
  access: [],
});

const seen = (digest: string, atMs: number, note: string, active = false): SkillVersion => ({
  digest,
  atMs,
  note,
  active,
});

const skill = (name: string, description: string, folder: string, over: Partial<Skill> = {}): Skill => ({
  id: `${over.source ?? "project"}:${folder}/${name}`,
  name,
  description,
  source: "project",
  folder,
  roles: [],
  digest: "1f3a9c2",
  enabled: true,
  byNameOnly: false,
  collidesWith: [],
  update: null,
  versions: [seen("1f3a9c2", at("09:00", -7), `Found in ${folder}`, true)],
  unsupported: [],
  usedBy: [],
  uses: [],
  ...over,
});

const layoutDiff = `--- SKILL.md
+++ SKILL.md
@@ -12,3 +12,4 @@
 ## Widths to measure
-- 375 px
+- 375 px, with the keyboard closed and open
+- 320 px
 - 768 px
@@ -20,1 +21,2 @@
 Record the run.
+Fail if a fixed bar covers a button.
`;

/** `updated`: the new version of mobile-layout-check is in use. */
export function skills(updated = false): Skill[] {
  const verify = ["project:.agents/skills/verify", "project:.claude/skills/verify"] as const;
  const three = seen("4e7a09c", at("16:00", -5), "Read and approved by you", !updated);
  const two = seen("d20c5b8", at("10:00", -7), "Found in .agents/skills");
  return [
    skill("verify", "Runs the tests and checks the types", ".agents/skills", {
      enabled: false,
      collidesWith: [verify[1]],
    }),
    skill("verify", "Runs the tests only", ".claude/skills", { enabled: false, collidesWith: [verify[0]] }),
    skill("mobile-layout-check", "Measures a page at phone widths and records the proof.", ".agents/skills", {
      roles: ["tester"],
      digest: updated ? "b61f0e2" : "4e7a09c",
      update: updated ? null : layoutDiff,
      versions: [
        two,
        three,
        seen("b61f0e2", at("09:02", DAY3), updated ? "Read and approved by you" : "Waits for your review", updated),
      ],
      usedBy: [38, 40, 42, 45, 46],
      uses: [
        { task: 38, member: "Tester-1", digest: "d20c5b8", atMs: at("14:20", -6) },
        { task: 40, member: "Tester-2", digest: "4e7a09c", atMs: at("15:35", -1) },
        { task: 42, member: "Tester-1", digest: "4e7a09c", atMs: at("10:55") },
      ],
    }),
    skill("guest-copy", "The wording rules for messages guests read.", ".claude/skills", {
      roles: ["builder", "designer"],
      usedBy: [44],
    }),
    skill("booking-data", "Fills the database with sample bookings.", ".agents/skills", {
      roles: ["builder", "tester"],
      byNameOnly: true,
      usedBy: [41],
    }),
    skill("plain-words", "Short, plain sentences in everything the team writes.", "~/.claude/skills", {
      source: "personal",
      usedBy: [38, 40, 41, 42],
    }),
    skill("pr", "Writes the text of a pull request.", "~/.claude/skills", {
      source: "personal",
      roles: ["lead"],
      byNameOnly: true,
    }),
    skill("tidy-imports", "Sorts imports in the files you name.", "~/.claude/skills", {
      source: "personal",
      enabled: false,
    }),
  ];
}
