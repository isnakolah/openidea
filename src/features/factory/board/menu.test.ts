import { afterEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { FactorySnapshot, TaskCard } from "@/platform/ipc";
import * as urls from "@/platform/openUrl";
import type { MenuItem } from "@/ui";
import { provideNotificationService, type notifications } from "@/workbench/contributions";
import { workScenes } from "../sample/board";
import { draftedReview } from "../sample/review";
import { quickScenes } from "../sample/scenes/quick";
import { card as makeCard, decision } from "../sample/table";
import { currentScene, setScene } from "../sample/scene";
import * as store from "../store";
import { useFactory } from "../store";
import { sayAnswered } from "./answered";
import { cardMenu } from "./menu";

afterEach(() => vi.restoreAllMocks());

const context = { planned: [], offline: false, fixed: false };
const labels = (items: MenuItem[]) => items.flatMap((i) => ("label" in i && i.kind !== "header" ? [i.label] : []));
const row = (items: MenuItem[], label: string) =>
  items.find((i): i is Extract<MenuItem, { kind?: "item" }> => "label" in i && i.label === label)!;

it("says that the Lead has an answer, and nothing when there was none", async () => {
  const scene = workScenes.Main!();
  setScene(scene);
  useFactory.setState({ factory: scene.factory });
  const notify = vi.fn<ReturnType<typeof notifications>["notify"]>();
  provideNotificationService({ notify });
  const { cards, decisions } = scene.factory!;
  const ask = decisions.find((d) => d.task === 52)!;
  const menu = cardMenu(
    cards.find((c) => c.id === 52)!,
    { ...context, ask },
  );
  row(menu, "Add It").run!();
  await vi.waitFor(() => expect(notify).toHaveBeenCalled());
  expect(notify.mock.lastCall![0]).toMatchObject({ level: "info", title: "ORD-733: Add It. The Lead has it." });
  expect(notify.mock.lastCall![0].actions).toBeUndefined();

  notify.mockClear();
  sayAnswered({ id: "merge-52", task: 52 }, { id: "open", label: "Open the Merge" });
  expect(notify).not.toHaveBeenCalled();
  sayAnswered(ask, { id: "allow", label: "Allow for ORD-733 Only" });
  expect(notify.mock.lastCall![0].title).toBe("Allow for ORD-733 Only. The Lead has it.");
  setScene(null);
});

it("has Set Aside for a card of the person's own, not for a ticket that is only assigned", () => {
  const { cards } = workScenes.Main!().factory!;
  const ticket = cards.find((c) => c.mirror?.kind === "assigned")!;
  expect(labels(cardMenu(ticket, context))).not.toContain("Set Aside");
  const own = { kind: "branch", branch: "card-deposits", pullRequest: null, url: null, threads: 0 } as TaskCard["own"];
  const mine = { ...ticket, mirror: null, ticket: null, external: null, own };
  expect(row(cardMenu(mine, context), "Set Aside").disabled).toBe(false);
  expect(row(cardMenu(mine, { ...context, fixed: true }), "Set Aside").disabled).toBe(true);
});

it("has for the keyboard what the marks of a card open", () => {
  const { cards } = workScenes.Main!().factory!;
  const late = cards.find((c) => c.id === 52)!;
  const plain = cards.find((c) => c.id === 49)!;
  expect(labels(cardMenu(late, context))).toContain("Show Comments");
  expect(labels(cardMenu(plain, context))).not.toContain("Show Comments");
  const open = vi.spyOn(urls, "openExternalUrl").mockResolvedValue(undefined as never);
  const url = "https://git.example.test/issues/1044";
  const external = { provider: "github", label: "#1044", url, state: null, pending: null };
  row(cardMenu({ ...plain, external }, context), "Open #1044").run!();
  expect(open).toHaveBeenCalledWith(url);
});

describe("handing to the team", () => {
  /** Hands ORD-820 over; `after` is what the factory makes of its card. */
  async function hand(after: Partial<TaskCard>) {
    const factory = workScenes.Main!().factory!;
    const ticket = factory.cards.find((c) => c.mirror?.kind === "assigned")!;
    const handed = { ...ticket, mirror: null, ticket: "ORD-820", ...after };
    const cards = factory.cards.map((c) => (c === ticket ? handed : c));
    useFactory.setState({ factory });
    const change = vi.spyOn(store, "act").mockImplementation(async () => {
      useFactory.setState({ factory: { ...factory, cards } });
      return {} as Awaited<ReturnType<typeof store.act>>;
    });
    const notify = vi.fn<ReturnType<typeof notifications>["notify"]>();
    provideNotificationService({ notify });
    row(cardMenu(ticket, context), "Hand to Team").run!();
    expect(change).toHaveBeenCalledWith({ type: "handToTeam", task: ticket.id });
    await vi.waitFor(() =>
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "ORD-820 is handed to the team." })),
    );
    return { task: ticket.id, change, actions: notify.mock.lastCall![0].actions };
  }

  it("says so, with a way back while nobody has begun", async () => {
    const { task, change, actions: ways } = await hand({ state: "planned", people: [] });
    expect(ways).toEqual([expect.objectContaining({ label: "Undo", undo: true })]);
    ways![0]!.run();
    expect(change).toHaveBeenLastCalledWith({ type: "takeFromTeam", task });
  });

  it.each<[string, Partial<TaskCard>]>([
    ["somebody has it", { state: "planned", people: ["Builder-1"] }],
    ["it left Planned", { state: "building", people: [] }],
  ])("offers no way back once %s", async (_, after) => {
    expect((await hand(after)).actions).toBeUndefined();
  });
});

it("calls a task by its key, and opens it in Jira or on the ticket's page", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  const open = vi.spyOn(urls, "openExternalUrl").mockResolvedValue(undefined as never);
  const task = workScenes.Main!().factory!.cards.find((c) => c.ticket === "ORD-733")!;
  expect(labels(cardMenu(task, context)).slice(0, 4)).toEqual([
    "Open",
    "Ask the Lead About ORD-733",
    "Open Pull Request",
    "Open ORD-733 in Jira",
  ]);
  // Where the site is not known, the ticket's page has the way there.
  row(cardMenu(task, context), "Open ORD-733 in Jira").run!();
  expect(run).toHaveBeenCalledWith("factory.ticket.open", "ORD-733");
  const url = "https://jira.example.test/browse/ORD-733";
  const external = { provider: "Jira", label: "ORD-733", url, state: null, pending: null };
  row(cardMenu({ ...task, external }, context), "Open ORD-733 in Jira").run!();
  expect(open).toHaveBeenCalledWith(url);
});

it("has the answers right under Open", () => {
  const { cards, decisions } = workScenes.Main!().factory!;
  const task = cards.find((c) => c.id === 52)!;
  const menu = cardMenu(task, { ...context, ask: decisions.find((d) => d.task === 52) });
  expect(labels(menu).slice(0, 5)).toEqual([
    "Open",
    "Add It",
    "Keep As Is",
    "Answer on Its Page",
    "Ask the Lead About ORD-733",
  ]);
});

describe("Follow", () => {
  const { factory } = workScenes.Main!();
  const menu = (task: TaskCard, over = {}) => {
    useFactory.setState({ factory });
    return cardMenu(task, { ...context, ...over });
  };
  const of = (id: number) => factory!.cards.find((c) => c.id === id)!;

  it.each([49, 45, 44])("is in the menu of #%i, which somebody is on", (id) => {
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
    row(menu(of(id)), "Follow").run!();
    expect(run).toHaveBeenCalledWith("factory.follow.open", { task: id });
    // Also where another tool runs the project.
    expect(labels(menu(of(id), { fixed: true }))).toContain("Follow");
  });

  it("is not offered for a Jira ticket, own work, a done task or one nobody is on", () => {
    const ticket = factory!.cards.find((c) => c.mirror)!;
    const branch = { kind: "branch", branch: "card-deposits", pullRequest: null, url: null, threads: 0 };
    const mine = { ...of(49), own: branch as TaskCard["own"] };
    const done = factory!.cards.find((c) => c.state === "done")!;
    for (const task of [ticket, mine, { ...done, people: ["Builder-1"] }, of(53)])
      expect(labels(menu(task))).not.toContain("Follow");
  });
});

it("sets a card aside, and takes it back from the message about it", async () => {
  const scene = workScenes.Main!();
  setScene(scene);
  useFactory.setState({ factory: scene.factory });
  const notify = vi.fn<ReturnType<typeof notifications>["notify"]>();
  provideNotificationService({ notify });
  const { cards } = scene.factory!;
  const names = (id: number) => currentScene()!.factory!.cards.some((c) => c.id === id);
  const undo = () => notify.mock.lastCall![0].actions![0]!.run();

  row(
    cardMenu(
      cards.find((c) => c.id === 49)!,
      context,
    ),
    "Set Aside",
  ).run!();
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "#49 is set aside." })));
  expect(names(49)).toBe(false);
  undo();
  await vi.waitFor(() => expect(names(49)).toBe(true));

  row(
    cardMenu(
      cards.find((c) => c.id === 62)!,
      context,
    ),
    "Stop Watching",
  ).run!();
  await vi.waitFor(() =>
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "You no longer watch ORD-806." })),
  );
  expect(names(62)).toBe(false);
  undo();
  await vi.waitFor(() => expect(names(62)).toBe(true));
  setScene(null);
});

it("offers for a colleague's pull request only what can be done with one", () => {
  const open = vi.spyOn(urls, "openExternalUrl").mockResolvedValue(undefined as never);
  const { card } = draftedReview();
  const menu = cardMenu(card, context);
  expect(labels(menu)).toEqual(["Open", "Open on the Pull Request", "Copy Name"]);
  row(menu, "Open on the Pull Request").run!();
  expect(open).toHaveBeenCalledWith(card.review!.url);
});

it("opens a task again that was done on the person's word", () => {
  const done = workScenes.Main!().factory!.cards.find((c) => c.state === "done")!;
  expect(labels(cardMenu(done, context))).not.toContain("Reopen");
  const act = vi.spyOn(store, "act").mockResolvedValue(null);
  const closed = { ...done, version: null, closed: { atMs: 1, asked: { message: "m7", words: "Done" }, change: "c7" } };
  row(cardMenu(closed, context), "Reopen").run!();
  expect(act).toHaveBeenCalledWith({ type: "undoChange", change: "c7" });
  // Merged outside the factory: the Lead has no record of it.
  row(cardMenu({ ...closed, closed: { atMs: 1, asked: null, change: null } }, context), "Reopen").run!();
  expect(act).toHaveBeenLastCalledWith({ type: "reopen", tasks: [done.id], message: null });
});

it("shows the question and its answers in plain words, without the marks of code", () => {
  const { cards, decisions } = workScenes.Main!().factory!;
  const ask = {
    ...decisions.find((d) => d.task === 52)!,
    question: "Add `opensAt` to the refusal?",
    options: [{ id: "add", label: "Add `opensAt`", detail: "A field of `POST /orders`", recommended: true }],
  };
  const menu = cardMenu(
    cards.find((c) => c.id === 52)!,
    { ...context, ask },
  );
  const header = menu.find((i) => i.kind === "header");
  expect(header).toMatchObject({ label: "Add opensAt to the refusal?" });
  expect(row(menu, "Add opensAt").hint).toBe("A field of POST /orders");
});

it("has the tasks that hold the Builders for the keyboard, and opens one", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  const menu = cardMenu(makeCard(53, { next: true }), { ...context, busy: [49, 48] });
  expect(labels(menu).filter((l) => /holds a Builder$/.test(l!))).toHaveLength(2);
  row(menu, "Open #49, which holds a Builder").run!();
  expect(run).toHaveBeenCalledWith("factory.task.open", { task: 49 });
  run.mockRestore();
});

it("says what an answer to a quick task does, and leaves a drop to the notice that has its Undo", () => {
  const notify = vi.fn<ReturnType<typeof notifications>["notify"]>();
  provideNotificationService({ notify });
  const ask = { id: "result-56-A", task: 56 };
  sayAnswered(ask, { id: "changes", label: "Ask for Changes" }, true);
  expect(notify.mock.lastCall![0].title).toBe("#56: Ask for Changes. The Builder goes on with it.");
  notify.mockClear();
  sayAnswered(ask, { id: "drop", label: "Drop" }, true);
  expect(notify).not.toHaveBeenCalled();
});

it("tells of no Lead when a quick task's Builder is stuck, and of nobody going on when it is set aside", async () => {
  const scene = quickScenes.QuickReady!();
  const { cards } = scene.factory!;
  const stuck = decision("d9", "I can't get any further with #56 on my own. What should I do?", 1, {
    task: 56,
    kind: "stuck",
    options: [
      { id: "retry", label: "Try Again", detail: null, recommended: false },
      { id: "stop", label: "Set Aside", detail: null, recommended: false },
    ],
  });
  setScene({ ...scene, factory: { ...scene.factory!, decisions: [stuck] } });
  useFactory.setState({ factory: currentScene()!.factory });
  const notify = vi.fn<ReturnType<typeof notifications>["notify"]>();
  provideNotificationService({ notify });
  const card = cards.find((c) => c.id === 56)!;
  row(cardMenu(card, { ...context, ask: stuck }), "Try Again").run!();
  await vi.waitFor(() => expect(notify).toHaveBeenCalled());
  expect(notify.mock.lastCall![0].title).toBe("#56: Try Again. The Builder goes on with it.");
  notify.mockClear();
  sayAnswered(stuck, { id: "stop", label: "Set Aside" }, true);
  expect(notify).not.toHaveBeenCalled();
  setScene(null);
});

it("names the branch of the task's own repository when it is kept", () => {
  const factory = quickScenes.QuickReady!().factory!;
  const notify = vi.fn<ReturnType<typeof notifications>["notify"]>();
  provideNotificationService({ notify });
  const said = (repository: string | null) => {
    const cards = factory.cards.map((c) => (c.id === 56 ? { ...c, repository } : c));
    const repositories = [
      { id: "home", home: true, terms: { branch: "main" } },
      { id: "payments", home: false, terms: { branch: "develop" } },
    ] as FactorySnapshot["repositories"];
    useFactory.setState({ factory: { ...factory, cards, repositories } });
    sayAnswered({ id: "result-56-A", task: 56 }, { id: "keep", label: "Keep" }, true);
    return notify.mock.lastCall![0].title;
  };
  expect(said("payments")).toMatch(/Keep\. It is on its way into develop\.$/);
  expect(said(null)).toMatch(/Keep\. It is on its way into main\.$/);
});
