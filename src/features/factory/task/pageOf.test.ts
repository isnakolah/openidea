import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FactorySnapshot, TaskCard, TaskDetail } from "@/platform/ipc";
import * as contributions from "@/workbench/contributions";
import { pickedAgent, useAgentPlace } from "@/workbench/contributions";
import { activatePlace } from "../place/source";
import { task47 } from "../sample/task-others";
import { ticketScenes } from "../sample/ticket";
import { useFactory } from "../store";
import { cardOf, idOf, jiraUrlOf, keyOf, numberOf, pageOf } from "./pageOf";
import { openTicket } from "./ticket";

const linked = ticketScenes.TicketLinked!();
const factory = linked.factory!;
const dossier = linked.tickets!["CRT-820"]!;
const detailOf = (card: TaskCard): TaskDetail => ({ ...task47(), card, ticket: null });
const cardWith = (id: number) => factory.cards.find((c) => c.id === id)!;
const without = (id: number): FactorySnapshot => ({ ...factory, cards: factory.cards.filter((c) => c.id !== id) });

describe("the page of a ticket", () => {
  it("is its task's when the team has one, else that of the card that shows it, else its own", () => {
    expect(numberOf(factory, "CRT-733")).toBe(52);
    expect(numberOf(factory, "CRT-820")).toBe(57);
    expect(numberOf(factory, "CRT-806")).toBe(58);
    expect(numberOf(factory, "CRT-999")).toBeNull();
    expect(numberOf(null, "CRT-733")).toBeNull();
  });

  it("is the task's too when the board also shows the ticket", () => {
    const both = {
      ...factory,
      cards: [...factory.cards, { ...cardWith(57), id: 99, mirror: null, ticket: "CRT-820" }],
    };
    expect(numberOf(both, "CRT-820")).toBe(99);
  });

  it("is that of the card it had once the person set it aside", () => {
    const card = cardWith(58);
    expect(numberOf({ ...without(58), setAside: [card] }, "CRT-806")).toBe(58);
  });
});

describe("what a card's page is", () => {
  it("is a task, or a ticket while only the board shows it", () => {
    const task = pageOf(detailOf(cardWith(52)), factory, null);
    expect([task.kind, idOf(task), keyOf(task)]).toEqual(["task", 52, "CRT-733"]);
    const ticket = pageOf(detailOf(cardWith(57)), factory, dossier);
    expect([ticket.kind, idOf(ticket), keyOf(ticket)]).toEqual(["ticket", 57, "CRT-820"]);
    expect(jiraUrlOf(ticket, dossier)).toBe(dossier.issue.url);
  });

  it("is the ticket alone once the person no longer follows it", () => {
    const card = cardWith(58);
    const page = pageOf(detailOf(card), { ...without(58), setAside: [card] }, null);
    expect(cardOf(page)).toBeNull();
    expect(idOf(page)).toBe("CRT-806");
    // One of the person's own that was set aside is still theirs.
    const own = cardWith(57);
    expect(cardOf(pageOf(detailOf(own), { ...without(57), setAside: [own] }, null))).toBe(own);
  });
});

describe("opening a ticket by its key", () => {
  const openInput = vi.fn(async (_input: contributions.EditorInput) => {});
  let off: () => void;
  beforeEach(() => {
    // Only a row somebody answers for can be picked.
    off = activatePlace();
    vi.spyOn(contributions, "editorService").mockReturnValue({ openInput } as never);
    useAgentPlace.setState({ picked: null });
    useFactory.setState({ factory });
  });
  afterEach(() => {
    off();
    vi.restoreAllMocks();
    openInput.mockClear();
    useFactory.setState(useFactory.getInitialState(), true);
  });

  it.each([
    ["the team's task", "CRT-733", "task:52"],
    ["the person's own ticket", "CRT-820", "task:57"],
    ["a followed one", "CRT-806", "task:58"],
  ])("goes to %s", async (_what, key, row) => {
    await openTicket(key);
    expect(pickedAgent()).toBe(row);
    expect(openInput.mock.calls.some(([input]) => input.kind === "factory.ticket")).toBe(false);
  });

  it("gives one that has no card a tab of its own", async () => {
    await openTicket("CRT-999");
    expect(useAgentPlace.getState().picked).toBeNull();
    expect(openInput).toHaveBeenCalledWith({
      kind: "factory.ticket",
      key: "factory.ticket:CRT-999",
      data: { key: "CRT-999" },
    });
  });
});
