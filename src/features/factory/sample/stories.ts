/** User stories made from approved designs: a small one, one a Builder has, and a big one with its sub-tasks. */
import type { CheckState, DesignBook, FactorySnapshot, StoryDesign, TaskCard, TaskDetail } from "@/platform/ipc";
import { orders } from "./board";
import { tableDesign } from "./design";
import { at, busy, member } from "./people";
import { card } from "./table";
import { checksOf, detailOf, event, say } from "./task-parts";

/** The story of either scene; the sub-tasks of the big one follow it. */
export const STORY = 54;
export const PLACE = "pay-place";
export const TIP_PAGE = "checkout-tip";

const APPROVED = at("14:03");
const PAY = { id: "pay", title: "Pay and tip" };
const LOOK = { id: "look", title: "New look for guests" };

const PARTS: readonly (readonly [title: string, designs: number])[] = [
  ["Finding us", 10],
  ["Booking", 12],
  ["Paying", 8],
  ["Messages", 8],
  ["Account", 7],
];
const PART_IDS = PARTS.map((_, i) => STORY + 1 + i);

const design = (page: string, title: string, over: Partial<StoryDesign> = {}): StoryDesign => ({
  page,
  title,
  screens: 1,
  task: STORY,
  check: "check-1",
  state: "notRun",
  picture: null,
  differences: 0,
  ...over,
});

const smallDesigns = (states: readonly CheckState[]): StoryDesign[] => [
  design(PLACE, "Where Pay goes", { picture: `${PLACE}/checkout-b/usual`, state: states[0] ?? "notRun" }),
  design(TIP_PAGE, "Tip at checkout", {
    screens: 2,
    check: "check-2",
    picture: `${TIP_PAGE}/checkout/usual`,
    state: states[1] ?? "notRun",
  }),
];

export const storyCard = (over: Partial<TaskCard> = {}): TaskCard =>
  card(STORY, {
    title: PAY.title,
    kind: "story",
    order: 0.5,
    checksTotal: 2,
    designs: { built: 0, total: 2, now: null },
    ...over,
  });

const checksFor = (designs: readonly StoryDesign[]) =>
  checksOf(
    designs.map((d) => `“${d.title}” looks as drawn`),
    designs.map((d) => d.state),
  );

const story = (feature: { id: string; title: string }, designs: StoryDesign[]) => ({
  feature,
  approvedBy: "You",
  approvedAtMs: APPROVED,
  designs,
});

/** The page of the small story. `states`: how its two designs stand. */
export function storyTask(on: Partial<TaskCard> = {}, states: readonly CheckState[] = []): TaskDetail {
  const designs = smallDesigns(states);
  return detailOf(storyCard(on), {
    goal: "As a guest, I want to choose a tip and see the whole sum before I pay, so that the bill holds no surprise.",
    checks: checksFor(designs),
    moves: [{ state: "planned", atMs: APPROVED }],
    messages: [
      event("story-approved", "14:03", `You approved ${PAY.title}: #${STORY}`),
      say(
        "story-planned",
        "Lead",
        "14:04",
        `Planned #${STORY} after #53, in the order of the list. It starts when a Builder is free.`,
      ),
    ],
    story: story(PAY, designs),
  });
}

const partDesigns = (part: number): StoryDesign[] => {
  const [title, count] = PARTS[part]!;
  return Array.from({ length: count }, (_, i) =>
    design(`look-${part + 1}-${i + 1}`, `${title}, ${i + 1}`, { task: PART_IDS[part]!, check: `check-${i + 1}` }),
  );
};
const allDesigns = () => PARTS.flatMap((_, i) => partDesigns(i));

const bigCard = (): TaskCard =>
  card(STORY, {
    title: LOOK.title,
    kind: "story",
    size: "large",
    order: 0.5,
    designs: { built: 0, total: allDesigns().length, now: null },
    parts: { total: PARTS.length, done: 0, building: 0 },
  });

const partCard = (part: number): TaskCard => {
  const [title, total] = PARTS[part]!;
  return card(PART_IDS[part]!, {
    title,
    size: "large",
    order: 0.5 + (part + 1) / 100,
    checksTotal: total,
    designs: { built: 0, total, now: null },
    partOf: STORY,
    after: part ? [PART_IDS[part - 1]!] : [],
  });
};

export function bigStoryTasks(): Record<number, TaskDetail> {
  const parts = PARTS.map((_, i) => {
    const designs = partDesigns(i);
    return detailOf(partCard(i), {
      goal: `Build “${PARTS[i]![0]}” of ${LOOK.title} as drawn.`,
      checks: checksFor(designs),
      moves: [{ state: "planned", atMs: APPROVED }],
      story: story(LOOK, designs),
    });
  });
  const whole = detailOf(bigCard(), {
    goal: "As a guest, I want every page to look and work like one place, so that I find my way without asking.",
    moves: [{ state: "planned", atMs: APPROVED }],
    messages: [
      event("story-approved", "14:03", `You approved ${LOOK.title}: #${STORY}`),
      say(
        "story-planned",
        "Lead",
        "14:04",
        `Planned #${STORY} after #53, in the order of the list. It starts when a Builder is free.`,
      ),
    ],
    story: story(LOOK, allDesigns()),
    parts: PART_IDS,
  });
  return Object.fromEntries([whole, ...parts].map((d) => [d.card.id, d]));
}

const ordersWith = (cards: readonly TaskCard[], over: Partial<FactorySnapshot> = {}): FactorySnapshot => {
  const base = orders();
  return { ...base, cards: [...base.cards, ...cards], ...over };
};

export const storyOrders = (on: Partial<TaskCard> = {}) => ordersWith([storyCard(on)]);
export const bigStoryOrders = () => ordersWith([bigCard(), ...PARTS.map((_, i) => partCard(i))]);

/** Half built: the first design looks as drawn, and a Builder has the second. */
export const PICKED_UP: Partial<TaskCard> = {
  state: "building",
  people: ["Builder-5"],
  checksPassed: 1,
  sinceMs: at("14:50"),
  designs: { built: 1, total: 2, now: "Tip at checkout" },
};
export const pickedUpOrders = (): FactorySnapshot =>
  ordersWith([storyCard(PICKED_UP)], {
    members: [...orders().members, member("builder", 5, busy(STORY, "Building Tip at checkout", "14:50"))],
  });

/** The book the small story was approved from. */
export function storyDesign(standing: "task" | "building" = "task"): DesignBook {
  const book = tableDesign();
  const task = { number: STORY, title: PAY.title };
  return {
    ...book,
    groups: [{ ...PAY, story: storyTask().goal }, ...book.groups],
    pages: book.pages.map((p) =>
      p.id === PLACE || p.id === TIP_PAGE
        ? {
            ...p,
            group: PAY.id,
            task,
            standing,
            approval: {
              id: "approval-pay",
              story: STORY,
              kept: false,
              by: "You",
              atMs: APPROVED,
              pickedUp: standing === "building" ? { by: "Builder-5", atMs: at("14:50") } : null,
              canTakeBack: standing === "task",
            },
          }
        : p,
    ),
    // Two screens of the tip were approved.
    frames: book.frames.filter((f) => f.id !== `${TIP_PAGE}/thanks`),
  };
}
