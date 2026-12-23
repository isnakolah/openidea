/** What stands in the Lead's window beside every page of the design: one conversation, the plan and what waits. */
import type { Decision, FactorySnapshot, Member, Message, TaskCard, TaskComment, TaskDetail } from "@/platform/ipc";
import { fromIda, fromNoor, lateOrders, noteOnNow } from "./activity";
import { setNow } from "../shared/format";
import { orders } from "./board";
import type { Scene, Scenes } from "./current";
import { at } from "./people";
import { leadTalk } from "./talk";

/** What Ida Holm asks before anybody took it up. */
const asksIda: TaskComment = { ...fromIda, state: "new", doing: null, decision: null };

/** #52 with what others wrote about it: Noor Bakr waits for a reply, and what Ida Holm asks became `question`. */
function heard(card: TaskCard, question: Decision | undefined): TaskDetail {
  const ida = question ? { ...fromIda, decision: question.id } : asksIda;
  const detail = lateOrders(card.pullRequest ? [noteOnNow, fromNoor, ida] : [ida]);
  return { ...detail, card, decisions: question ? [question] : [] };
}

/** Whoever `factory` has nothing for is where the board has them. */
const busyOnBoard = (factory: FactorySnapshot, board: FactorySnapshot): Member[] =>
  factory.members.map((m) => (m.state === "idle" ? (board.members.find((b) => b.name === m.name) ?? m) : m));

/** `scene` on the board of the design: its own tasks in their places there, with what they ask. */
function onBoard({ factory, tasks = {}, ...rest }: Scene): Scene {
  if (!factory) return { factory, tasks, ...rest };
  const board = orders();
  const isThere = factory.cards.some((c) => c.id === 53 && c.title === "Staff view of the day");
  // What the scene is about, in place of what the board has of the same task or ticket.
  const own = factory.cards.filter((c) => tasks[c.id]);
  const mine = (c: TaskCard) => own.find((o) => o.id === c.id || (o.mirror && o.mirror.key === c.mirror?.key));
  const whole: FactorySnapshot = isThere
    ? factory
    : {
        ...factory,
        projectId: board.projectId,
        title: board.title,
        setAside: board.setAside,
        members: busyOnBoard(factory, board),
        cards: [...board.cards.map((c) => mine(c) ?? c), ...own.filter((o) => !board.cards.some((c) => mine(c) === o))],
        decisions: [
          ...factory.decisions.filter((d) => d.task === null || tasks[d.task]),
          ...board.decisions.filter((d) => d.task === null || !tasks[d.task]),
        ],
      };
  const late = whole.cards.find((c) => c.id === 52);
  const question = whole.decisions.find((d) => d.task === 52);
  const read = tasks[52];
  const isOpen = read && read.card.state !== "planned" && read.card.state !== "done";
  const asks = read?.card.state === "building" || read?.card.state === "testing" ? asksIda : fromNoor;
  const known =
    isOpen && !read.comments?.length ? { ...read, comments: [asks] } : (read ?? (late && heard(late, question)));
  return { ...rest, factory: whole, tasks: known ? { ...tasks, 52: known } : tasks };
}

/** What the plan's row in the window opens to. */
const agreed = ({ plan, delegation, limits, usage }: FactorySnapshot) => ({
  plan: { ...plan, outcome: "Usable checkout and menu", summary: "Guests order and pay on a phone without help." },
  delegation: { ...delegation, alwaysAsk: ["Payment rules", "publishing", "changes to the API"] },
  limits: { ...limits, spendUsd: null },
  usage: { ...usage, spendUsd: { ...usage.spendUsd, limit: null } },
});

type Talk = () => Message[];

/** The scenes `names` with the Lead's window as the design has it; `talks` has another conversation for some. */
export function besideLead(scenes: Scenes, names: readonly string[], talks: Record<string, Talk> = {}): Scenes {
  const beside = (name: string): Scene => {
    // The window may be there before the page is, which knows its own time.
    setNow(at("15:07"));
    const scene = onBoard(scenes[name]!());
    const factory = scene.factory!;
    return {
      ...scene,
      factory: {
        ...factory,
        ...agreed(factory),
        leadTalk: (talks[name] ?? leadTalk)(),
        healthWaiting: factory.healthWaiting ?? 3,
      },
    };
  };
  return { ...scenes, ...Object.fromEntries(names.map((name) => [name, () => beside(name)])) };
}
