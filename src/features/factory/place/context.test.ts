import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorInput } from "@/workbench/contributions";
import { askLeadAbout } from "../board/leadAsk";
import { at, lead, member } from "../sample/people";
import { card, tableForTwo } from "../sample/table";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { aboutOf, chooseTask, emptyBox, pageOf, useBox } from "./context";

const shell = vi.hoisted(() => ({
  picked: null as string | null,
  active: null as unknown,
  pick: vi.fn(),
  show: vi.fn(),
  write: vi.fn(),
}));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions")>()),
  conversationRow: (key: string) => (key === "session:own" ? key : "lead"),
  pickedAgent: () => shell.picked,
  pickAgent: shell.pick,
  writeInTalk: shell.write,
  toolWindowService: () => ({ show: shell.show }),
  maybeEditorService: () => ({ activeInput: () => shell.active }),
}));

const factory = {
  ...tableForTwo(),
  cards: [
    card(52, { title: "Refuse orders" }),
    card(60, {
      title: "Late orders",
      mirror: {
        kind: "assigned",
        key: "CRT-740",
        status: "To Do",
        category: null,
        issueType: null,
        assignee: null,
        updated: null,
        pullRequests: [],
      },
    }),
  ],
  members: [lead, member("builder", 1, { task: 52, worktree: "/work/CRT-733" })],
};
const taskPage = (task: number): EditorInput => ({
  kind: "factory.task",
  key: `t${task}`,
  data: { task, view: "place" },
});

beforeEach(() => {
  vi.clearAllMocks();
  setNow(at("15:07"));
  emptyBox();
  shell.picked = "task:52";
  shell.active = null;
  useFactory.setState({ ...useFactory.getInitialState(), factory }, true);
});

describe("the page the person looks at", () => {
  it("is the task, the ticket or the file, and nothing on the board", () => {
    expect(pageOf(taskPage(52), factory)).toMatchObject({ label: "#52 Refuse orders", task: 52, ticket: null });
    expect(pageOf(taskPage(60), factory)).toMatchObject({ label: "CRT-740 Late orders", ticket: "CRT-740" });
    expect(pageOf({ kind: "file", key: "f", path: "/app/src/a.ts" }, factory, [], "/app")).toEqual({
      label: "a.ts",
      task: null,
      ticket: null,
      file: "src/a.ts",
    });
    expect(pageOf({ kind: "factory.board", key: "b" }, factory)).toBeNull();
  });

  it("says whose worktree a file is in", () => {
    const file = { kind: "file", key: "f", path: "/work/CRT-733/src/OrderService.cs" };
    expect(pageOf(file, factory, [], "/app")).toEqual({
      label: "OrderService.cs, in worktree CRT-733",
      task: 52,
      ticket: null,
      file: "src/OrderService.cs",
    });
  });

  it("gives way to a task chosen for this message", () => {
    chooseTask(52);
    expect(useBox.getState().task).toBe(52);
    shell.active = taskPage(52);
    chooseTask(52);
    expect(useBox.getState().task).toBeNull();
  });
});

describe("asking about something", () => {
  it("opens the Lead's window with the quote over the box, and the caret in it", () => {
    askLeadAbout({ label: "Ida Holm in CRT-733", text: "When do they open?", task: 52 });
    expect(shell.show).toHaveBeenCalledWith("agents", false);
    expect(shell.write).toHaveBeenCalledWith("factory:table-for-two:lead", "");
    const { quote } = useBox.getState();
    expect(aboutOf(null, quote)).toEqual({
      label: "",
      task: null,
      ticket: null,
      file: null,
      quote: { label: "Ida Holm in CRT-733", text: "When do they open?", task: 52 },
    });
  });

  it("leaves the picked task picked, and comes from a session of one's own to the Lead", () => {
    askLeadAbout({ label: "a", text: "b" });
    expect(shell.pick).toHaveBeenLastCalledWith("task:52", { quiet: true });
    expect(useBox.getState().quote).toEqual({ label: "a", text: "b", task: null });
    shell.picked = "session:own";
    askLeadAbout({ label: "a", text: "b" });
    expect(shell.pick).toHaveBeenLastCalledWith("lead", { quiet: true });
  });
});
