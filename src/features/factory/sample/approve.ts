/** What the factory does when designs are approved: stories on the sample board, or approvals that are kept. */
import type {
  DesignApprove,
  DesignApproved,
  DesignApproveRequest,
  DesignBook,
  DesignGroup,
  DesignLeftOut,
  DesignLeftOutWhy,
  DesignPage,
  DesignTakenBack,
  DesignTask,
  StoryDesign,
  TaskCard,
  TaskSize,
} from "@/platform/ipc";
import { framesOn, groupsOn, isToChoose, spotOf } from "../design/model";
import { now } from "../shared/format";
import type { Scene } from "./current";
import { standingNow } from "./design";
import { card } from "./table";
import { checksOf, detailOf } from "./task-parts";

type WithBook = Scene & { design: DesignBook };

/** More designs than these in one story get a sub-task for each part. */
const MOST_IN_ONE = 12;

/** A story to make: of a feature, or of one design by itself. */
interface Wanted {
  title: string;
  group: DesignGroup | null;
  pages: DesignPage[];
  /** What makes this one again. */
  again: DesignApprove;
}

/** What it takes to undo an approval. */
interface Made {
  again: DesignApprove;
  /** The task each design had before: one of another copy of the project. */
  before: Map<string, DesignTask | null>;
}

const made = new Map<string, Made>();
const answered = new WeakMap<Scene, Map<string, DesignApproved>>();
let approvals = 0;

const undrawn = (book: DesignBook, page: DesignPage) => {
  const frames = framesOn(book, page);
  return frames.length ? frames.find((f) => !f.states.length || f.states.some((s) => s.digest === null)) : page;
};

function whyOut(book: DesignBook, page: DesignPage, again: boolean): DesignLeftOutWhy | null {
  if (page.problem !== null) return "unreadable";
  if (isToChoose(page)) return "choice";
  if (undrawn(book, page)) return "noDrawing";
  if (page.standing === "built") return "built";
  if (page.approval || page.task?.number != null) return "approved";
  return page.task && !again ? "elsewhere" : null;
}

const numberOf = (page: DesignPage) => page.approval?.story ?? page.task?.number ?? null;

/** What the factory says (`stop` in `ide-factory/src/design/task.rs`), letter for letter. */
function refusal(book: DesignBook, page: DesignPage, why: DesignLeftOutWhy): string {
  switch (why) {
    case "unreadable":
      return `This page can't be read. Fix .openidea/design/next/${page.id}/page.json first.`;
    case "choice":
      return "Choose an option first.";
    case "noDrawing":
      return `${undrawn(book, page)!.title} has no drawing yet.`;
    case "elsewhere":
      return "Another copy of this project has a task for this design.";
    case "built":
      return `#${numberOf(page) ?? ""} has built this design already.`;
    default:
      return page.approval?.kept
        ? "This design is approved already."
        : `#${numberOf(page) ?? ""} builds this design already.`;
  }
}

/** The stories that are asked for, in the order of the list, with all their designs. */
function wantedOf(book: DesignBook, asked: DesignApprove): Wanted[] {
  const { groups = [], pages = [], each = false, size = null, again = false } = asked;
  const alone = pages.length === 1 && groups.length === 0;
  const same = { each: false, leaveOut: [], size, again };
  return groupsOn(book, "next").flatMap(({ group, pages: all }): Wanted[] => {
    const named = all.filter((p) => pages.includes(p.id));
    const whole = group !== null && groups.includes(group.id);
    const mine = named.length || !whole ? named : all;
    if (!mine.length) return [];
    if (each || alone || group === null)
      return mine.map((p) => ({
        title: p.title,
        group,
        pages: [p],
        again: { ...same, groups: [], pages: [p.id] },
      }));
    return [
      { title: group.title, group, pages: mine, again: { ...same, groups: [group.id], pages: mine.map((p) => p.id) } },
    ];
  });
}

/** By the rows of the feature; designs without one come last. One part alone divides nothing. */
function partsFor({ group, pages }: Wanted): { title: string; pages: DesignPage[] }[] {
  if (pages.length <= MOST_IN_ONE) return [];
  const known = group?.parts ?? [];
  const isIn = (p: DesignPage) => known.some((k) => k.id === p.part);
  const parts = [
    ...known.map(({ id, title }) => ({ title, pages: pages.filter((p) => p.part === id) })),
    { title: "Other", pages: pages.filter((p) => !isIn(p)) },
  ].filter((p) => p.pages.length > 0);
  return parts.length > 1 ? parts : [];
}

const sizeFor = (book: DesignBook, pages: readonly DesignPage[]): TaskSize =>
  pages.reduce((n, p) => n + framesOn(book, p).length, 0) > 3 ? "large" : "medium";

const firstFree = ({ factory, tasks = {} }: Scene): number =>
  Math.max(0, ...[...factory!.cards, ...factory!.setAside].map((c) => c.id), ...Object.keys(tasks).map(Number)) + 1;

/** Puts a story on the board, with its sub-tasks; the task that builds each design. */
function putOnBoard(scene: WithBook, wanted: Wanted, atMs: number): { story: number; tasks: Map<string, number> } {
  const { design: book, factory } = scene;
  const { title, group, pages } = wanted;
  const story = firstFree(scene);
  const parts = partsFor(wanted);
  const planned = factory!.cards.filter((c) => c.state === "planned");
  const order = Math.max(-1, ...planned.map((c) => c.order)) + 1;
  const designOf = (page: DesignPage, i: number, task: number): StoryDesign => {
    const [frame] = framesOn(book, page);
    return {
      page: page.id,
      title: page.title,
      screens: framesOn(book, page).length,
      task,
      check: `check-${i + 1}`,
      state: "notRun",
      picture: frame ? spotOf(frame, frame.states[0]) : null,
      differences: 0,
    };
  };
  const cardFor = (id: number, name: string, of: readonly DesignPage[], over: Partial<TaskCard>) =>
    card(id, {
      title: name,
      size: wanted.again.size ?? sizeFor(book, of),
      priority: "normal",
      people: [],
      checksTotal: of.length,
      designs: { built: 0, total: of.length, now: null },
      sinceMs: atMs,
      ...over,
    });
  const detailFor = (task: TaskCard, designs: StoryDesign[], goal: string | null, ownChecks: boolean) =>
    detailOf(task, {
      goal: goal ?? `Build “${task.title}” as drawn.`,
      checks: ownChecks ? checksOf(designs.map((d) => `“${d.title}” looks as drawn`)) : [],
      moves: [{ state: "planned", atMs }],
      story: { feature: group && { id: group.id, title: group.title }, approvedBy: "You", approvedAtMs: atMs, designs },
    });

  const subTasks = parts.map((part, i) => {
    const id = story + 1 + i;
    const task = cardFor(id, part.title, part.pages, {
      size: sizeFor(book, part.pages),
      order: order + 1 + i,
      partOf: story,
      after: i ? [id - 1] : [],
    });
    return detailFor(
      task,
      part.pages.map((p, n) => designOf(p, n, id)),
      null,
      true,
    );
  });
  const designs = subTasks.length
    ? subTasks.flatMap((t) => t.story!.designs)
    : pages.map((p, i) => designOf(p, i, story));
  const whole = detailFor(
    cardFor(story, title, pages, {
      kind: "story",
      order,
      ...(subTasks.length && { checksTotal: 0, parts: { total: subTasks.length, done: 0, building: 0 } }),
    }),
    designs,
    group?.story?.trim() || null,
    !subTasks.length,
  );
  const all = [subTasks.length ? { ...whole, parts: subTasks.map((t) => t.card.id) } : whole, ...subTasks];
  scene.tasks = { ...scene.tasks, ...Object.fromEntries(all.map((t) => [t.card.id, t])) };
  scene.factory = { ...factory!, cards: [...factory!.cards, ...all.map((t) => t.card)] };
  return { story, tasks: new Map(designs.map((d) => [d.page, d.task])) };
}

/** Changes pages and works out again where each stands; the board's readers see a newer revision. */
function putPages(scene: WithBook, change: (page: DesignPage) => DesignPage) {
  const pages = scene.design.pages.map((p) => {
    const next = change(p);
    return next === p ? p : { ...next, standing: standingNow(next) };
  });
  scene.design = { ...scene.design, pages };
  if (scene.factory) scene.factory = { ...scene.factory, revision: scene.factory.revision + 1 };
}

export function approveDesigns(scene: WithBook, { id, approve }: DesignApproveRequest): DesignApproved {
  const known = answered.get(scene) ?? new Map<string, DesignApproved>();
  answered.set(scene, known);
  const before = known.get(id);
  if (before) return before;

  const book = scene.design;
  const unticked = new Set(approve.leaveOut);
  const asked = wantedOf(book, approve);
  if (!asked.length && approve.groups?.length) throw new Error("There are no designs in it yet.");
  const why = new Map(
    asked.flatMap((w) =>
      w.pages.filter((p) => !unticked.has(p.id)).map((p) => [p, whyOut(book, p, approve.again ?? false)] as const),
    ),
  );
  const ready = [...why].filter(([, reason]) => reason === null);
  const [first] = why;
  if (!first) throw new Error("Tick at least one design.");
  if (!ready.length) throw new Error(refusal(book, first[0], first[1]!));

  const kept = !scene.factory;
  const atMs = now();
  const stories: DesignApproved["stories"] = [];
  for (const each of asked) {
    const pages = each.pages.filter((p) => why.get(p) === null);
    if (!pages.length) continue;
    const ids = pages.map((p) => p.id);
    const wanted = { ...each, pages, again: { ...each.again, pages: ids } };
    const put = kept ? null : putOnBoard(scene, wanted, atMs);
    const number = put?.story ?? null;
    const approval = `approval-${++approvals}`;
    made.set(approval, { again: wanted.again, before: new Map(pages.map((p) => [p.id, p.task])) });
    putPages(scene, (p) =>
      ids.includes(p.id)
        ? {
            ...p,
            task: put ? { number: put.tasks.get(p.id)!, title: each.title } : null,
            approval: { id: approval, story: number, kept, by: "You", atMs, pickedUp: null, canTakeBack: true },
          }
        : p,
    );
    stories.push({ approval, title: each.title, number, designs: ids });
  }
  const leftOut = [...why].flatMap(([p, reason]): DesignLeftOut[] =>
    reason === null ? [] : [{ page: p.id, title: p.title, why: reason, number: numberOf(p) }],
  );
  const answer: DesignApproved = { stories, leftOut, kept };
  known.set(id, answer);
  return answer;
}

export function takeBackDesigns(scene: WithBook, approval: string): DesignTakenBack {
  const pages = scene.design.pages.filter((p) => p.approval?.id === approval);
  const [first] = pages;
  if (!first?.approval) throw new Error("This approval is not known any more.");
  const { story, canTakeBack } = first.approval;
  const isOf = (c: TaskCard) => story !== null && (c.id === story || c.partOf === story);
  const cards = scene.factory?.cards.filter(isOf) ?? [];
  if (!canTakeBack || cards.some((c) => c.state !== "planned")) throw new Error(`Work has begun on #${story ?? ""}.`);

  const record = made.get(approval);
  // One the sample book came with was made for its feature.
  const again = record?.again ?? {
    groups: first.group === null ? [] : [first.group],
    pages: pages.map((p) => p.id),
    each: false,
    leaveOut: [],
    size: null,
    again: false,
  };
  if (scene.factory) scene.factory = { ...scene.factory, cards: scene.factory.cards.filter((c) => !isOf(c)) };
  const gone = new Set(cards.map((c) => c.id));
  if (scene.tasks)
    scene.tasks = Object.fromEntries(Object.entries(scene.tasks).filter(([task]) => !gone.has(Number(task))));
  putPages(scene, (p) =>
    p.approval?.id === approval ? { ...p, approval: null, task: record?.before.get(p.id) ?? null } : p,
  );
  made.delete(approval);
  return { again };
}

/** Writes who wants a feature and why; an empty sentence removes it. */
export function writeStory(scene: WithBook, group: string, story: string) {
  const { groups } = scene.design;
  if (!groups.some((g) => g.id === group)) throw new Error(`There is no group ${group}`);
  const text = story.trim() || null;
  scene.design = { ...scene.design, groups: groups.map((g) => (g.id === group ? { ...g, story: text } : g)) };
  if (scene.factory) scene.factory = { ...scene.factory, revision: scene.factory.revision + 1 };
}
