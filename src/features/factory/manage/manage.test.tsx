import { act as reactAct, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerActions } from "@/platform/actions";
import { setContext } from "@/platform/context";
import type { FactoryAction, FactorySnapshot, MemoryHit, PullRequest, Skill } from "@/platform/ipc";
import { provideNotificationService, type NotificationService } from "@/workbench/contributions";
import { setNow } from "../shared/format";
import {
  buildRetro,
  cleaning,
  diskQuestion,
  editTexts,
  footerHits,
  grants,
  later,
  ownEdits,
  skills,
  task42Later,
  usage,
  withOwnEdit,
} from "../sample/manage";
import { at } from "../sample/people";
import { tableForTwo } from "../sample/table";
import { task42 } from "../sample/task42";
import { useFactory } from "../store";
import { dropDrafts } from "./drafts";
import { inLedgerOrder } from "./Delegation";
import { EditsSection } from "./Edits";
import { consequences, draftOf, meterRows, readLimits } from "./limits";
import { LimitsPopup } from "./LimitsPopup";
import { exchangeOf, MemoryPopup } from "./Memory";
import { ManageOverlays } from "./Overlays";
import { RetroSection } from "./Retro";
import { marked, queryOf, since, useSearch, wordsOf } from "./search";
import { sourceActions } from "./sourceActions";
import { SourcesView } from "./Sources";
import { TurnOffButton } from "./TurnOff";
import { filesOf } from "./parts";
import { OfFactory } from "./records";
import { conflicts, SkillsView, usedLately, useSkills } from "./Skills";
import { editInDialog, sectionOf, useManage, useSection } from "./state";
import { readTeam, roleDraft } from "./team";
import { VersionsSection } from "./Versions";

const client = vi.hoisted(() => ({
  snapshot: vi.fn(),
  task: vi.fn(),
  act: vi.fn(),
  search: vi.fn(),
  restorePreview: vi.fn(),
  skills: vi.fn(),
  retros: vi.fn(),
  cleanupPreview: vi.fn(),
  editDiff: vi.fn(),
  refreshSources: vi.fn(),
  leaveOutSource: vi.fn(),
  turnOff: vi.fn(),
}));
vi.mock("../client", () => ({ factoryClient: () => client }));

const NOW = at("10:10");
const done = { revision: 1, task: null, message: null, made: null, next: null, repeated: false };

function show(factory: FactorySnapshot) {
  client.snapshot.mockResolvedValue(factory);
  useFactory.setState({ factory, details: new Map() });
}
const press = (name: string) => reactAct(async () => fireEvent.click(screen.getByRole("button", { name })));
const rows = (table: string) =>
  within(screen.getByRole("table", { name: table }))
    .getAllByRole("row")
    .slice(1);
/** What the notices say, and their Undo. */
function heard() {
  const notices: Parameters<NotificationService["notify"]>[0][] = [];
  provideNotificationService({ notify: (notice) => void notices.push(notice) });
  return notices;
}
const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);

beforeEach(() => {
  dropDrafts();
  setNow(NOW);
  for (const f of Object.values(client)) f.mockReset();
  client.act.mockResolvedValue(done);
  client.editDiff.mockImplementation(async (id: string) => editTexts[id as keyof typeof editTexts] ?? "");
  client.task.mockImplementation(async () => task42Later("reclaimed"));
  useManage.setState(useManage.getInitialState(), true);
  useSearch.setState(useSearch.getInitialState(), true);
  useSkills.setState(useSkills.getInitialState(), true);
  useSection.setState(useSection.getInitialState(), true);
  localStorage.clear();
});

describe("the dialogs of Settings", () => {
  const base = tableForTwo();
  const factory = {
    ...base,
    limits: { ...base.limits, builders: 3 },
    team: base.team.map((r) => (r.role === "builder" ? { ...r, count: 3 } : r)),
  };
  const counts = (action: FactoryAction) =>
    action.type === "setLimits"
      ? action.limits.builders
      : action.type === "setTeam" && action.team.find((r) => r.role === "builder")!.count;
  const save = async (label: string) => {
    render(<ManageOverlays />);
    fireEvent.change(screen.getByLabelText(label), { target: { value: "2" } });
    await press("Save");
  };

  it("change the number of Builders in the limits and in the team", async () => {
    show(factory);
    editInDialog("limits");
    await save("Builders at once");
    expect(acted().map((a) => [a.type, counts(a)])).toEqual([
      ["setLimits", 2],
      ["setTeam", 2],
    ]);
    expect(useManage.getState().edit).toBeNull();
  });

  it("put the limits back when the team is refused", async () => {
    show(factory);
    heard();
    client.act.mockImplementation(async (a: FactoryAction) => {
      if (a.type === "setTeam") throw new Error("The factory is being restored");
      return done;
    });
    editInDialog("limits");
    await save("Builders at once");
    expect(acted().map((a) => [a.type, counts(a)])).toEqual([
      ["setLimits", 2],
      ["setTeam", 2],
      ["setLimits", 3],
    ]);
    expect(screen.getByRole("alert")).toHaveTextContent("This was not saved.");
  });

  it("change both from the team too", async () => {
    show(factory);
    editInDialog("team");
    await save("How many: Builder");
    expect(acted().map((a) => [a.type, counts(a)])).toEqual([
      ["setTeam", 2],
      ["setLimits", 2],
    ]);
  });
});

describe("limits", () => {
  const { limits, host } = tableForTwo();
  const read = (over: Partial<ReturnType<typeof draftOf>>) =>
    readLimits({ ...draftOf(limits), ...over }, limits, NOW, host);

  it("reads back what it was given", () => {
    expect(read({})).toEqual({ limits, errors: {} });
  });

  it("takes an empty field as no limit, never as zero", () => {
    expect(read({ spendUsd: "", diskGb: " " }).limits).toMatchObject({ spendUsd: null, diskGb: null });
  });

  it.each([
    ["spendUsd", "0"],
    ["spendUsd", "-5"],
    ["spendUsd", "sixty"],
    ["cpuCores", "2.5"],
    ["memoryGb", "1e3"],
    ["builders", ""],
    ["builders", "0"],
    ["testers", "1.5"],
    ["testers", "21"],
    ["review", "2026-12-20"],
  ] as const)("refuses %s = %j", (field, value) => {
    const { limits: out, errors } = read({ [field]: value });
    expect(out).toBeNull();
    expect(Object.keys(errors)).toEqual([field]);
  });

  it("accepts a decimal comma and a later review day", () => {
    expect(read({ spendUsd: "62,5", review: "2027-01-15" }).limits).toMatchObject({
      spendUsd: 62.5,
      reviewMs: new Date("2027-01-15T09:00").getTime(),
    });
  });

  it("says when a limit is under what is used", () => {
    expect(consequences({ ...limits, memoryGb: 8 }, usage())).toHaveLength(1);
    expect(consequences({ ...limits, memoryGb: null }, usage())).toEqual([]);
  });

  it("does not present an incomplete spend as a total", () => {
    const u = usage();
    const rows = meterRows({ ...u, spendUsd: { ...u.spendUsd, estimate: true } }, tableForTwo().host);
    expect(rows.at(-1)!.use).toBe("At least $21 of $60");
  });

  it("saves valid limits once and keeps the form when they are refused", async () => {
    show(tableForTwo());
    editInDialog("limits");
    render(<ManageOverlays />);
    const spend = screen.getByLabelText("Spend");
    const save = () => screen.getByRole("button", { name: "Save" });
    fireEvent.change(spend, { target: { value: "0" } });
    expect(save()).toHaveProperty("disabled", true);
    fireEvent.change(spend, { target: { value: "80" } });
    reactAct(() => useManage.setState((s) => ({ edit: { ...s.edit!, save: async () => false } as typeof s.edit })));
    await reactAct(async () => fireEvent.click(save()));
    expect(screen.getByRole("alert").textContent).toMatch(/not saved/);
    expect(spend).toHaveProperty("value", "80");
    reactAct(() => editInDialog("limits"));
    await reactAct(async () => fireEvent.click(save()));
    expect(acted()).toEqual([{ type: "setLimits", limits: { ...limits, spendUsd: 80 } }]);
    expect(useManage.getState().edit).toBeNull();
  });
});

describe("team", () => {
  const { team } = tableForTwo();
  it("keeps one Lead and somebody to build and to test", () => {
    const drafts = team.map(roleDraft);
    expect(readTeam(drafts, team).team).toEqual(team);
    drafts[1] = { ...drafts[1]!, count: "0" };
    drafts[2] = { ...drafts[2]!, fallback: "Haiku 5.5" };
    const { team: out, errors } = readTeam(drafts, team);
    expect(out).toBeNull();
    expect(errors.map((e) => e !== null)).toEqual([false, true, true]);
  });
});

describe("cleaning up", () => {
  const start = async () => {
    show(later());
    useManage.setState({ cleaning: true });
    await reactAct(async () => void render(<ManageOverlays />));
  };

  it("shows what goes with its size before anything is removed", async () => {
    client.cleanupPreview.mockResolvedValue(cleaning());
    await start();
    expect(screen.getByText("Worktree tft-41")).toBeTruthy();
    expect(screen.getByText("Builder 3 is at work in it")).toBeTruthy();
    expect(client.act).not.toHaveBeenCalled();
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Clean Up 6.1 GB Now" })));
    expect(acted()).toEqual([{ type: "cleanUp" }]);
  });

  it("offers nothing when nothing can go or it could not look", async () => {
    client.cleanupPreview.mockResolvedValue({ ...cleaning(), freedBytes: 0, reclaimed: [] });
    await start();
    expect(screen.getByRole("button", { name: "Clean Up Now" })).toHaveProperty("disabled", true);
    client.cleanupPreview.mockRejectedValue(new Error("The factory is closing"));
    await reactAct(async () => useFactory.setState({ factory: later({ revision: 205 }) }));
    expect(screen.getByRole("alert").textContent).toBe("The factory is closing");
    expect(screen.getByRole("button", { name: "Clean Up Now" })).toHaveProperty("disabled", true);
  });
});

describe("a full disk", () => {
  const show10 = async () => {
    const factory = tableForTwo({ decisions: [diskQuestion] });
    show(factory);
    await reactAct(async () => void render(<LimitsPopup factory={factory} />));
  };

  it("offers the real amount that can go, and opens what would go first", async () => {
    client.cleanupPreview.mockResolvedValue(cleaning());
    await show10();
    fireEvent.click(screen.getByRole("button", { name: "Clean Up 6.1 GB Now…" }));
    expect(screen.getByRole("dialog", { name: "Clean up finished work?" })).toBeTruthy();
    expect(client.act).not.toHaveBeenCalled();
  });

  it("offers no amount when nothing can go", async () => {
    client.cleanupPreview.mockResolvedValue({ ...cleaning(), freedBytes: 0, reclaimed: [] });
    await show10();
    expect(screen.queryByRole("button", { name: /^Clean Up .* Now/ })).toBeNull();
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Not Now" })));
    expect(acted()).toMatchObject([{ type: "decide", decision: "limit-disk-1", option: "no" }]);
  });
});

describe("turning the factory off", () => {
  it("asks first, then shows that there is no factory", async () => {
    show(later());
    render(<TurnOffButton factory={later()} />);
    await press("Turn Off the Factory…");
    expect(client.turnOff).not.toHaveBeenCalled();
    client.snapshot.mockResolvedValue(null);
    client.turnOff.mockResolvedValue(undefined);
    await press("Turn Off");
    expect(client.turnOff).toHaveBeenCalledTimes(1);
    expect(useFactory.getState().factory).toBeNull();
  });

  it("stays open and says why it did not work", async () => {
    show(later());
    render(<TurnOffButton factory={later()} />);
    await press("Turn Off the Factory…");
    client.turnOff.mockRejectedValue(new Error("atlas is out of reach"));
    await press("Turn Off");
    expect(screen.getByRole("alert").textContent).toBe("atlas is out of reach");
    expect(useFactory.getState().factory).not.toBeNull();
  });
});

describe("sources", () => {
  const source = {
    id: "github",
    title: "GitHub",
    detail: "31 issues",
    state: "done" as const,
    read: 31,
    total: 31,
    lastMs: NOW,
    changes: [{ text: "GitHub #29 went from open to closed", task: 47, message: null, atMs: NOW - 1000 }],
  };

  it("reads one source again, and drops a task the Lead kept", async () => {
    const factory = tableForTwo({ sources: [source] });
    show(factory);
    client.refreshSources.mockResolvedValue(undefined);
    render(<SourcesView factory={factory} />);
    await press("Read GitHub Now");
    expect(client.refreshSources).toHaveBeenCalledWith("github");
    expect(screen.queryByText(source.changes[0]!.text)).toBeNull();
    await press("Details of GitHub");
    await press("Drop #47 Instead");
    expect(acted()).toEqual([{ type: "setAside", task: 47, reason: "Dropped after a change on GitHub" }]);
  });

  it("counts what the reading brought, and nothing before one was asked for", async () => {
    const factory = tableForTwo({ sources: [source] });
    const more = { text: "GitHub #31 is new: Gift cards", task: null, message: null, atMs: NOW };
    show(factory);
    render(<SourcesView factory={factory} />);
    expect(screen.getByText("1 change")).toBeTruthy();
    expect(screen.queryByText(/new change|Up to date/)).toBeNull();
    client.refreshSources.mockResolvedValue(undefined);
    client.snapshot.mockResolvedValue(
      tableForTwo({ sources: [{ ...source, lastMs: NOW + 1, changes: [more, ...source.changes] }] }),
    );
    await press("Read GitHub Now");
    expect(screen.getByText("1 new change")).toBeTruthy();
  });

  it("reads them all, and offers to sign in only where that is missing", async () => {
    const jira = { ...source, id: "jira", title: "Jira", state: "notSignedIn" as const, lastMs: null, changes: [] };
    const factory = tableForTwo({ sources: [source, jira] });
    show(factory);
    client.refreshSources.mockResolvedValue(undefined);
    const settings = vi.fn();
    const off = registerActions([{ id: "file.settings", title: "Settings", run: ({ arg }) => settings(arg) }]);
    render(<SourcesView factory={factory} />);
    const [first, second] = rows("Sources");
    expect(within(first!).queryByRole("button", { name: "Sign In…" })).toBeNull();
    expect(within(second!).getByText("Not signed in")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Read Jira Now" })).toBeNull();
    await press("Sign In…");
    expect(settings).toHaveBeenCalledWith("vcs.jira");
    await press("Read All Now");
    expect(client.refreshSources).toHaveBeenCalledWith(null);
    off();
  });

  it("leaves a tracker out, and reads it when it is taken back", async () => {
    const off = registerActions(sourceActions);
    setContext("projectOpen", true);
    const commits = { ...source, id: "commits", title: "Commits", changes: [] };
    const left = { ...source, state: "skipped" as const, detail: "You left it out", changes: [] };
    client.leaveOutSource.mockResolvedValue(undefined);
    client.refreshSources.mockResolvedValue(undefined);

    const factory = tableForTwo({ sources: [source, commits] });
    show(factory);
    const { rerender } = render(<SourcesView factory={factory} />);
    expect(screen.queryByRole("button", { name: "Leave Out Commits" })).toBeNull();
    await press("Leave Out GitHub");
    expect(client.leaveOutSource).toHaveBeenCalledExactlyOnceWith("github", true);
    expect(client.refreshSources).not.toHaveBeenCalled();

    const without = tableForTwo({ sources: [left, commits] });
    show(without);
    rerender(<SourcesView factory={without} />);
    expect(screen.getByText("You left it out")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Read GitHub Now" })).toBeNull();
    await press("Read GitHub Again");
    expect(client.leaveOutSource).toHaveBeenLastCalledWith("github", false);
    expect(client.refreshSources).toHaveBeenCalledExactlyOnceWith("github");

    client.leaveOutSource.mockRejectedValue(new Error("atlas is out of reach"));
    await press("Read GitHub Again");
    expect(screen.getByRole("alert").textContent).toBe("atlas is out of reach");
    setContext("projectOpen", false);
    off();
  });

  it("says why a source could not be read, and why the reading failed", async () => {
    const failed = { ...source, state: "failed" as const, detail: "GitHub does not answer", changes: [] };
    const factory = tableForTwo({ sources: [failed] });
    show(factory);
    client.refreshSources.mockRejectedValue(new Error("atlas is out of reach"));
    render(<SourcesView factory={factory} />);
    expect(screen.getByText("GitHub does not answer")).toBeTruthy();
    expect(screen.getByText("Failed")).toHaveAttribute("data-tooltip", "Could not be read");
    await press("Read GitHub Now");
    expect(screen.getByRole("alert").textContent).toBe("atlas is out of reach");
    expect(screen.getByRole("button", { name: "Read GitHub Now" })).toHaveProperty("disabled", false);
  });

  it("names the Lead's answer only when it came after the change", () => {
    const answered = (atMs: number) => {
      const base = tableForTwo({ sources: [source] });
      const kept = {
        id: "k",
        task: 47,
        what: "Kept #47",
        why: "Not done yet",
        wouldAsk: null,
        before: null,
        after: null,
      };
      return { ...base, plan: { ...base.plan, changes: [{ ...kept, atMs, undoable: true, undone: false }] } };
    };
    const { rerender } = render(<SourcesView factory={answered(NOW)} />);
    fireEvent.click(screen.getByRole("button", { name: "Details of GitHub" }));
    expect(screen.getByText("Allowed by")).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Record" })).getAllByRole("listitem")).toHaveLength(2);
    rerender(<SourcesView factory={answered(NOW - 5000)} />);
    expect(screen.queryByText("Allowed by")).toBeNull();
    expect(screen.getByText("The Lead has not decided anything about it.")).toBeTruthy();
  });
});

describe("restoring a version", () => {
  const preview = { version: 7, leavesOut: [10, 9, 8], files: ["src/a.ts"], cannotUndo: [] as string[] };
  const button = () => screen.getByRole("button", { name: "Restore Version 7" });
  const open = async () => {
    show(later());
    useManage.setState({ restore: 7 });
    await reactAct(async () => void render(<ManageOverlays />));
  };

  it("shows what is left out before anything moves", async () => {
    client.restorePreview.mockResolvedValue(preview);
    await open();
    expect(screen.getByText("Version 10, Phone layout polish")).toBeTruthy();
    expect(client.act).not.toHaveBeenCalled();
    await reactAct(async () => fireEvent.click(button()));
    expect(acted()).toEqual([{ type: "restoreVersion", version: 7 }]);
    expect(useManage.getState().restore).toBeNull();
  });

  it("asks to read what a restore can't undo", async () => {
    client.restorePreview.mockResolvedValue({ ...preview, cannotUndo: ["The database already has the new column"] });
    await open();
    expect(button()).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(button()).toHaveProperty("disabled", false);
  });

  it("can't be confirmed without a preview", async () => {
    client.restorePreview.mockRejectedValue(new Error("Version 7 is not on this computer"));
    await open();
    expect(screen.getByRole("alert").textContent).toBe("Version 7 is not on this computer");
    expect(button()).toHaveProperty("disabled", true);
  });

  it("reads the preview again when the factory moved on", async () => {
    client.restorePreview.mockResolvedValue(preview);
    await open();
    await reactAct(async () => useFactory.setState({ factory: later({ revision: 205 }) }));
    expect(client.restorePreview).toHaveBeenCalledTimes(2);
  });
});

describe("versions", () => {
  const start = async (factory = later()) => {
    show(factory);
    await reactAct(async () => void render(<VersionsSection factory={factory} />));
  };

  it("lists them newest first, and restores any but the current one", async () => {
    await start();
    const [first, second] = rows("Versions");
    expect(first!.textContent).toContain("Version 10#46 Phone layout polish");
    expect(within(first!).getByText("Current")).toBeTruthy();
    expect(within(first!).queryByRole("button", { name: /^Restore/ })).toBeNull();
    fireEvent.click(within(second!).getByRole("button", { name: "Restore Version 9" }));
    expect(useManage.getState().restore).toBe(9);
    expect(screen.queryByRole("columnheader", { name: "Pull request" })).toBeNull();
  });

  it("has a column for pull requests once a version came by one", async () => {
    const pullRequest: PullRequest = {
      provider: "github",
      id: 118,
      url: "https://git.example.test/orders/pull/118",
      title: "Finish mobile checkout",
      source: "factory/42-mobile-checkout",
      target: "main",
      state: "merged",
      approvals: 1,
      rejections: 0,
      checks: null,
      threads: 0,
      candidate: "B",
      pushed: "e2b7a90",
      mergeCommit: "e2b7a90",
      openedMs: NOW,
      checkedMs: NOW,
    };
    await start(later({ cards: [{ ...task42("10:58").card, pullRequest }] }));
    expect(screen.getByRole("columnheader", { name: "Pull request" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open PR 118 in the browser" })).toBeTruthy();
  });

  it("opens the workspace somebody asked for, once, with the focus on its row", async () => {
    useSection.setState({ section: "versions", part: "workspace", of: 42 });
    await start();
    const button = screen.getByRole("button", { name: "Details of Version 7" });
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).toBe(button);
    expect(client.task).toHaveBeenCalledWith(42);
    expect(screen.getByRole("button", { name: "Recreate the Workspace" })).toBeTruthy();
    expect(useSection.getState()).toMatchObject({ part: null, of: null });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
  });

  it("says which later version needs one", async () => {
    await start();
    await press("Details of Version 6");
    expect(screen.getByText("Needed by").parentElement!.textContent).toContain("Version 7");
  });

  it("opens a row by a click beside its buttons, not by a click on one", async () => {
    await start();
    const row = rows("Versions")[1]!;
    const button = within(row).getByRole("button", { name: "Details of Version 9" });
    await reactAct(async () => fireEvent.click(within(row).getByRole("button", { name: "Restore Version 9" })));
    expect(button).toHaveAttribute("aria-expanded", "false");
    await reactAct(async () => fireEvent.click(within(row).getByText("Version 9")));
    expect(button).toHaveAttribute("aria-expanded", "true");
  });
});

describe("searching the history", () => {
  it("builds the query from the text and the filters", () => {
    const base = { text: " footer ", task: 42, person: "Tester-1", period: "week" as const, version: 7 };
    expect(queryOf(base, NOW)).toEqual({
      text: "footer",
      task: 42,
      person: "Tester-1",
      sinceMs: NOW - 7 * 86_400_000,
      untilMs: null,
      version: 7,
    });
    expect(since("today", NOW)).toBe(at("00:00"));
  });

  it("marks words, phrases and signs without breaking", () => {
    expect(marked("The Footer covers Pay", wordsOf("footer"))).toEqual(["The ", "Footer", " covers Pay"]);
    expect(wordsOf('"covers pay" #42 a')).toEqual(["covers pay"]);
    expect(marked("a (b) c", wordsOf("(b)"))).toEqual(["a ", "(b)", " c"]);
    expect(marked("same", [])).toEqual(["same"]);
  });

  const start = async (hits: MemoryHit[]) => {
    show(later());
    client.search.mockResolvedValue(hits);
    useManage.setState({ popup: "memory", query: "footer" });
    await reactAct(async () => void render(<MemoryPopup factory={later()} />));
  };

  it("lists results with their reasons and opens one where it happened", async () => {
    const opened: unknown[] = [];
    const off = registerActions(
      ["factory.task.open", "factory.task.showMessage"].map((id) => ({
        id,
        title: id,
        run: ({ arg }) => void opened.push([id, arg]),
      })),
    );
    const hits = footerHits();
    await start(hits);
    const rows = screen.getAllByRole("option");
    expect(rows).toHaveLength(5);
    expect(rows[3]!.textContent).toContain("Somebody else went on with it later");
    expect(rows[4]!.textContent).toContain("Partial history");
    const field = screen.getByRole("textbox");
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]!.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(field, { key: "ArrowUp" });
    await reactAct(async () => fireEvent.keyDown(field, { key: "Enter" }));
    expect(opened).toEqual([
      ["factory.task.open", { task: 42 }],
      ["factory.task.showMessage", { message: hits[0]!.message }],
    ]);
    off();
  });

  it("offers the workspace again only when it was cleaned up", async () => {
    await start(footerHits());
    await waitFor(() => expect(screen.getByText("Recreate the Workspace")).toBeTruthy());
    fireEvent.click(screen.getAllByRole("option")[4]!);
    expect(screen.queryByText("Recreate the Workspace")).toBeNull();
  });

  it("says so when nothing is found, and when it could not look", async () => {
    await start([]);
    expect(screen.getByText("Nothing found")).toBeTruthy();
    client.search.mockRejectedValue(new Error("atlas is out of reach"));
    await reactAct(async () => {
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "footers" } });
      await new Promise((r) => setTimeout(r, 200));
    });
    expect(screen.getByText("atlas is out of reach")).toBeTruthy();
  });
});

describe("from this exchange", () => {
  it("links the candidate, its run, the version and the tasks of the message", () => {
    const detail = task42Later("ready");
    const message = detail.messages.find((m) => m.candidate !== null)!;
    const found = exchangeOf(detail, message);
    expect(found.map((x) => x.open[0])).toContain("factory.task.changes");
    expect(found.find((x) => x.open[0] === "factory.manage.versions")?.title).toBe("Version 7");
    expect(new Set(found.map((x) => x.title)).size).toBe(found.length);
  });
});

describe("own edits", () => {
  it("shows what the edit changes", async () => {
    const factory = tableForTwo({ unassigned: ownEdits });
    show(factory);
    await reactAct(async () => void render(<EditsSection factory={factory} />));
    expect(screen.queryByLabelText("What you changed")).toBeNull();
    await press("Details of MenuList.css");
    expect(screen.getByLabelText("What you changed").textContent).toContain("+  gap: 12px;");
  });

  it("offers the task that works on the same files first, and every other one behind a menu", async () => {
    const factory = tableForTwo({ unassigned: ownEdits });
    show(factory);
    await reactAct(async () => void render(<EditsSection factory={factory} />));
    expect(screen.getByRole("button", { name: "Attach to #46" })).toBeTruthy();
    await press("Another Task…");
    const others = screen.getAllByRole("menuitem").map((e) => e.textContent);
    expect(others.some((text) => text?.startsWith("#42 "))).toBe(true);
    expect(others.some((text) => text?.startsWith("#46 "))).toBe(false);
  });

  it("moves an edit to the table once its task has it", async () => {
    const notices = heard();
    const factory = tableForTwo({ unassigned: ownEdits });
    const detail = task42("10:38");
    const card = factory.cards.find((c) => c.id === 46)!;
    show(factory);
    client.task.mockImplementation(async (id: number) => ({
      ...detail,
      card: { ...detail.card, id, ...(id === 46 && card) },
      messages: [],
      edits: id === 46 && acted().length > 0 ? [{ ...ownEdits[0]!, task: 46 }] : [],
    }));
    await reactAct(async () => void render(<OfFactory>{(current) => <EditsSection factory={current} />}</OfFactory>));
    client.snapshot.mockResolvedValue({ ...factory, unassigned: [] });
    await press("Attach to #46");
    expect(acted()).toEqual([{ type: "assignEdit", edit: "edit-menu", task: 46 }]);
    expect(screen.queryByText("Where does this edit belong?")).toBeNull();
    const [row] = rows("Your edits on a task");
    expect(row!.textContent).toContain("1 file+4 −1");
    expect(row!.textContent).toContain("You attached them to this task.");
    expect(notices).toMatchObject([{ title: "Attached to #46. Its people are told and keep your lines." }]);
    expect(notices[0]!.actions).toBeUndefined();
  });

  it("asks again when the host refused the edit", async () => {
    const notices = heard();
    const factory = tableForTwo({ unassigned: ownEdits });
    show(factory);
    client.act.mockRejectedValue(new Error("The task is done"));
    await reactAct(async () => void render(<EditsSection factory={factory} />));
    await press("Attach to #46");
    const again = screen.getByRole("button", { name: "Attach to #46" });
    expect(again).toHaveProperty("disabled", false);
    expect(again).not.toHaveAttribute("aria-disabled");
    expect(notices.some((n) => n.title.startsWith("Attached"))).toBe(false);
  });

  it("leaves a draft alone without telling the host, and offers it again", async () => {
    const factory = tableForTwo({ unassigned: ownEdits });
    show(factory);
    const notices = heard();
    render(<EditsSection factory={factory} />);
    await press("Leave It");
    expect(client.act).not.toHaveBeenCalled();
    expect(screen.queryByText("Where does this edit belong?")).toBeNull();
    expect(rows("Left as drafts")).toHaveLength(1);
    await press("Decide Now");
    expect(screen.getByText("Where does this edit belong?")).toBeTruthy();
    await press("Leave It");
    await reactAct(async () => notices[1]!.actions![0]!.run());
    expect(screen.getByText("Where does this edit belong?")).toBeTruthy();
    expect(localStorage.getItem("openidea.factory.editsLeft")).toBe("[]");
  });

  it("shows an edit in a task's worktree and gives it back in words", async () => {
    const factory = tableForTwo();
    show(factory);
    useFactory.setState({ details: new Map([[42, withOwnEdit(task42("10:38"))]]) });
    await reactAct(async () => void render(<EditsSection factory={factory} />));
    const [row] = rows("Your edits on a task");
    expect(row!.textContent).toContain("2 files+3 −3");
    expect(row!.textContent).toContain("You own these lines until you give them back");
    await press("Details of your edits on #42");
    expect(screen.getByText(/That was in round 2\./)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Undo These Edits…" })).toBeNull();
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Give It Back" })));
    expect(acted()).toMatchObject([
      { type: "post", task: 42, text: "@Builder-1 You may change my lines in PayFooter.tsx, PayFooter.css again." },
    ]);
    expect(rows("Your edits on a task")[0]!.textContent).toContain("Given back to Builder 1");
    expect(screen.queryByRole("button", { name: "Give It Back" })).toBeNull();
  });

  it("numbers lines and keeps a removed line that looks like a header", () => {
    const [file] = filesOf("--- a/x.sql\n+++ b/x.sql\n@@ -3,2 +3,1 @@\n--- old\n same\n");
    expect(file).toMatchObject({ path: "x.sql", added: 0, removed: 1 });
    expect(file!.lines.map((l) => [l!.sign, l!.number])).toEqual([
      ["-", 3],
      [" ", 3],
    ]);
  });

  it("makes a task and gives the edit to it", async () => {
    const factory = tableForTwo({ unassigned: ownEdits });
    show(factory);
    client.act.mockResolvedValueOnce({ ...done, task: 54 });
    render(<EditsSection factory={factory} />);
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Make It a Task" })));
    expect(acted().map((a) => a.type)).toEqual(["addTask", "assignEdit"]);
    expect(acted()[1]).toMatchObject({ edit: "edit-menu", task: 54 });
  });

  it("does not give the edit away when the task was refused", async () => {
    const factory = tableForTwo({ unassigned: ownEdits });
    show(factory);
    client.act.mockResolvedValueOnce(done);
    render(<EditsSection factory={factory} />);
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Make It a Task" })));
    expect(acted()).toHaveLength(1);
  });
});

describe("skills", () => {
  it("groups skills of one name once", () => {
    expect(conflicts(skills()).map((g) => g.map((s) => s.folder))).toEqual([[".agents/skills", ".claude/skills"]]);
  });

  const start = async (list: Skill[]) => {
    const factory = later();
    show(factory);
    client.skills.mockResolvedValue(list);
    await reactAct(async () => void render(<SkillsView factory={factory} />));
  };

  it("shows the change before an update can be used", async () => {
    await start(skills());
    expect(screen.queryByText("Use the New Version Everywhere")).toBeNull();
    await press("Details of mobile-layout-check");
    expect(screen.getByLabelText("What changed").textContent).toContain("+Fail if a fixed bar covers a button.");
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Use the New Version Everywhere" })));
    expect(acted()).toEqual([{ type: "updateSkill", skill: "project:.agents/skills/mobile-layout-check" }]);
  });

  it("keeps the roles when a skill is used only by name", async () => {
    await start(skills());
    await press("Details of guest-copy");
    fireEvent.click(screen.getByRole("button", { name: "Mode of guest-copy" }));
    await reactAct(async () => fireEvent.click(screen.getByRole("option", { name: "Slash only" })));
    expect(acted()).toEqual([
      {
        type: "setSkill",
        skill: "project:.claude/skills/guest-copy",
        enabled: true,
        byNameOnly: true,
        roles: ["builder", "designer"],
      },
    ]);
  });

  it("rolls back to the version before the one in use", async () => {
    await start(skills(true));
    await press("Details of mobile-layout-check");
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Roll Back to Version 2" })));
    expect(acted()).toEqual([
      { type: "rollBackSkill", skill: "project:.agents/skills/mobile-layout-check", digest: "4e7a09c" },
    ]);
  });
});

describe("the table of skills", () => {
  const used = (days: number, n: number) =>
    Array.from({ length: n }, () => ({
      task: 42,
      member: "Tester-1",
      digest: "4e7a09c",
      atMs: NOW - days * 86_400_000,
    }));

  it("counts the last 7 days, and says when it can only know the least", () => {
    const say = (uses: Skill["uses"], byNameOnly = false) => usedLately({ uses, byNameOnly });
    expect(say([...used(8, 3), ...used(1, 1)])).toEqual({ text: "1 time" });
    expect(say([...used(8, 3), ...used(1, 9)])).toEqual({ text: "9 times" });
    expect(say([...used(8, 1), ...used(1, 39)])).toEqual({ text: "39 times" });
    expect(say(used(1, 40))).toMatchObject({ text: "at least 40", why: "Only the last 40 uses are remembered." });
    expect(say(used(8, 40))).toEqual({ text: "never" });
    expect(say([], true).text).toBe("not counted");
  });

  const start = async () => {
    show(later());
    client.skills.mockResolvedValue(skills());
    await reactAct(async () => void render(<SkillsView factory={later()} />));
  };

  it("lists the project's own first and finds one by its words", async () => {
    await start();
    expect(rows("Skills").at(-1)!.textContent).toContain("tidy-imports");
    fireEvent.change(screen.getByRole("textbox", { name: "Find a skill" }), { target: { value: "wording" } });
    expect(rows("Skills").map((row) => row.querySelector("code")!.textContent)).toEqual(["guest-copy"]);
  });

  it("turns one off for new tasks, and Undo puts back what it was", async () => {
    const notices = heard();
    await start();
    await press("Turn Off pr");
    const skill = "personal:~/.claude/skills/pr";
    const was = { type: "setSkill", skill, byNameOnly: true, roles: ["lead"] };
    expect(acted()).toEqual([{ ...was, enabled: false }]);
    expect(notices[0]!.title).toBe("pr is off for new tasks.");
    await reactAct(async () => notices[0]!.actions![0]!.run());
    expect(acted()[1]).toEqual({ ...was, enabled: true });
  });

  it("can't turn on one of two with the same name before one is chosen", async () => {
    await start();
    for (const button of screen.getAllByRole("button", { name: "Turn On verify" }))
      expect(button).toHaveProperty("disabled", true);
    await reactAct(async () => fireEvent.click(screen.getAllByRole("button", { name: "Use This One" })[1]!));
    expect(acted()).toEqual([{ type: "chooseSkill", name: "verify", skill: "project:.claude/skills/verify" }]);
  });

  it("opens the skill somebody asked for, with the focus on its row", async () => {
    useSkills.setState({ open: "project:.claude/skills/guest-copy" });
    await start();
    const button = screen.getByRole("button", { name: "Details of guest-copy" });
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(document.activeElement).toBe(button);
  });
});

describe("the record", () => {
  it("puts open access first", () => {
    expect(inLedgerOrder([...grants()].reverse()).map((g) => g.id)).toEqual(["g45", "g42", "g44b", "g44a"]);
  });

  it("answers a proposal and reads the retrospective again", async () => {
    show(later());
    client.retros.mockResolvedValue([buildRetro()]);
    await reactAct(async () => void render(<RetroSection factory={later()} />));
    const first = screen.getByRole("article", { name: "Run a 375 px check on every checkout change" });
    await reactAct(async () => fireEvent.click(within(first).getByRole("button", { name: "Approve" })));
    expect(acted()).toEqual([{ type: "answerProposal", proposal: "p1", approve: true }]);
    expect(client.retros).toHaveBeenCalledTimes(2);
  });

  it("takes back a no, and the proposal waits again with the focus on it", async () => {
    const answered = (approved: boolean | null) => {
      const made = buildRetro();
      return { ...made, proposals: made.proposals.map((p) => (p.id === "p1" ? { ...p, approved } : p)) };
    };
    show(later());
    client.retros.mockResolvedValueOnce([answered(false)]).mockResolvedValue([answered(null)]);
    await reactAct(async () => void render(<RetroSection factory={later()} />));
    const first = () => screen.getByRole("article", { name: "Run a 375 px check on every checkout change" });
    const back = within(first()).getByRole("button", { name: /^Undo: / });
    reactAct(() => back.focus());
    await reactAct(async () => void fireEvent.click(back));
    expect(acted()).toEqual([{ type: "reopenProposal", proposal: "p1" }]);
    await waitFor(() => expect(within(first()).getByRole("button", { name: "Approve" })).toHaveFocus());
  });

  it("leaves what was agreed earlier to Health", async () => {
    const open = vi.fn();
    const dispose = registerActions([{ id: "factory.health.open", title: "Health", run: open }]);
    show(later());
    client.retros.mockResolvedValue([buildRetro()]);
    await reactAct(async () => void render(<RetroSection factory={later()} />));
    for (const p of buildRetro().earlier) expect(screen.queryByText(p.title)).toBeNull();
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Open Health" })));
    expect(open).toHaveBeenCalledOnce();
    dispose();
  });

  it("opens the first section for an unknown one", () => {
    expect(sectionOf({ section: "nowhere" })).toBe("health");
    expect(sectionOf({ section: "retro" })).toBe("health");
  });
});
