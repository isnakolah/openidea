import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Decision, TaskState } from "@/platform/ipc";
import { at } from "../sample/people";
import { card, decision, paymentRule, tableForTwo } from "../sample/table";
import { task50 } from "../sample/task-others";
import * as badge from "./NeedsBadge";
import { needsOf } from "./needs";
import { NeedsYou } from "./NeedsYou";

afterEach(() => void vi.restoreAllMocks());

const ask = (id: string, time: string, over: Partial<Decision> = {}) =>
  decision(id, `${id}?`, at(time), { task: 52, ...over });
const table = (state: TaskState, decisions: Decision[]) => tableForTwo({ cards: [card(52, { state })], decisions });

it("puts what holds work up first, the oldest question before the next", () => {
  const factory = table("building", [
    ask("grant", "09:00"),
    ask("later", "09:40", { blocks: [52] }),
    ask("first", "09:20", { blocks: [52] }),
    ask("other", "09:30", { blocks: [47] }),
  ]);
  expect(needsOf(factory, 52).map((n) => [n.text, n.sub, n.blocking])).toEqual([
    ["first?", "Blocks #52 until you answer", true],
    ["other?", "Blocks #47 until you answer", true],
    ["later?", "Blocks #52 until you answer", true],
    ["grant?", "Not blocking", false],
  ]);
});

it("says that a task nobody works on waits, whatever the question names", () => {
  expect(needsOf(table("needsYou", [ask("stuck", "09:00")]), 52)[0]).toMatchObject({
    sub: "Blocks #52 until you answer",
    blocking: true,
  });
});

it("leaves out what is settled, what is about another task, and boards that only read", () => {
  const settled = [ask("done", "09:00", { state: "answered" }), ask("else", "09:00", { task: 47 }), paymentRule];
  expect(needsOf(table("building", settled), 52)).toEqual([]);
  const factory = tableForTwo();
  expect(needsOf(factory, 50)).toHaveLength(1);
  expect(needsOf({ ...factory, external: "inspect" }, 50)).toEqual([]);
  expect(needsOf({ ...factory, host: { ...factory.host, connected: false } }, 50)).toEqual([]);
});

it("finds a question that only the opened task knows, once", () => {
  expect(needsOf(tableForTwo({ decisions: [] }), 50, task50())).toHaveLength(1);
  expect(needsOf(tableForTwo(), 50, task50())).toHaveLength(1);
});

it("lists them, each opening its question over its own row", () => {
  const open = vi.spyOn(badge, "openNeed").mockImplementation(() => {});
  const factory = tableForTwo();
  render(<NeedsYou needs={needsOf(factory, 50)} />);
  expect(screen.getByRole("region", { name: "Needs you" })).toHaveTextContent("Needs you1");
  const row = screen.getByRole("button", { name: /^Allow the change to the payment rule\?/ });
  expect(row).toHaveAttribute("aria-haspopup", "dialog");
  fireEvent.click(row);
  expect(open).toHaveBeenCalledWith(factory.decisions[0], row);
});

it("is not there when nothing waits", () => {
  const { container } = render(<NeedsYou needs={[]} />);
  expect(container).toBeEmptyDOMElement();
});
