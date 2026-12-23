import { afterEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import * as urls from "@/platform/openUrl";
import type { MenuItem } from "@/ui";
import { provideNotificationService, type notifications } from "@/workbench/contributions";
import { workScenes } from "../sample/board";
import { draftedReview } from "../sample/review";
import { currentScene, setScene } from "../sample/scene";
import * as store from "../store";
import { useFactory } from "../store";
import { cardMenu } from "./menu";

afterEach(() => vi.restoreAllMocks());

const context = { planned: [], offline: false, fixed: false };
const labels = (items: MenuItem[]) => items.flatMap((i) => ("label" in i && i.kind !== "header" ? [i.label] : []));
const row = (items: MenuItem[], label: string) =>
  items.find((i): i is Extract<MenuItem, { kind?: "item" }> => "label" in i && i.label === label)!;

it("hands a ticket to the team by the ticket's own action", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  const ticket = workScenes.Main!().factory!.cards.find((c) => c.mirror?.kind === "assigned")!;
  row(cardMenu(ticket, context), "Hand to Team").run!();
  expect(run).toHaveBeenCalledWith("factory.ticket.handOver", { task: ticket.id });
});

it("opens a task's ticket on its page, and in Jira on the website", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  const open = vi.spyOn(urls, "openExternalUrl").mockResolvedValue(undefined as never);
  const task = workScenes.Main!().factory!.cards.find((c) => c.ticket === "CRT-733")!;
  row(cardMenu(task, context), "Open CRT-733").run!();
  expect(run).toHaveBeenCalledWith("factory.ticket.open", "CRT-733");
  // Where the site is not known, only the ticket's page has the way there.
  expect(labels(cardMenu(task, context))).not.toContain("Open in Jira");
  const url = "https://jira.example.org/browse/CRT-733";
  const external = { provider: "Jira", label: "CRT-733", url, state: null, pending: null };
  row(cardMenu({ ...task, external }, context), "Open in Jira").run!();
  expect(open).toHaveBeenCalledWith(url);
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
  await vi.waitFor(() => expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "#49 is set aside" })));
  expect(names(49)).toBe(false);
  undo();
  await vi.waitFor(() => expect(names(49)).toBe(true));

  row(
    cardMenu(
      cards.find((c) => c.id === 62)!,
      context,
    ),
    "Stop Following",
  ).run!();
  await vi.waitFor(() =>
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "You no longer follow CRT-806" })),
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
  expect(labels(menu)).toEqual(["Open", "Open in Azure DevOps", "Copy Name"]);
  row(menu, "Open in Azure DevOps").run!();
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
