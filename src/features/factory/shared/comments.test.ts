import { expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { lateOrders } from "../sample/activity";
import { refOf } from "./comments";

it("opens the ticket a comment was written on, on the ticket's own page", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  const ref = refOf(lateOrders(), "jira")!;
  expect(ref.label).toBe("ORD-733");
  ref.open();
  expect(run).toHaveBeenCalledWith("factory.ticket.open", "ORD-733");
});
