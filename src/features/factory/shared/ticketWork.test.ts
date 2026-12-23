import { afterEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { TicketWork } from "@/platform/ipc";
import * as links from "@/platform/openUrl";
import { ticketScenes } from "../sample/ticket";
import { openWork, workInShort, workOn } from "./ticketWork";

const work = (over: Partial<TicketWork>): TicketWork => ({
  ...workOn(ticketScenes.TicketFollow!().factory, "CRT-806")[0]!,
  ...over,
});

afterEach(() => void vi.restoreAllMocks());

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
});
