import { afterEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import * as urls from "@/platform/openUrl";
import type { MenuItem } from "@/ui";
import { workScenes } from "../sample/board";
import { draftedReview } from "../sample/review";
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

it("offers for a colleague's pull request only what can be done with one", () => {
  const open = vi.spyOn(urls, "openExternalUrl").mockResolvedValue(undefined as never);
  const { card } = draftedReview();
  const menu = cardMenu(card, context);
  expect(labels(menu)).toEqual(["Open", "Open in Azure DevOps", "Copy Name"]);
  row(menu, "Open in Azure DevOps").run!();
  expect(open).toHaveBeenCalledWith(card.review!.url);
});
