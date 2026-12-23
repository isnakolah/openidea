import { afterEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { TicketWork } from "@/platform/ipc";
import * as links from "@/platform/openUrl";
import * as contributions from "@/workbench/contributions";
import { at } from "../sample/people";
import { ticketScenes } from "../sample/ticket";
import * as store from "../store";
import { setNow } from "./format";
import { detailsOfWork, openWork, rowOfWork, takeOff, takeOffLabel, workInShort, workOn } from "./ticketWork";

const work = (over: Partial<TicketWork>): TicketWork => ({
  ...workOn(ticketScenes.TicketFollow!().factory, "CRT-806")[0]!,
  ...over,
});

afterEach(() => {
  vi.restoreAllMocks();
  setNow(null);
});

describe("work on a ticket", () => {
  it("is that of the ticket's own key", () => {
    const { factory } = ticketScenes.TicketFollow!();
    expect(workOn(factory, "CRT-806").map((w) => w.kind)).toEqual(["conversation", "branch", "commits", "pullRequest"]);
    expect(workOn(factory, "CRT-80")).toEqual([]);
    expect(workOn(factory, "CRT-820")).toEqual([]);
    expect(workOn(null, "CRT-806")).toEqual([]);
  });

  it("says who is at it, else how much there is", () => {
    expect(workInShort([])).toBeNull();
    expect(workInShort([work({})])).toBe("Claude Code is on it");
    expect(workInShort([work({ state: "resting" }), work({ state: "resting" })])).toBe("2 linked");
  });

  it("is imported first when it was held in another app, and a pull request opens where it is", () => {
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
    const open = vi.spyOn(links, "openExternalUrl").mockResolvedValue(undefined as never);
    openWork(work({ outside: true }));
    expect(run).toHaveBeenLastCalledWith("agents.importSessions");
    openWork(work({ kind: "pullRequest", url: "https://dev.azure.com/example/pullrequest/8812" }));
    expect(open).toHaveBeenCalledWith("https://dev.azure.com/example/pullrequest/8812");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("says what it is, who did it and when", () => {
    setNow(at("15:05"));
    const yesterday = { atMs: at("16:20", -1) };
    expect(detailsOfWork(work({ outside: false }))).toEqual({
      text: "Fill the reason of older refunds",
      sub: "Claude Code, today 15:03",
    });
    expect(detailsOfWork(work({ outside: true, ...yesterday })).sub).toBe("Claude Code outside the IDE, yesterday");
    expect(detailsOfWork(work({ kind: "branch", title: "fix/a", who: null, ...yesterday }))).toEqual({
      text: "fix/a",
      sub: "Yesterday",
    });
    expect(detailsOfWork(work({ kind: "commits", title: "List the refunds", count: 4 }))).toEqual({
      text: "4 commits",
      sub: "Newest: List the refunds",
    });
    const request = (over: Partial<TicketWork>) =>
      detailsOfWork(work({ kind: "pullRequest", target: "8812", who: "Ida Holm", ...over }));
    expect(request({ state: "draft" })).toEqual({ text: "8812", sub: "Draft, by Ida Holm" });
    expect(request({ state: "open", who: null }).sub).toBe("Open");
    expect(rowOfWork("commits")).toBe("Commits");
  });

  it("is taken off with a way back", async () => {
    const act = vi.spyOn(store, "act").mockResolvedValue({} as never);
    const notify = vi.fn();
    vi.spyOn(contributions, "notifications").mockReturnValue({ notify } as never);
    const branch = work({ kind: "branch", id: "branch:a", change: "found-a" });
    expect(takeOffLabel(branch, "CRT-806")).toBe("Take the branch off CRT-806");
    expect(await takeOff(branch, "CRT-806", 58)).toBe(true);
    expect(act).toHaveBeenLastCalledWith({ type: "undoChange", change: "found-a" });
    const [said] = notify.mock.lastCall as [{ title: string; actions: { label: string; run: () => void }[] }];
    expect(said.title).toBe("Taken off CRT-806. It stays off unless new work names the ticket.");
    said.actions[0]!.run();
    expect(act).toHaveBeenLastCalledWith({ type: "putBackWork", task: 58, work: "branch:a" });
  });

  it("stays where it is when the factory refuses, and says nothing of its own", async () => {
    vi.spyOn(store, "act").mockResolvedValue(null);
    const notify = vi.spyOn(contributions, "notifications");
    expect(await takeOff(work({}), "CRT-806", 58)).toBe(false);
    expect(await takeOff(work({ change: null }), "CRT-806", 58)).toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });
});
