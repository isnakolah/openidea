import { beforeEach, expect, it } from "vitest";
import { setView, viewOf } from "./view";

const keep = (project: string, view: string) =>
  localStorage.setItem(`openidea.factory.board.${project}`, JSON.stringify({ view }));

beforeEach(() => localStorage.clear());

it("reads the Design view that an earlier build kept, and the board for one it does not know", () => {
  keep("orders-design", "design");
  keep("orders-other", "timeline");
  expect(viewOf("orders-design").view).toBe("design");
  expect(viewOf("orders-other").view).toBe("board");
});

it("keeps the view that was left for the next start", () => {
  setView("orders-left", { view: "standup" });
  expect(JSON.parse(localStorage.getItem("openidea.factory.board.orders-left")!)).toMatchObject({ view: "standup" });
});
