import { afterEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { FactorySnapshot, ProjectInfo, TicketWork } from "@/platform/ipc";
import * as links from "@/platform/openUrl";
import { useProject } from "@/platform/project";
import * as contributions from "@/workbench/contributions";
import { ticketScenes } from "../sample/ticket";
import * as store from "../store";
import { setNow } from "./format";
import type { InRepository, RepositorySummary } from "./repositoryTypes";
import { openWork, takeOff, takeOffLabel, workInShort, workOn } from "./ticketWork";

const work = (over: Partial<TicketWork & InRepository>): TicketWork & InRepository => ({
  ...workOn(ticketScenes.TicketFollow!().factory, "CRT-806")[0]!,
  ...over,
});

afterEach(() => {
  vi.restoreAllMocks();
  setNow(null);
  useProject.setState({ project: null });
  store.useFactory.setState(store.useFactory.getInitialState(), true);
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

  it("opens in the Git log of its own repository", () => {
    const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
    const notify = vi.fn();
    vi.spyOn(contributions, "notifications").mockReturnValue({ notify } as never);
    const repository = (id: string, root: string | null, home = false) =>
      ({ id, name: id, root, home }) as RepositorySummary;
    const repositories = [
      repository("home", "/dev/orders", true),
      repository("payments", "/dev/my payments"),
      repository("notify", null),
    ];
    const factory = { ...ticketScenes.TicketFollow!().factory, repositories } as FactorySnapshot;
    useProject.setState({ project: { root: "/dev/orders", name: "orders" } as ProjectInfo });
    store.useFactory.setState({ factory });

    openWork(work({ kind: "commits", target: "a1b2c3d", repository: "payments" }));
    expect(run).toHaveBeenLastCalledWith("vcs.log.revealBookmark", "git-log:%2Fdev%2Fmy%20payments#a1b2c3d");
    openWork(work({ kind: "branch", target: "fix/CRT-806", repository: "payments" }));
    expect(run).toHaveBeenLastCalledWith("vcs.log.revealBookmark", "git-log:%2Fdev%2Fmy%20payments#fix/CRT-806");
    openWork(work({ kind: "commits", target: "a1b2c3d" }));
    expect(run).toHaveBeenLastCalledWith("vcs.showCommit", "a1b2c3d");
    openWork(work({ kind: "branch", target: "fix/CRT-806", repository: "notify" }));
    expect(run).toHaveBeenCalledTimes(3);
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "notify has no folder on this computer." }));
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
