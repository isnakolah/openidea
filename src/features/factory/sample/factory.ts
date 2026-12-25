/** The ordering app as Work › Factory shows it on 22 December, 15:12: its team, what it may do, and what it answers. */
import type {
  Delegation,
  FactoryAction,
  FactorySnapshot,
  Health,
  ManualEdit,
  Member,
  Message,
  RoleSetup,
  TaskCard,
  Version,
} from "@/platform/ipc";
import type { FactoryClient } from "../client";
import { now } from "../shared/format";
import { orders } from "./board";
import { currentScene, type Scene } from "./current";
import { waitingIn } from "./health";
import { afterCleanup, inFactory } from "./limits";
import { ownEdits } from "./manage";
import { at, member } from "./people";
import { aboutGuest, newWording, TWO_SENTENCES } from "./rules";
import { leadChange, message } from "./table";
import { leadTalk } from "./talk";
import { delivery, grant } from "./task-parts";

const HIGH = "high";
const role = (of: RoleSetup["role"], model: string, over: Partial<RoleSetup> & Pick<RoleSetup, "when">): RoleSetup => ({
  role: of,
  count: 1,
  provider: "claude",
  model,
  effort: HIGH,
  fallback: [],
  responsibility: member(of, 1).responsibility,
  tools: [],
  ...over,
});

/** The team with its Committer, who has each hand-over before a Tester does. */
export const teamOfOrders = (): RoleSetup[] => [
  role("lead", "claude-opus-5-6", { when: "Always on" }),
  role("builder", "claude-opus-5-6", { count: 3, when: "When there is work", fallback: ["claude-sonnet-5-6"] }),
  role("committer", "claude-sonnet-5-6", { when: "Every hand-over", fallback: ["claude-haiku-5-5"] }),
  role("tester", "claude-sonnet-5-6", {
    count: 2,
    effort: "medium",
    when: "When there is work",
    fallback: ["claude-haiku-5-5"],
  }),
  role("reviewer", "claude-sonnet-5-6", { when: "When asked", fallback: ["claude-opus-5-6"] }),
];

export const delegationOfOrders = (): Delegation => ({
  ...orders().delegation,
  goal: "Usable checkout and menu",
  mayChange: ["src/orders/**", "src/menu/**", "tests/**"],
  byRequest: ["src/layout/**", "src/shared/**"],
  protected: ["src/payments/rules/**"],
  alwaysAsk: ["Payment rules", "Publishing", "Changes to the API"],
  commit: {
    never: [".openidea/**", ".env*", "*.pem", "*.key", "test-results/**", "tmp/**"],
    largerThanKb: 1024,
    group: "concern",
    message: "history",
    lastLine: "nothing",
  },
  ownFiles: "keptOut",
});

/** What the Lead decided lately; the two moves can be taken back. */
const lately = () => [
  leadChange("lately-3", at("14:02"), "Moved CRT-741 ahead of #44", "It was raised to High in Jira", { task: 45 }),
  leadChange("lately-2", at("13:05"), "Opened one more file for #49", "The queue needs the shared clock", {
    task: 49,
    undoable: false,
  }),
  leadChange("lately-1", at("11:20"), "Moved CRT-719 behind CRT-733", "The email needs the refusal text", { task: 47 }),
];

/** Access the Lead gave for one attempt: the first is still open. */
const grantsOfOrders = () => [
  grant("access-45", 45, "Tester-1", "chromium", "Slow connections need a real browser.", "14:18", {
    action: "Run",
    state: "active",
    until: "until this run ends",
    answeredMs: at("14:18"),
    answeredBy: "Lead",
    used: "2 of 5 checks so far",
  }),
  grant("access-49", 49, "Builder-1", "src/shared/Clock.cs", "The queue needs the shared clock.", "13:04", {
    action: "Edit",
    state: "ended",
    answeredMs: at("13:05"),
    endedMs: at("13:40"),
    answeredBy: "Lead",
    used: "1 file changed, its tests pass",
  }),
  grant("access-48", 48, "Builder-4", "src/layout/Shell.razor", "The frame decides the width.", "11:31", {
    action: "Edit",
    state: "ended",
    answeredMs: at("11:32"),
    endedMs: at("12:10"),
    answeredBy: "Lead",
    used: "1 file changed",
  }),
  grant("access-44", 44, "Builder-3", "src/payments/Pay.razor", "The Pay button moves when the plan zooms.", "10:52", {
    action: "Edit",
    state: "denied",
    answeredMs: at("10:54"),
    answeredBy: "Lead",
    note: "Not needed after all",
  }),
  {
    ...grant("access-46", 46, "Builder-2", "src/layout/Footer.razor", "The footer covers Pay.", "14:19", {
      action: "Edit",
      state: "revoked",
      answeredBy: "Lead",
      used: "Undone, its tests failed",
    }),
    askedMs: at("14:19", -1),
    answeredMs: at("14:20", -1),
    endedMs: at("14:45", -1),
  },
];

const versions = (cards: readonly TaskCard[]): Version[] =>
  cards
    .filter((c) => c.state === "done" && c.version !== null && !c.mirror)
    .map((c, i) => ({
      number: c.version!,
      task: c.id,
      title: c.title,
      commit: c.pullRequest?.mergeCommit ?? "8c1f0aa",
      atMs: c.sinceMs,
      current: i === 0,
      playable: true,
      restores: null,
      neededBy: [],
    }));

const edits = (): ManualEdit[] => ownEdits.map((e) => ({ ...e, worktree: "/dev/orders", suggestion: 45 }));

/** Three Builders are at work here: #44 and #48 are with theirs again. */
const WITH_BUILDER: Record<number, Partial<TaskCard>> = {
  44: { state: "building", order: 1 },
  48: { state: "building", order: 2 },
  43: { people: ["Reviewer-1"] },
  52: { people: ["Reviewer-1"] },
};

/** Who is at work has the model its role has here. */
const MODELS: Partial<Record<Member["role"], string>> = {
  lead: "Opus 5.6",
  builder: "Opus 5.6",
  tester: "Sonnet 5.6",
  reviewer: "Sonnet 5.6",
};

/** `health`: what waits there is counted on the tab, in the list of sections and by the Lead. */
export function ordersFactory(health: Health, over: Partial<FactorySnapshot> = {}, full = false): FactorySnapshot {
  const base = orders();
  const cards = base.cards.map((c) => ({ ...c, ...WITH_BUILDER[c.id] }));
  return {
    ...base,
    cards,
    members: base.members.map((m) => ({ ...m, model: MODELS[m.role] ?? m.model })),
    ...inFactory(base, full),
    limits: { ...inFactory(base, full).limits, reviewMs: at("09:00", 17) },
    team: teamOfOrders(),
    delegation: delegationOfOrders(),
    grants: grantsOfOrders(),
    plan: { ...base.plan, changes: lately() },
    unassigned: edits(),
    versions: versions(cards),
    healthWaiting: health.suggestions.length + (health.proposals?.length ?? 0),
    rulesInEffect: health.rules.length,
    leadTalk: leadTalk(health.suggestions.length),
    ...over,
  };
}

/** Loaded on demand: the store reads the sample. */
const readAgain = async () => (await import("../store")).refreshFactory();

/** Puts `next` in the scene at a new revision; the receipt of the change that made it. */
function put(scene: Scene, next: FactorySnapshot) {
  scene.factory = { ...next, revision: next.revision + 1 };
  return { revision: scene.factory.revision, task: null, message: null, made: null, next: null, repeated: false };
}

/** How long the Lead reads what was written under Health. */
const READING = 900;
const NOTED =
  "I looked at the record and changed nothing. Say what should happen instead, and I write it down as a rule for you to read.";

/** The Lead's answer: new words for the rule about guests, or a question. */
function answerHealth(scene: Scene, asked: Message) {
  const { factory, health } = scene;
  if (!factory || !health) return;
  const id = `${asked.id}-answer`;
  const rule = asked.about?.of === aboutGuest.id ? health.rules.find((r) => r.id === aboutGuest.id) : undefined;
  if (rule) {
    const proposal = { ...newWording(asked.id, now(), asked.text), before: rule.text ?? rule.title };
    const others = (health.proposals ?? []).filter((p) => p.rule !== rule.id);
    scene.health = { ...health, proposals: [...others, proposal] };
  }
  const talk = factory.leadTalk.map((m) =>
    m.id === asked.id
      ? { ...m, deliveries: m.deliveries.map((d) => ({ ...d, state: "answered" as const, answer: id })) }
      : m,
  );
  const answer = message(id, "Lead", now(), rule ? TWO_SENTENCES : NOTED, { kind: "told", replyTo: asked.id });
  put(scene, {
    ...factory,
    leadTalk: [...talk, answer],
    healthWaiting: waitingIn(scene),
  });
}

/** The Lead has it at once, and answers a moment later. */
function deliver(scene: Scene) {
  const factory = scene.factory!;
  const asked = factory.leadTalk.at(-1)!;
  const picked = delivery("Lead", "Lead", "pickedUp", "15:12", { atMs: now() });
  scene.factory = { ...factory, leadTalk: [...factory.leadTalk.slice(0, -1), { ...asked, deliveries: [picked] }] };
  setTimeout(() => {
    if (currentScene() !== scene) return;
    answerHealth(scene, asked);
    void readAgain();
  }, READING);
}

const isAboutHealth = (action: FactoryAction) => action.type === "askLead" && action.about?.place === "health";

/** What the Factory view sends and the sample's client leaves to the scene: the delegation, a cleanup, a word under Health. */
export const factoryAnswers: Partial<FactoryClient> = {
  async act(action) {
    const scene = currentScene();
    const factory = scene?.factory;
    if (!scene || !factory) return this.act!(action);
    switch (action.type) {
      case "setDelegation":
        return put(scene, { ...factory, delegation: action.delegation });
      case "cleanUp": {
        const { cleanup } = scene;
        if (!cleanup) return this.act!(action);
        const old = action.oldSaved ? (cleanup.oldSavedBytes ?? 0) : 0;
        const receipt = { ...cleanup, atMs: now(), freedBytes: cleanup.freedBytes + old };
        scene.cleanup = {
          ...cleanup,
          freedBytes: 0,
          reclaimed: [],
          leftAlone: cleanup.leftAlone.map((l) =>
            old > 0 && l.what === "Saved uncommitted files" ? { ...l, bytes: (l.bytes ?? 0) - old } : l,
          ),
          oldSavedBytes: old > 0 ? null : (cleanup.oldSavedBytes ?? null),
        };
        return put(scene, { ...factory, usage: afterCleanup(factory.usage, receipt, receipt.atMs) });
      }
      default: {
        const receipt = await this.act!(action);
        if (isAboutHealth(action) && currentScene() === scene) deliver(scene);
        return receipt;
      }
    }
  },
};
