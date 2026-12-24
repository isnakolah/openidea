import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FrontFactory, FrontQuestion, ProjectFront, RecentProject } from "@/platform/ipc";

/** Commands with their arguments, as the host gets them. */
const sent = vi.fn();
const cancelRequest = vi.fn(async (_id: number) => {});
const trust = vi.fn(async (_path: string) => ({ status: "ok", data: { trusted: true } }));
vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return {
    ...real,
    isTauri: () => true,
    commands: {
      ...real.commands,
      projectFront: async (path: string, request: number, open: string[]) => ({
        status: "ok",
        data: await sent("project_front", { path, request, open }),
      }),
      projectFactoryAct: async (path: string, act: unknown) => ({
        status: "ok",
        data: await sent("project_factory_act", { path, act }),
      }),
      cancelRequest: (id: number) => cancelRequest(id),
      projectTrustStatus: (path: string) => trust(path),
    },
  };
});
const openAndRun = vi.fn();
const openAtFile = vi.fn();
vi.mock("./openAt", () => ({
  openAndRun: (...a: unknown[]) => openAndRun(...a),
  openAtFile: (...a: unknown[]) => openAtFile(...a),
}));

import { storeSession } from "@/editor/core/model/session";
import { IpcError } from "@/platform/ipc";
import { provideProjectFactories } from "@/workbench/contributions";
import { forgetFronts, REST_MS } from "./front";
import { FrontPage } from "./FrontPage";
import { filterRecent } from "./recent";
import type { ProjectEntry } from "./rows";

const orders: RecentProject = { name: "orders", path: "/w/orders", branch: "main", openedAtMs: null };
const entry = (project = orders): ProjectEntry => ({
  kind: "project",
  key: `project:${project.path}`,
  m: filterRecent([project], "")[0]!,
  factory: null,
  open: false,
  nested: false,
  recent: true,
});
const empty: ProjectFront = {
  files: [],
  isRepository: false,
  changes: null,
  commits: [],
  factory: null,
  problems: [],
};
const option = (id: string, label: string) => ({ id, label, detail: null, recommended: false });
const question: FrontQuestion = {
  id: "d1",
  revision: 3,
  task: 7,
  by: "Lead",
  question: "Should cancelled orders stay in the list?",
  options: [option("keep", "Keep them"), option("changes", "Something else")] as FrontQuestion["options"],
  inWindow: ["changes"],
};
const factory: FrontFactory = {
  paused: false,
  running: 1,
  needsYou: 1,
  question,
  work: [{ id: 7, name: "CRT-733", title: "List open orders", state: "building" as never }],
  doneSince: null,
};

let front: () => Promise<ProjectFront>;
let answer: () => Promise<FrontFactory>;
let dispose: () => void;

const settle = async () => {
  await act(async () => vi.advanceTimersByTimeAsync(REST_MS + 1));
  await act(async () => {});
};
async function show(project = orders) {
  const view = render(<FrontPage entry={entry(project)} />);
  await settle();
  return view;
}
const heads = () => screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  forgetFronts();
  front = async () => empty;
  answer = async () => ({ ...factory, needsYou: 0, question: null });
  sent.mockReset().mockImplementation((command: string) => (command === "project_front" ? front() : answer()));
  cancelRequest.mockClear();
  openAndRun.mockClear();
  openAtFile.mockClear();
  trust.mockReset().mockResolvedValue({ status: "ok", data: { trusted: true } });
  dispose = provideProjectFactories({
    list: async () => [],
    answers: (options) => [...options],
    stateWord: () => "Building",
  });
});
afterEach(() => {
  cleanup();
  dispose();
  localStorage.clear();
  vi.useRealTimers();
});

describe("FrontPage", () => {
  it("holds the places while it loads, then shows only the parts there are", async () => {
    front = async () => ({
      ...empty,
      isRepository: true,
      files: [{ path: "/w/orders/src/list.ts", relPath: "src/list.ts", status: null }],
      changes: { total: 7, files: [{ path: "/w/orders/a.ts", relPath: "a.ts", status: "modified" }] },
      commits: [
        { hash: "0123456789abcdef", shortHash: "01234567", subject: "List orders", author: "Noor Bakr", timeMs: 1 },
      ],
      factory: { ...factory, question: null, needsYou: 0 },
    });
    render(<FrontPage entry={entry()} />);
    expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open" })).toBeTruthy();
    await settle();
    expect(screen.queryByRole("status", { name: "Loading…" })).toBeNull();
    expect(heads()).toEqual(["Where you left off", "Factory", "Uncommitted changes", "Last commits"]);
    expect(screen.getByText("6 more")).toBeTruthy();
    fireEvent.click(screen.getByText("list.ts"));
    expect(openAtFile).toHaveBeenCalledWith(orders, "/w/orders/src/list.ts");
    fireEvent.click(screen.getByText("List orders"));
    expect(openAndRun).toHaveBeenLastCalledWith(orders, "vcs.showCommit", "0123456789abcdef");
    fireEvent.click(screen.getByText("List open orders"));
    expect(openAndRun).toHaveBeenLastCalledWith(orders, "factory.task.open", { task: 7 });
  });

  it("shows no empty heading, only that the project could join the factory", async () => {
    await show();
    expect(heads()).toEqual(["Factory"]);
    fireEvent.click(screen.getByRole("button", { name: "Make It a Factory" }));
    expect(openAndRun).toHaveBeenCalledWith(orders, "factory.setup.enable");
  });

  it("asks for the files its saved session had open", async () => {
    storeSession("/w/orders", {
      version: 1,
      layout: { kind: "pane", active: 0, tabs: [{ path: "/w/orders/a.ts" }] },
      activePane: 0,
      files: {},
    });
    await show();
    expect(sent).toHaveBeenCalledExactlyOnceWith(
      "project_front",
      expect.objectContaining({ path: "/w/orders", open: ["/w/orders/a.ts"] }),
    );
  });

  it("reads nothing while the highlight passes, and cancels a read it leaves", async () => {
    front = () => new Promise(() => {});
    const view = render(<FrontPage entry={entry()} />);
    view.rerender(<FrontPage entry={entry({ ...orders, name: "billing", path: "/w/billing" })} />);
    await settle();
    expect(sent.mock.calls.map(([, args]) => (args as { path: string }).path)).toEqual(["/w/billing"]);
    const { request } = sent.mock.calls[0]![1] as { request: number };
    view.unmount();
    expect(cancelRequest).toHaveBeenCalledExactlyOnceWith(request);
  });

  it("offers to try again when it could not be read, without the raw error", async () => {
    front = async () => {
      throw new IpcError({ kind: "io", message: "os error 5" } as never);
    };
    await show();
    expect(screen.getByText(/could not be read/)).toBeTruthy();
    expect(screen.queryByText(/os error/)).toBeNull();
    front = async () => empty;
    fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    await settle();
    expect(heads()).toEqual(["Factory"]);
  });

  it("offers to take a project off the list when its folder is gone", async () => {
    await show({ ...orders, missing: true });
    expect(sent).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
    expect(screen.getByRole("button", { name: "Remove from Recent Projects" })).toBeTruthy();
  });

  it("says which part could not be read, and does not offer a factory it cannot know of", async () => {
    front = async () => ({
      ...empty,
      isRepository: true,
      problems: [
        { part: "changes", reason: "tooSlow" },
        { part: "factory", reason: "newer" },
      ],
    });
    await show();
    expect(screen.getByText(/Too many files to check quickly/)).toBeTruthy();
    expect(screen.queryByText("Nothing to commit.")).toBeNull();
    expect(screen.getByText(/A newer OpenIDEA ran this factory last/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Make It a Factory" })).toBeNull();
  });
});

describe("FrontPage › question", () => {
  beforeEach(() => {
    front = async () => ({ ...empty, factory });
  });
  const asked = () => within(screen.getByRole("region", { name: "Needs you" }));

  it("answers without opening the project", async () => {
    await show();
    fireEvent.click(asked().getByRole("button", { name: "Keep them" }));
    await act(async () => {});
    expect(sent).toHaveBeenLastCalledWith("project_factory_act", {
      path: "/w/orders",
      act: { type: "decide", decision: "d1", revision: 3, option: "keep" },
    });
    expect(screen.queryByRole("region", { name: "Needs you" })).toBeNull();
    expect(screen.getByText("Keep them")).toBeTruthy();
    expect(openAndRun).not.toHaveBeenCalled();
  });

  it("opens the project at the question for an answer that needs its window", async () => {
    await show();
    const button = asked().getByRole("button", { name: "Something else" });
    expect(button).toHaveAttribute("title", "Opens the project at this question");
    fireEvent.click(button);
    expect(openAndRun).toHaveBeenCalledWith(orders, "factory.task.open", { task: 7 });
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it("only shows the question of a project that is not trusted", async () => {
    trust.mockResolvedValue({ status: "ok", data: { trusted: false } });
    await show();
    expect(asked().getByText(question.question)).toBeTruthy();
    expect(asked().queryByRole("button", { name: "Keep them" })).toBeNull();
    fireEvent.click(asked().getByRole("button", { name: "Open to Answer" }));
    expect(openAndRun).toHaveBeenCalledWith(orders, "factory.task.open", { task: 7 });
  });

  it("reads again when the question changed meanwhile", async () => {
    await show();
    answer = async () => {
      throw new IpcError({ kind: "outOfSync", message: "stale" } as never);
    };
    front = async () => ({ ...empty, factory: { ...factory, question: { ...question, question: "And refunds?" } } });
    fireEvent.click(asked().getByRole("button", { name: "Keep them" }));
    await act(async () => {});
    await settle();
    expect(screen.getByRole("alert").textContent).toMatch(/question changed/);
    expect(asked().getByText("And refunds?")).toBeTruthy();
  });

  it("says so when the answer was not recorded, and keeps the question", async () => {
    await show();
    answer = async () => {
      throw new IpcError({ kind: "unavailable", message: "locked" } as never);
    };
    fireEvent.click(asked().getByRole("button", { name: "Keep them" }));
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toMatch(/not recorded/);
    expect(asked().getByRole("button", { name: "Keep them" })).toBeEnabled();
  });
});
