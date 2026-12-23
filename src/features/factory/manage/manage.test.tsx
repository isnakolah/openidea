import { act as reactAct, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { registerActions } from "@/platform/actions";
import type { FactoryAction, FactorySnapshot, MemoryHit, Skill } from "@/platform/ipc";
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
import { inLedgerOrder } from "./Delegation";
import { EditsSection } from "./Edits";
import { consequences, draftOf, meterRows, readLimits } from "./limits";
import { LimitsPopup } from "./LimitsPopup";
import { exchangeOf, MemoryPopup } from "./Memory";
import { ManageOverlays } from "./Overlays";
import { RetroSection } from "./Retro";
import { marked, queryOf, since, useSearch, wordsOf } from "./search";
import { SourcesView } from "./Sources";
import { TurnOffButton } from "./TurnOff";
import { filesOf } from "./parts";
import { conflicts, SkillsView, useSkills } from "./Skills";
import { editNow, sectionOf, useManage } from "./state";
import { readTeam, roleDraft } from "./team";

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
  turnOff: vi.fn(),
}));
vi.mock("../client", () => ({ factoryClient: () => client }));

const NOW = at("10:10");
const done = { revision: 1, task: null, message: null, made: null, next: null, repeated: false };

function show(factory: FactorySnapshot) {
  client.snapshot.mockResolvedValue(factory);
  useFactory.setState({ factory, details: new Map() });
}
const acted = () => client.act.mock.calls.map(([a]) => a as FactoryAction);

beforeEach(() => {
  setNow(NOW);
  for (const f of Object.values(client)) f.mockReset();
  client.act.mockResolvedValue(done);
  client.editDiff.mockImplementation(async (id: string) => editTexts[id as keyof typeof editTexts] ?? "");
  client.task.mockImplementation(async () => task42Later("reclaimed"));
  useManage.setState(useManage.getInitialState(), true);
  useSearch.setState(useSearch.getInitialState(), true);
  useSkills.setState(useSkills.getInitialState(), true);
  localStorage.clear();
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
    editNow("limits");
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
    reactAct(() => editNow("limits"));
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
  const press = (name: string) => reactAct(async () => fireEvent.click(screen.getByRole("button", { name })));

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
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Refresh GitHub" })));
    expect(client.refreshSources).toHaveBeenCalledWith("github");
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Drop #47 Instead" })));
    expect(acted()).toEqual([{ type: "setAside", task: 47, reason: "Dropped after a change on GitHub" }]);
  });

  it("counts what the reading brought, and nothing before one was asked for", async () => {
    const factory = tableForTwo({ sources: [source] });
    const more = { text: "GitHub #31 is new: Gift cards", task: null, message: null, atMs: NOW };
    show(factory);
    render(<SourcesView factory={factory} />);
    expect(screen.queryByText(/Caught up|Up to date/)).toBeNull();
    client.refreshSources.mockResolvedValue(undefined);
    client.snapshot.mockResolvedValue(
      tableForTwo({ sources: [{ ...source, lastMs: NOW + 1, changes: [more, ...source.changes] }] }),
    );
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Refresh GitHub" })));
    expect(screen.getByText("Caught up on 1 change")).toBeTruthy();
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
    expect(screen.getByLabelText("What you changed").textContent).toContain("+  gap: 12px;");
  });

  it("leaves a draft alone without telling the host, and offers it again", async () => {
    const factory = tableForTwo({ unassigned: ownEdits });
    show(factory);
    render(<EditsSection factory={factory} />);
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Leave It" })));
    expect(client.act).not.toHaveBeenCalled();
    expect(screen.queryByText("Where does this edit belong?")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Decide Now" }));
    expect(screen.getByText("Where does this edit belong?")).toBeTruthy();
  });

  it("shows an edit in a task's worktree and gives it back in words", async () => {
    const factory = tableForTwo();
    show(factory);
    useFactory.setState({ details: new Map([[42, withOwnEdit(task42("10:38"))]]) });
    await reactAct(async () => void render(<EditsSection factory={factory} />));
    expect(screen.getByRole("region", { name: "Your edits in round 2" }).textContent).toContain("2 files, +3 −3");
    expect(screen.queryByRole("button", { name: "Undo These Edits…" })).toBeNull();
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Give It Back" })));
    expect(acted()).toMatchObject([
      { type: "post", task: 42, text: "@Builder-1 You may change my lines in PayFooter.tsx, PayFooter.css again." },
    ]);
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
    fireEvent.click(screen.getByRole("button", { name: "mobile-layout-check" }));
    expect(screen.getByLabelText("What changed").textContent).toContain("+Fail if a fixed bar covers a button.");
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Use the New Version Everywhere" })));
    expect(acted()).toEqual([{ type: "updateSkill", skill: "project:.agents/skills/mobile-layout-check" }]);
  });

  it("keeps the roles when a skill is used only by name", async () => {
    await start(skills());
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
    fireEvent.click(screen.getByRole("button", { name: "mobile-layout-check" }));
    await reactAct(async () => fireEvent.click(screen.getByRole("button", { name: "Roll Back to Version 2" })));
    expect(acted()).toEqual([
      { type: "rollBackSkill", skill: "project:.agents/skills/mobile-layout-check", digest: "4e7a09c" },
    ]);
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
    expect(sectionOf({ section: "nowhere" })).toBe("usage");
    expect(sectionOf({ section: "retro" })).toBe("retro");
  });
});
