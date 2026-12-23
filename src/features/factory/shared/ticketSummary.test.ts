import { expect, it } from "vitest";
import type { TaskCard } from "@/platform/ipc";
import { tableForTwo } from "../sample/table";
import { cardOfTicket, taskOfTicket, ticketOf } from "./ticketSummary";

const base = tableForTwo();
const card = (id: number, state: TaskCard["state"]): TaskCard => ({ ...base.cards[0]!, id, state });

it("finds a ticket's task and card by the key, however it is written", () => {
  const mirror: TaskCard["mirror"] = {
    kind: "assigned",
    key: "CRT-7",
    status: "To Do",
    category: "new",
    issueType: null,
    assignee: null,
    updated: null,
    pullRequests: [],
  };
  const shown = { ...card(1, "planned"), mirror };
  const linked = { ...card(2, "building"), ticket: "crt-7" };
  const external = { provider: "Jira", label: "CRT-8", url: null, state: null, pending: null };
  const tracked = { ...card(3, "review"), external } as TaskCard;
  const factory = { cards: [shown, linked, tracked], setAside: [] };
  expect(factory.cards.map(ticketOf)).toEqual(["CRT-7", "crt-7", "CRT-8"]);
  expect(cardOfTicket(factory, "CRT-7")?.id).toBe(1);
  expect(taskOfTicket(factory, "CRT-7")?.id).toBe(2);
  expect(taskOfTicket(factory, "CRT-8")?.id).toBe(3);
  expect([cardOfTicket(factory, "CRT-8"), taskOfTicket(factory, "CRT-9")]).toEqual([null, null]);
});

it("prefers the work that goes on to what is done or set aside for the same ticket", () => {
  const of = (id: number, state: TaskCard["state"]) => ({ ...card(id, state), ticket: "CRT-7" });
  const factory = { cards: [of(1, "done"), of(3, "building")], setAside: [of(2, "planned")] };
  expect(taskOfTicket(factory, "CRT-7")?.id).toBe(3);
  expect(taskOfTicket({ ...factory, cards: [of(1, "done")] }, "CRT-7")?.id).toBe(1);
});
