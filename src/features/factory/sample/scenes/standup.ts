/** The standup, as the design's screens show it: of the board of the other scenes. */
import { executeAction } from "@/platform/actions";
import type { OwnWork, StandupItem } from "@/platform/ipc";
import { loadStandup, useStandup } from "../../board/standupView";
import { setNow } from "../../shared/format";
import { orders } from "../board";
import { at } from "../people";
import type { Scene, Scenes } from "../current";
import { dayBefore, openOn48, standup } from "../standup";

function scene(over: Partial<Scene> = {}): Scene {
  setNow(at("15:06"));
  const { open, ...rest } = over;
  return {
    factory: orders({ designsWaiting: 1, healthWaiting: 3 }),
    standups: [standup(), dayBefore()],
    ...rest,
    open: async () => {
      await executeAction("factory.standup.open");
      await executeAction("factory.lead.open");
      await open?.();
    },
  };
}

export const standupScenes: Scenes = {
  Standup: () => scene({ dark: true }),
  /** One question was answered, everyone is named, and the next question is about what moves. */
  StandupAsk: () => {
    const asked = scene({
      standups: [
        standup({
          notes: [openOn48],
          form: { short: [], people: ["done", "moving", "held", "next"], wishes: [] },
        }),
        dayBefore(),
      ],
      open: async () => {
        // Reading it for the first time starts with the whole standup.
        await loadStandup(asked.factory!.projectId);
        useStandup.setState({ scope: { section: "moving" } });
      },
    });
    return asked;
  },
  /** The Lead writes it again: a task nobody goes on with, one sent back twice, changes asked while it is built. */
  StandupWriting: () => {
    const now = standup({ writing: true, outdated: true });
    const all = now.sections.flatMap((s) => s.items);
    const as = (task: number, over: Partial<StandupItem>) => ({ ...all.find((i) => i.task === task)!, ...over });
    const changed: Record<string, StandupItem[]> = {
      moving: [as(48, { state: "building" }), as(45, {})],
      held: [
        ...[52, 50, 43].map((task) => as(task, {})),
        as(49, { place: "stopped" }),
        as(44, { state: "building", returns: 2 }),
      ],
    };
    const sections = now.sections.map((s) => {
      const items = changed[s.id] ?? s.items;
      return { ...s, items, total: items.length };
    });
    const summary =
      "Two things were released and two are moving. Five are held up, and three of those wait for you. There are three questions to take to standup.";
    return scene({ standups: [{ ...now, sections, summary }, dayBefore()] });
  },
  /** A task that goes by its branch, which has a long name, is asked about; another one comes after it. */
  StandupLongName: () => {
    const all = orders({ designsWaiting: 1, healthWaiting: 3 });
    const branch = "feature/waiting-list-for-guests-when-a-shop-is-full-with-a-message-when-a-table-frees-up";
    const own: OwnWork = {
      kind: "branch",
      label: branch,
      branch,
      commit: "4f1c2ab",
      commits: 6,
      uncommitted: 0,
      lastMs: at("14:48"),
      session: null,
      agent: null,
      pullRequest: null,
      url: null,
      threads: 0,
      author: null,
      asksReview: false,
    };
    const factory = { ...all, cards: all.cards.map((c) => (c.id === 49 ? { ...c, own } : c)) };
    const told = standup();
    const sections = told.sections.map((s) => ({
      ...s,
      items: s.items.map((i) => (i.task === 47 ? { ...i, after: [49] } : i)),
    }));
    return scene({
      factory,
      standups: [{ ...told, sections }, dayBefore()],
      open: async () => {
        await loadStandup(factory.projectId);
        useStandup.setState({ scope: { task: 49 } });
      },
    });
  },
  /** A question of several lines about one task, whose title in Jira begins with its own key. */
  StandupTask: () => {
    const named = "CRT-733: Refuse orders that are placed after the shop has closed for the day";
    const all = orders({ designsWaiting: 1, healthWaiting: 3 });
    const factory = { ...all, cards: all.cards.map((c) => (c.id === 52 ? { ...c, title: named } : c)) };
    return scene({
      factory,
      open: async () => {
        await loadStandup(factory.projectId);
        useStandup.setState({
          scope: { task: 52 },
          draft: "Why did it come back?\nSay what the Tester found, and what is still open before it can be merged.",
        });
      },
    });
  },
};
