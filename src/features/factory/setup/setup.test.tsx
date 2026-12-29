import { act as reactAct, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emitLocalIdeEvent, IpcError, type Setup, type SetupEdit } from "@/platform/ipc";
import { historyRead, historyReading, fromIdea } from "../sample/setup";
import { registerActions } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { task42 } from "../sample/task42";
import { useFactory } from "../store";
import { commandIn, MissingRunner, needsOf, numbersOf } from "./MissingRunner";
import { continueWish, keepWish, keptWish, locationError } from "./newProject";
import { commonFolder, limitRows } from "./Review";
import { SetupTab } from "./SetupTab";
import {
  acceptSetup,
  blockers,
  cancelReading,
  editSetup,
  loadSetup,
  setupPhase,
  startSetup,
  startSetupStore,
  undoStart,
  useSetup,
} from "./store";

const client = vi.hoisted(() => ({
  setup: vi.fn(),
  setupStart: vi.fn(),
  setupEdit: vi.fn(),
  setupCancel: vi.fn(),
  activate: vi.fn(),
  undoStart: vi.fn(),
  snapshot: vi.fn(async () => null),
}));
vi.mock("../client", () => ({ factoryClient: () => client }));

const fresh = useSetup.getInitialState();
const stale = () => new IpcError({ kind: "outOfSync", message: "The review is at revision 8" });

beforeEach(() => {
  vi.useFakeTimers();
  useSetup.setState(fresh, true);
  for (const f of Object.values(client)) f.mockReset();
  client.snapshot.mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

const open = (setup: Setup) => {
  client.setup.mockResolvedValue(setup);
  return loadSetup();
};

describe("edits by revision", () => {
  it("sends the revision on show and takes the answer", async () => {
    await open(historyRead());
    client.setupEdit.mockImplementation(async (revision: number, edit: SetupEdit) => {
      expect([revision, edit.type]).toEqual([7, "answer"]);
      return historyRead({ revision: 8 });
    });
    expect(await editSetup({ type: "answer", question: "hold", option: 1 })).toBe(true);
    expect(useSetup.getState().setup?.revision).toBe(8);
  });

  it("shows the newer review after a conflict and does not repeat the change", async () => {
    await open(historyRead());
    client.setupEdit.mockRejectedValue(stale());
    client.setup.mockResolvedValue(historyRead({ revision: 8 }));
    expect(await editSetup({ type: "correct", correction: "merge-home", apply: true })).toBe(false);
    expect(useSetup.getState()).toMatchObject({ moved: true, busy: false, setup: { revision: 8 } });
    expect(client.setupEdit).toHaveBeenCalledTimes(1);
  });

  it("sends quick changes one after the other, each from the one before it", async () => {
    await open(historyRead());
    client.setupEdit.mockImplementation(async (revision: number) => historyRead({ revision: revision + 1 }));
    const sent = ["menu", "home", "form"].map((task) => editSetup({ type: "whose", task, whose: "team" }));
    expect(await Promise.all(sent)).toEqual([true, true, true]);
    expect(client.setupEdit.mock.calls.map(([revision]) => revision)).toEqual([7, 8, 9]);
  });

  it("does not start a factory from an older review", async () => {
    await open(historyRead({ corrections: [] }));
    client.activate.mockRejectedValue(stale());
    client.setup.mockResolvedValue(historyRead({ corrections: [], revision: 8 }));
    expect(await acceptSetup()).toBe(false);
    expect(client.activate).toHaveBeenCalledExactlyOnceWith(7, false);
    expect(useSetup.getState().setup?.revision).toBe(8);
  });

  it("keeps the review when starting fails", async () => {
    await open(historyRead({ corrections: [] }));
    client.activate.mockRejectedValue(new Error("The disk is full"));
    expect(await acceptSetup()).toBe(false);
    expect(useSetup.getState()).toMatchObject({ error: "The disk is full", setup: { revision: 7 } });
  });
});

describe("accepting", () => {
  it("waits for the answers it needs", async () => {
    await open(historyRead());
    expect(blockers(historyRead())).toHaveLength(1);
    expect(await acceptSetup()).toBe(false);
    expect(client.activate).not.toHaveBeenCalled();
  });

  it("is refused while another tool runs the project", () => {
    expect(blockers(historyRead({ corrections: [], external: "inspect" }))).toHaveLength(1);
  });

  it("starts once, also on a double press, and keeps what was found to be read", async () => {
    await open(historyRead({ corrections: [] }));
    client.activate.mockImplementation(async () => {
      client.setup.mockResolvedValue(historyRead({ corrections: [], acceptedMs: 5 }));
    });
    expect(await Promise.all([acceptSetup(), acceptSetup()])).toEqual([true, false]);
    expect(client.activate).toHaveBeenCalledTimes(1);
    expect(useSetup.getState().setup?.acceptedMs).toBe(5);
    expect(await acceptSetup()).toBe(false);
    expect(client.activate).toHaveBeenCalledTimes(1);
  });

  it("starts from the last correction, also when it was still on its way", async () => {
    await open(historyRead({ corrections: [] }));
    client.setupEdit.mockResolvedValue(historyRead({ corrections: [], revision: 8 }));
    client.activate.mockResolvedValue(undefined);
    void editSetup({ type: "first", task: "menu" });
    expect(await acceptSetup()).toBe(true);
    expect(client.activate).toHaveBeenCalledExactlyOnceWith(8, false);
  });

  it("asks an existing project for no goal: its first card says it", () => {
    const { delegation } = historyRead();
    const none = { corrections: [], delegation: { ...delegation, goal: "" } };
    expect(blockers(historyRead(none))).toEqual([]);
    expect(blockers(historyRead({ ...none, idea: "A booking site" }))).toEqual(["The goal is empty."]);
  });

  it("opens the plan again when the start is taken back, before the factory is gone", async () => {
    await open(historyRead({ acceptedMs: 5 }));
    client.undoStart.mockResolvedValue(undefined);
    client.setup.mockResolvedValue(historyRead());
    client.snapshot.mockImplementation(async () => {
      expect(useSetup.getState().setup?.acceptedMs ?? null).toBeNull();
      return null;
    });
    expect(await undoStart()).toBe(true);
    expect(client.snapshot).toHaveBeenCalled();
    expect(setupPhase(useSetup.getState())).toBe("ready");
  });
});

describe("reading", () => {
  it("follows the reading until it is done", async () => {
    await open(historyReading());
    const off = startSetupStore();
    client.setup.mockResolvedValue(historyRead());
    await reactAct(async () => emitLocalIdeEvent({ type: "factoryChanged", revision: 0, tasks: [] }));
    expect(useSetup.getState().setup?.reading).toBe(false);
    off();
    client.setup.mockClear();
    await reactAct(async () => emitLocalIdeEvent({ type: "factoryChanged", revision: 0, tasks: [] }));
    expect(client.setup).not.toHaveBeenCalled();
  });

  it("asks for no setup in a window without a project", async () => {
    client.setup.mockRejectedValue(new Error("no project is open in this window"));
    useProject.setState({ project: null });
    const off = startSetupStore();
    await reactAct(async () => {});
    expect(client.setup).not.toHaveBeenCalled();
    expect(useSetup.getState().error).toBeNull();
    client.setup.mockResolvedValue(null);
    await reactAct(async () =>
      useProject.setState({ project: { root: "/dev/orders" } as ReturnType<typeof useProject.getState>["project"] }),
    );
    expect(client.setup).toHaveBeenCalledTimes(1);
    client.setup.mockClear();
    await reactAct(async () => useProject.setState({ project: null }));
    expect(client.setup).not.toHaveBeenCalled();
    off();
  });

  it("keeps the newer review when an older copy arrives after an edit", async () => {
    await open(historyRead({ revision: 9 }));
    client.setup.mockResolvedValue(historyRead({ revision: 8 }));
    await loadSetup();
    expect(useSetup.getState().setup?.revision).toBe(9);
  });

  it("cancels, keeps what was read and goes on", async () => {
    await open(historyReading());
    client.setupCancel.mockResolvedValue(undefined);
    await cancelReading();
    expect(client.setup).toHaveBeenCalledTimes(1);
    expect(useSetup.getState()).toMatchObject({ stopped: true, setup: { reading: false } });
    expect(useSetup.getState().setup!.found).toEqual(historyReading().found);
    client.setupStart.mockResolvedValue(historyReading());
    await startSetup({ idea: null, kind: null, sources: null, host: null });
    expect(useSetup.getState()).toMatchObject({ stopped: false, setup: { reading: true } });
  });

  it("ignores a late answer of the reading that was cancelled", async () => {
    let answer = (_: Setup) => {};
    client.setup.mockReturnValue(new Promise<Setup>((r) => (answer = r)));
    const late = loadSetup();
    client.setupStart.mockResolvedValue(fromIdea());
    await startSetup({ idea: "x", kind: null, sources: [], host: null });
    answer(historyReading());
    await late;
    expect(useSetup.getState().setup?.id).toBe("setup-idea");
  });
});

describe("the tab of a project made from an idea", () => {
  const run = vi.fn();
  let off = () => {};
  beforeEach(() => {
    run.mockReset();
    const ids = ["factory.board.open", "factory.setup.enable"];
    off = registerActions(ids.map((id) => ({ id, title: id, run: () => run(id) })));
    useProject.setState({ project: { root: "/work/orders", name: "orders" } as never });
  });
  afterEach(() => {
    off();
    useProject.setState({ project: null });
  });
  const show = async (setup: Setup | null) => {
    client.setup.mockResolvedValue(setup);
    await loadSetup();
    render(<SetupTab />);
  };
  const press = (name: string) => reactAct(async () => fireEvent.click(screen.getByRole("button", { name })));

  it("waits for the Lead, then shows the review; Stop goes there at once", async () => {
    await show({ ...fromIdea(), reading: true });
    expect(screen.getByText("The Lead is thinking it through")).toBeTruthy();
    client.setupCancel.mockResolvedValue(undefined);
    await press("Stop");
    expect(client.setupCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "Review and start" })).toBeTruthy();
  });

  it("opens on its main button, and the stroke starts it once from anywhere on the page", async () => {
    const review = { ...fromIdea(), reading: false };
    await show(review);
    const start = screen.getByRole("button", { name: /^Start the Factory/ });
    expect(start).toHaveFocus();
    client.activate.mockResolvedValue(undefined);
    const page = document.querySelector<HTMLElement>("[tabindex='-1']")!;
    page.focus();
    await reactAct(async () => void fireEvent.keyDown(page, { key: "Enter", metaKey: true, ctrlKey: true }));
    expect(client.activate).toHaveBeenCalledTimes(1);
  });

  it("leads to Work when an older version left it open for an existing project", async () => {
    await show(historyRead());
    expect(screen.queryByRole("heading", { name: "Review and start" })).toBeNull();
    await press("Open the Board");
    expect(run).toHaveBeenCalledExactlyOnceWith("factory.board.open");
  });

  it("offers the one command where nothing is set up", async () => {
    await show(null);
    await press("Make orders a Factory");
    expect(run).toHaveBeenCalledExactlyOnceWith("factory.setup.enable");
    expect(client.setupStart).not.toHaveBeenCalled();
  });
});

describe("the review's words", () => {
  it("names what an edit of the limits replaced", () => {
    const { limits } = historyRead();
    const rows = limitRows(limits, { ...limits, spendUsd: 40, diskGb: null });
    expect(rows.filter((r) => r.was).map((r) => [r.name, r.value, r.was])).toEqual([
      ["Spend", "$60", "$40"],
      ["Disk", "40 GB", "No limit"],
    ]);
  });

  it("finds the folder files share", () => {
    expect(commonFolder([".openidea/factory/a.md", ".openidea/factory/b/c.yaml"])).toBe(".openidea/factory/");
    expect(commonFolder(["AGENTS.md", ".openidea/x"])).toBe("");
  });

  it("numbers the checks that did not run", () => {
    const check = (state: "passed" | "noRunner") => ({ state }) as Parameters<typeof numbersOf>[0][number];
    expect(numbersOf([check("passed"), check("noRunner"), check("passed"), check("noRunner")])).toBe("2 and 4");
  });
});

describe("who can run what", () => {
  it("takes a command only as the Tester wrote it", () => {
    expect(commandIn(["No browser here.", "Run `npx playwright install` once"])).toBe("npx playwright install");
    expect(commandIn(["Needs a phone", null])).toBe("");
  });

  it("groups the checks by what they lack and leaves out those nobody tried", () => {
    const check = (state: string, note: string | null = null) =>
      ({ state, note }) as Parameters<typeof needsOf>[0][number];
    expect(
      needsOf([
        check("passed"),
        check("noRunner", "Needs a phone"),
        check("failed"),
        check("notRun"),
        check("noRunner", "Needs a phone"),
      ]),
    ).toEqual([
      { numbers: "1, 3", need: null, missing: false },
      { numbers: "2, 5", need: "Needs a phone", missing: true },
    ]);
  });
});

describe("a sentence kept for a new project", () => {
  it("survives a restart and tolerates damage", () => {
    keepWish({ idea: "A booking site", kind: null, root: "/p" });
    expect(keptWish()).toEqual({ idea: "A booking site", kind: null, root: "/p" });
    localStorage.setItem("openidea.factory.wish", "{broken");
    expect(keptWish()).toBeNull();
  });

  it("starts the review in the folder it was made for, and in no other", async () => {
    const at = (root: string) => ({ root }) as ReturnType<typeof useProject.getState>["project"];
    keepWish({ idea: "A jumping fox", kind: "game", root: "/dev/fox" });
    client.setupStart.mockResolvedValue(fromIdea());
    useProject.setState({ project: at("/dev/other") });
    await continueWish();
    expect(client.setupStart).not.toHaveBeenCalled();
    useProject.setState({ project: at("/dev/fox") });
    await continueWish();
    expect(client.setupStart).toHaveBeenCalledWith({ idea: "A jumping fox", kind: "game", sources: null, host: null });
    expect(keptWish()).toBeNull();
    useProject.setState({ project: null });
  });

  it("says why no folder can be made", () => {
    expect(locationError("")).toMatch(/where the folder goes/);
    expect(locationError("~/dev")).toMatch(/absolute/);
    expect(locationError("/Users/me/dev")).toBeNull();
    expect(locationError("C:\\dev")).toBeNull();
  });
});

it("the checks without a place to run open on the first way to run them", async () => {
  const detail = task42("10:08");
  const checks = detail.checks.map((c, i) => ({ ...c, state: i === 1 ? ("noRunner" as const) : c.state }));
  useFactory.setState({ details: new Map([[42, { ...detail, checks }]]) });
  await reactAct(async () => {
    render(<MissingRunner input={{ kind: "runner", key: "runner", data: { task: 42 } }} />);
  });
  expect(document.activeElement).toHaveAttribute("data-page-first");
  useFactory.setState({ details: new Map() });
});
