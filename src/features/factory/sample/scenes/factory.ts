/**
 * Work › Factory: `/?factory=Factory` with Health, and the others with its rules and what the Lead proposes, the
 * limits, the team, access, a cleanup, and a factory that the version before this one left.
 */
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot, Health, Retro, TaskCard } from "@/platform/ipc";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { setNow } from "../../shared/format";
import { orders } from "../board";
import type { Scene, Scenes } from "../current";
import { factoryAnswers, ordersFactory } from "../factory";
import { health as earlierHealth, leftOut, sevenDays, waitingIn, withCheckAdded } from "../health";
import { cleanupWithSaved, inUse, ordersCleanup } from "../limits";
import { buildRetro, editTexts, skills } from "../manage";
import { at } from "../people";
import {
  aboutGuest,
  GUEST,
  lookBack,
  manyRules,
  newRule,
  newWording,
  PAYMENTS,
  PAYMENTS_REWORDED,
  rules,
  TOO_LONG,
} from "../rules";
import { card, landed } from "../table";
import { offer, OLDER_ONLY } from "../models";
import { healthTalk, leadTalk } from "../talk";
import { delivery, detailOf, say } from "../task-parts";
import type { SectionId } from "../../manage/sections";

const NOW = "15:12";

/** Loaded on demand: the pages read the sample. */
const healthPage = () => import("../../manage/health/state");
const manage = () => import("../../manage/state");

/** `find` once the page has drawn it; nothing after two seconds. */
async function drawn<T extends Element>(find: () => T | null): Promise<T | null> {
  const until = performance.now() + 2000;
  let found = find();
  while (!found && performance.now() < until) {
    // oxlint-disable-next-line no-await-in-loop -- polls until the page has drawn it
    await new Promise((next) => setTimeout(next, 16));
    found = find();
  }
  return found;
}
const drawnAt = (selector: string) => drawn(() => document.querySelector<HTMLElement>(selector));

/** Brings the rules to the top of the page. */
async function toRules() {
  const first = await drawnAt("[data-rule]");
  first?.closest("section")?.scrollIntoView({ block: "start" });
}

interface Shown {
  health?: Health;
  retros?: Retro[];
  /** Memory is at its limit. */
  full?: boolean;
  light?: boolean;
  /** Only the page, without the Lead's window. */
  alone?: boolean;
  /** What stands in the Lead's window; the usual talk without it. */
  talk?: FactorySnapshot["leadTalk"];
  over?: Partial<Scene>;
}

/** Made yesterday evening, with three proposals nobody has answered. */
const proposing = (): Retro => ({ ...buildRetro(), fromMs: at("09:00", -8), toMs: at("17:20", -1) });

/** The same after a no to the first one. */
const declining = (): Retro => {
  const retro = proposing();
  return { ...retro, proposals: retro.proposals.map((p, i) => (i === 0 ? { ...p, approved: false } : p)) };
};

/** `open` runs when Health is there, which every scene of the Factory view starts from. */
function scene(
  { health = ruled(), retros = [lookBack()], full = false, light = false, alone = false, talk, over }: Shown,
  open?: () => unknown,
): Scene {
  setNow(at(NOW));
  return {
    factory: ordersFactory(
      health,
      { healthWaiting: waitingIn({ health, retros }), leadTalk: talk ?? leadTalk(waitingIn({ health, retros })) },
      full,
    ),
    health,
    retros,
    skills: skills(true),
    cleanup: ordersCleanup(),
    texts: editTexts,
    answers: factoryAnswers,
    dark: !light,
    light,
    ...over,
    open: async () => {
      setNow(at(NOW));
      useToolWindowLayout.setState((s) => ({ sizes: { ...s.sizes, right: 380 } }));
      await executeAction("factory.board.open");
      await executeAction("factory.health.open");
      if (alone) toolWindowService().hide(AGENTS_WINDOW);
      else toolWindowService().show(AGENTS_WINDOW, false);
      await open?.();
    },
  };
}

/** Seven days with the rules in effect. */
const ruled = (over: Partial<Health> = {}): Health => sevenDays({ rules: rules(), ...over });

const openRow = (id: string) => async () => (await healthPage()).useHealthPage.setState({ open: id });

const section =
  (name: SectionId, edit = false) =>
  async () => {
    const { openSection, useSection } = await manage();
    await openSection(name);
    if (edit && (name === "limits" || name === "team")) useSection.setState({ editing: name });
  };

/** The rule about guests stands in the box, with what the person wants of it. */
const asking = async () => {
  const { HEALTH_BOX, useHealthPage } = await healthPage();
  useHealthPage.setState({ about: aboutGuest, draft: TOO_LONG });
  await toRules();
  (await drawnAt(`#${HEALTH_BOX}`))?.focus({ preventScroll: true });
};

const openRule = (id: string) => async () => {
  (await drawnAt(`[data-rule="${id}"] button[aria-expanded=false]`))?.click();
  await toRules();
};

/** Memory was raised in the limits and the section was left: its entry says so, and Health is what is shown. */
const unsaved = async () => {
  const [{ keepDraft }, { draftOf }, { useFactory }] = await Promise.all([
    import("../../manage/drafts"),
    import("../../manage/limits"),
    import("../../store"),
  ]);
  const base = useFactory.getState().factory!.limits;
  const draft = { ...draftOf(base), memoryGb: "6" };
  keepDraft("limits", { base, draft, refused: false, both: [], left: true });
};

const reworded = async () => {
  const { startWording } = await import("../../manage/health/ruleRows");
  startWording(PAYMENTS, rules().find((r) => r.id === PAYMENTS)!.text!, PAYMENTS_REWORDED);
  (await drawnAt(`[data-rule="${PAYMENTS}"]`))?.scrollIntoView({ block: "center" });
};

/** The check was added just now: the notice still offers the way back. */
const applied = async () => {
  const [{ say: tell }, { act }] = await Promise.all([healthPage(), import("../../store")]);
  tell("The check is in every new task.", () => void act({ type: "undoChange", change: "agreed-edge" }));
};

const proposed = () => ruled({ proposals: [newWording("talk-health", at(NOW))] });
const showProposal = openRow("proposal-guest");

/** #46 with the receipt of its cleanup this morning, which left the person's files where they are. */
function cleanedUp(): Scene["tasks"] {
  const { kept, leftAlone, ...cleanup } = cleanupWithSaved();
  const bytes = 1.2e9;
  return {
    46: detailOf(
      orders().cards.find((c) => c.id === 46)!,
      {
        cleanup: {
          ...cleanup,
          atMs: at("10:14"),
          freedBytes: bytes,
          reclaimed: [{ what: "Worktree task-46", why: "#46 is done and version 7 holds all of its files", bytes }],
          kept,
          leftAlone: leftAlone.slice(-1),
          oldSavedBytes: null,
        },
      },
    ),
  };
}

const cleaning = async () => {
  await (await import("../../store")).loadTask(46);
  await section("limits")();
  (await manage()).useManage.setState({ cleaning: true });
};

const older = () => ({ models: [offer(OLDER_ONLY)] });

/** The menu of the Lead's model, or the field "Other…" puts in its place. */
const leadsModel =
  (other = false) =>
  async () => {
    await section("team", true)();
    (await drawnAt("[role=table] [aria-label='Model of Lead']"))?.click();
    if (!other) return;
    const last = await drawn(() => [...document.querySelectorAll<HTMLElement>("[role=option]")].at(-1) ?? null);
    last?.click();
  };

export const factoryScenes: Scenes = {
  Factory: () => scene({}),
  FactoryOpen: () => scene({}, openRow("edge")),
  FactoryLight: () => scene({ light: true }),
  FactoryApplied: () => scene({ health: withCheckAdded(ruled()) }, applied),
  FactoryRules: () => scene({}, toRules),
  FactoryRulesLight: () => scene({ light: true }, openRule(GUEST)),
  FactoryManyRules: () => scene({ health: ruled({ rules: manyRules() }) }, openRule("tablet")),
  FactoryAsk: () => scene({ alone: true }, asking),
  FactoryProposal: () => scene({ health: proposed(), talk: healthTalk() }, showProposal),
  FactoryProposalLight: () => scene({ health: proposed(), talk: healthTalk(), light: true, alone: true }, showProposal),
  FactoryNewRule: () => scene({ health: ruled({ proposals: [newRule(at("14:50"))] }) }, openRow("proposal-allergens")),
  FactoryUnsaved: () => scene({}, unsaved),
  FactoryNarrow: () => scene({ over: { width: 900 } }),
  FactoryNarrowLight: () => scene({ light: true, over: { width: 900 } }),
  FactoryRulesNarrow: () => scene({ health: ruled({ rules: manyRules() }), over: { width: 900 } }, toRules),
  FactoryLookBack: () => scene({ retros: [proposing()] }),
  FactoryLookBackDeclined: () => scene({ retros: [declining()] }),
  FactoryUnsavedNarrow: () => scene({ over: { width: 900 } }, unsaved),
  FactoryReword: () => scene({}, reworded),
  FactoryLimits: () => scene({}, section("limits")),
  FactoryLimitsNarrow: () => scene({ over: { width: 900 } }, section("limits")),
  FactoryLimitsEdit: () => scene({}, section("limits", true)),
  FactoryLimitsLight: () => scene({ light: true }, section("limits")),
  FactoryFull: () => scene({ full: true }, section("limits")),
  FactoryFullNarrow: () => scene({ full: true, light: true, over: { width: 900 } }, section("limits")),
  FactoryTeam: () => scene({}, section("team")),
  FactoryTeamEdit: () => scene({}, section("team", true)),
  FactoryTeamNarrow: () => scene({ over: { width: 900 } }, section("team")),
  FactoryTeamEditNarrow: () => scene({ light: true, over: { width: 900 } }, section("team", true)),
  FactoryModels: () => scene({ over: older() }, leadsModel()),
  FactoryModelsLight: () => scene({ over: older(), light: true }, leadsModel()),
  FactoryModelOther: () => scene({ over: older() }, leadsModel(true)),
  FactoryModelsUnknown: () => scene({ over: { models: [offer([])] } }, section("team", true)),
  FactoryModelsUnknownNarrow: () => scene({ over: { models: [offer([])], width: 900 } }, section("team", true)),
  FactoryAccess: () => scene({}, section("access")),
  FactoryAccessNarrow: () => scene({ over: { width: 900 } }, section("access")),
  FactorySourcesNarrow: () => scene({ over: { width: 900 } }, section("sources")),
  FactorySourcesNarrowLight: () => scene({ light: true, over: { width: 900 } }, section("sources")),
  FactoryCleanUp: () => scene({ over: { cleanup: cleanupWithSaved(), tasks: cleanedUp() } }, cleaning),
  CommitHealth: () =>
    scene({ health: ruled({ suggestions: [leftOut, ...sevenDays().suggestions] }) }, openRow(leftOut.id)),
  MotionHealth: () => scene({}, openRow("edge")),
  MotionHealthAsk: () => scene({ alone: true }, asking),
  FactoryUpgraded: () => upgraded(),
};

/** What became of the board while the version before this one ran: a task in every state it knew. */
const earlierCards = (): TaskCard[] => [
  ...orders().cards,
  landed(31, null, null, at("16:05", -8), {
    title: "Colours of the menu",
    line: "Marked done by you",
    checksTotal: 2,
    order: 9,
  }),
  card(54, {
    title: "Tips by card",
    line: "Waits for memory",
    order: 2,
    checksTotal: 2,
    hold: { reason: "memory", text: "Another worker needs about 2 GB of memory.", sinceMs: at("15:02") },
  }),
];

/** Where the copy of the record is, told the first time only. */
const once = (path: string) => {
  let left: string | null = path;
  return async () => {
    const said = left;
    left = null;
    return said;
  };
};

/** A factory as the version before this one left it, opened with this one for the first time. */
function upgraded(): Scene {
  setNow(at(NOW));
  const cards = earlierCards();
  const base = orders({ cards });
  const used = inUse(base, true);
  // A record from before says nothing of these.
  const queue = used.usage.queue?.map(({ state: _, ...start }) => start);
  const [, , committer] = ordersFactory(sevenDays()).team;
  const [lead, builder, ...others] = base.team;
  const found = { health: earlierHealth(), retros: [proposing()] };
  const factory: FactorySnapshot = {
    ...base,
    ...used,
    healthWaiting: waitingIn(found),
    leadTalk: leadTalk(waitingIn(found)),
    usage: { ...used.usage, queue },
    team: [lead!, builder!, committer!, ...others],
  };
  const talk = (c: TaskCard) => [
    say(`earlier-${c.id}`, "You", "14:20", "Keep it as small as you can.", {
      deliveries: [delivery("Builder", c.people[0] ?? null, "answered", "14:20")],
    }),
  ];
  return {
    factory,
    tasks: {},
    beside: Object.fromEntries(
      cards
        .filter((c) => !c.mirror)
        .map((c) => [c.id, () => detailOf(c, { goal: `${c.title}, as the ticket says.`, messages: talk(c) })]),
    ),
    ...found,
    skills: skills(true),
    cleanup: ordersCleanup(),
    answers: { ...factoryAnswers, upgraded: once("/work/orders-data/factory.format1.sqlite3") },
    dark: true,
    open: async () => {
      setNow(at(NOW));
      await executeAction("factory.board.open");
      toolWindowService().show(AGENTS_WINDOW, false);
    },
  };
}
