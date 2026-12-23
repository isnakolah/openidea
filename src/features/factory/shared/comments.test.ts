import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { FactoryReceipt } from "@/platform/ipc";
import { provideNotificationService, type NotificationService } from "@/workbench/contributions";
import { fromIda, fromNoor, lateOrders } from "../sample/activity";
import { lead } from "../sample/people";
import { tableForTwo } from "../sample/table";
import * as store from "../store";
import { postNow, refOf, viewOf } from "./comments";

afterEach(() => vi.restoreAllMocks());

it("opens the ticket a comment was written on, on the ticket's own page", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  const ref = refOf(lateOrders(), "jira")!;
  expect(ref.label).toBe("CRT-733");
  ref.open();
  expect(run).toHaveBeenCalledWith("factory.ticket.open", "CRT-733");
});

describe("words posted at once", () => {
  const notify = vi.fn<NotificationService["notify"]>();
  beforeEach(() => {
    notify.mockReset();
    provideNotificationService({ notify } as never);
  });
  const receipt = { task: 52, made: "jira:90300" } as FactoryReceipt;

  it("go out as the person, and Undo takes them back", async () => {
    const act = vi.spyOn(store, "act").mockResolvedValue(receipt);
    expect(await postNow(52, "jira", "At 22:00 sharp.", "jira:90210")).toBe(receipt);
    expect(act).toHaveBeenLastCalledWith({
      type: "commentPostNow",
      task: 52,
      source: "jira",
      text: "At 22:00 sharp.",
      replyTo: "jira:90210",
    });
    const [said] = notify.mock.calls[0]!;
    expect(said.title).toBe("Posted in Jira as you.");
    const [undo] = said.actions!;
    expect(undo).toMatchObject({ label: "Undo", undo: true });
    undo!.run();
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(2));
    expect(act).toHaveBeenLastCalledWith({ type: "commentDelete", task: 52, comment: "jira:90300", reply: null });
    expect(notify.mock.calls[1]![0].title).toBe("Deleted in Jira.");
  });

  it("say nothing when they were refused", async () => {
    vi.spyOn(store, "act").mockResolvedValue(null);
    vi.spyOn(store, "loadTask").mockRejectedValue(new Error("gone"));
    expect(await postNow(52, "pullRequest", "Thanks")).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });
});

it("lets the text of every comment be copied, and names where it opens", () => {
  const members = tableForTwo({ members: [lead] }).members;
  const more = (c: typeof fromIda) => viewOf(lateOrders(), c, members, false, false).more!.map((a) => a.label);
  expect(more(fromIda)).toEqual(expect.arrayContaining(["Copy Text", "Copy Link", "Open in Jira"]));
  expect(more(fromNoor)).toEqual(expect.arrayContaining(["Copy Text", "Open on the Pull Request"]));
  expect(more(fromIda)).toEqual(expect.arrayContaining(["Add as Criterion", "Make This a Linked Task"]));
});
