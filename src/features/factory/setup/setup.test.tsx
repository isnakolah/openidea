import { act as reactAct, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emitLocalIdeEvent, IpcError, type Setup, type SetupEdit } from "@/platform/ipc";
import { historyRead, historyReading, fromIdea } from "../sample/setup";
import { useProject } from "@/platform/project";
import { useFactory } from "../store";
import { evidenceRows } from "./Findings";
import { commandIn, needsOf, numbersOf } from "./MissingRunner";
import { acceptDraft, continueWish, goesTo, isDraft, keepWish, keptWish, suggestName } from "./newProject";
import { commonFolder, limitRows } from "./Review";
import { SetupTab } from "./SetupTab";
import {
  acceptSetup,
  blockers,
  cancelReading,
  editSetup,
  loadSetup,
  startSetup,
  startSetupStore,
  useSetup,
} from "./store";

const client = vi.hoisted(() => ({
  setup: vi.fn(),
  setupStart: vi.fn(),
  setupEdit: vi.fn(),
  setupCancel: vi.fn(),
  activate: vi.fn(),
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

  it("does not start a factory from an older review", async () => {
    await open(historyRead({ corrections: [] }));
    client.activate.mockRejectedValue(stale());
    client.setup.mockResolvedValue(historyRead({ corrections: [], revision: 8 }));
    expect(await acceptSetup()).toBe(false);
    expect(client.activate).toHaveBeenCalledExactlyOnceWith(7);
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

  it("starts once, also on a double press", async () => {
    await open(historyRead({ corrections: [] }));
    client.activate.mockResolvedValue(undefined);
    expect(await Promise.all([acceptSetup(), acceptSetup()])).toEqual([true, false]);
    expect(client.activate).toHaveBeenCalledTimes(1);
    expect(useSetup.getState().setup).toBeNull();
    expect(useFactory.getState().started).toBe(historyRead().files.length);
  });

  it("does not say that nothing else changed when an existing file did", async () => {
    const [first, ...rest] = historyRead().files;
    await open(historyRead({ corrections: [], files: [{ ...first!, exists: true }, ...rest] }));
    client.activate.mockResolvedValue(undefined);
    expect(await acceptSetup()).toBe(true);
    expect(useFactory.getState().started).toBeNull();
  });
});

describe("own corrections", () => {
  const sent = () => client.setupEdit.mock.calls.map(([revision, edit]) => [revision, edit as SetupEdit]);
  const press = (name: string | RegExp) => reactAct(async () => fireEvent.click(screen.getByRole("button", { name })));

  it("leaves a question to the Lead, which then stops nothing", async () => {
    await open(historyRead());
    const [first, ...rest] = historyRead().corrections;
    client.setupEdit.mockResolvedValue(
      historyRead({ revision: 8, corrections: [{ ...first!, unsure: true }, ...rest] }),
    );
    useSetup.setState({ step: "check" });
    render(<SetupTab />);
    await press(/^Not sure/);
    expect(sent()).toEqual([[7, { type: "unsure", correction: "attach-7c2e1d0" }]]);
    expect(blockers(useSetup.getState().setup!)).toEqual([]);
    expect(screen.getByText("Left to the Lead")).toBeTruthy();
  });

  it("splits a card into the pieces that were named", async () => {
    await open(historyRead());
    client.setupEdit.mockResolvedValue(historyRead({ revision: 8 }));
    useSetup.setState({ step: "check" });
    render(<SetupTab />);
    await press("Split…");
    expect(screen.getByRole("button", { name: "Split" })).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByRole("textbox", { name: "New cards, one on each line" }), {
      target: { value: "The form\nOpening hours\n" },
    });
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Split" })));
    expect(sent()).toEqual([[7, { type: "propose", kind: "split", tasks: ["menu"], note: "The form\nOpening hours" }]]);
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

  it("keeps the newer review when an older copy arrives after an edit", async () => {
    await open(historyRead({ revision: 9 }));
    client.setup.mockResolvedValue(historyRead({ revision: 8 }));
    await loadSetup();
    expect(useSetup.getState().setup?.revision).toBe(9);
  });

  it("adds a folder or file to what is read", async () => {
    await open(historyReading());
    client.setupEdit.mockResolvedValue(historyReading());
    render(<SetupTab />);
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Add Source…" })));
    fireEvent.change(screen.getByRole("textbox", { name: "Folder or file" }), { target: { value: " docs/notes " } });
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Add" })));
    expect(client.setupEdit).toHaveBeenCalledWith(historyReading().revision, { type: "addSource", path: "docs/notes" });
  });

  it("cancels, keeps what was read and continues with the same sources", async () => {
    await open(historyReading());
    client.setupCancel.mockResolvedValue(undefined);
    await cancelReading();
    expect(client.setup).toHaveBeenCalledTimes(1);
    render(<SetupTab />);
    expect(screen.getByText("Finish mobile checkout")).toBeTruthy();
    client.setupStart.mockResolvedValue(historyReading());
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Continue Reading" })));
    expect(client.setupStart).toHaveBeenCalledWith(
      expect.objectContaining({ sources: ["commits", "worktrees", "sessions", "github"] }),
    );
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

  it("opens a review left open at its next step", async () => {
    await open(historyRead());
    expect(useSetup.getState().step).toBe("check");
    useSetup.setState(fresh, true);
    await open(historyRead({ corrections: [] }));
    expect(useSetup.getState().step).toBe("review");
  });
});

describe("the review's words", () => {
  it("answers a question about history from the keyboard", async () => {
    await open(historyRead());
    client.setupEdit.mockResolvedValue(historyRead({ revision: 8 }));
    render(<SetupTab />);
    await reactAct(async () =>
      fireEvent.keyDown(screen.getByRole("region", { name: /Menu page: evidence/ }), { key: "2" }),
    );
    expect(client.setupEdit).toHaveBeenCalledWith(7, { type: "correct", correction: "attach-7c2e1d0", apply: false });
  });

  it("splits labelled evidence", () => {
    expect(evidenceRows(["For: Same week.", "just text", "at 10:41 it ran"])).toEqual([
      ["For", "Same week."],
      [null, "just text"],
      [null, "at 10:41 it ran"],
    ]);
  });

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

  it("keeps where a draft goes, and never takes the draft for the project", async () => {
    const draft = "/data/factory-drafts/booking-site";
    expect(isDraft(draft)).toBe(true);
    expect(goesTo("/Users/me/dev/shop")).toBe("/Users/me/dev/shop");
    expect(goesTo(draft)).toBeNull();
    await open(fromIdea());
    await acceptDraft(draft);
    expect(client.activate).not.toHaveBeenCalled();
    expect(useSetup.getState().error).toMatch(/not known/);
    localStorage.setItem("openidea.factory.drafts", JSON.stringify({ [draft]: { location: "/dev/", name: "shop" } }));
    expect(goesTo(draft)).toBe("/dev/shop");
  });

  it("gives an accepted review again in the new folder, then starts it", async () => {
    let now = fromIdea();
    const { kind, questions, limits, team, delegation, plan } = now;
    const answers = questions.map((q, i) => (i === 0 ? { ...q, answer: q.answer === 0 ? 1 : 0 } : q));
    const spent = { ...limits, spendUsd: 25 };
    keepWish({
      idea: now.idea!,
      kind: kind.id,
      root: "/dev/shop",
      accepted: { kind, questions: answers, limits: spent, team, delegation, plan },
    });
    useProject.setState({ project: { root: "/dev/shop" } as ReturnType<typeof useProject.getState>["project"] });
    client.setupStart.mockImplementation(async () => now);
    const sent: string[] = [];
    client.setupEdit.mockImplementation(async (revision: number, edit: SetupEdit) => {
      expect(revision).toBe(now.revision);
      sent.push(edit.type);
      if (edit.type === "answer") now = { ...now, questions: answers };
      return (now = { ...now, revision: revision + 1 });
    });
    await continueWish();
    expect(sent).toEqual(["answer", "setLimits", "setTeam", "setDelegation", "setPlan"]);
    expect(client.activate).toHaveBeenCalledWith(now.revision);
    expect(keptWish()).toBeNull();
    useProject.setState({ project: null });
  });

  it("does not start a review that could not be given again whole", async () => {
    const setup = fromIdea();
    const { kind, questions, limits, team, delegation, plan } = setup;
    keepWish({
      idea: "x",
      kind: null,
      root: "/dev/shop",
      accepted: { kind, questions, limits, team, delegation, plan },
    });
    useProject.setState({ project: { root: "/dev/shop" } as ReturnType<typeof useProject.getState>["project"] });
    client.setupStart.mockResolvedValue(setup);
    client.setupEdit.mockRejectedValue(new Error("The limits are not valid"));
    await continueWish();
    expect(client.activate).not.toHaveBeenCalled();
    expect(useSetup.getState().error).toBe("The limits are not valid");
    useProject.setState({ project: null });
  });

  it("suggests a folder name", () => {
    expect(suggestName("A booking site for a small restaurant: tables, menu")).toBe("booking-site-small-restaurant");
    expect(suggestName("  ")).toBe("");
  });
});
