/** From where on the board one gets to what a member does, and what became of the views that were there before. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerActions } from "@/platform/actions";
import type { FactorySnapshot, Member, Role, TaskCard } from "@/platform/ipc";
import { provideEditorService, useContributions, type EditorInput } from "@/workbench/contributions";
import { setScene } from "../sample/scene";
import { at, busy, member } from "../sample/people";
import { card, tableForTwo } from "../sample/table";
import { FollowNamed, TaskRef, TicketRef } from "../shared/ui";
import { useFactory } from "../store";
import { Card } from "./Card";
import { LeadHeader } from "./Lead";
import { BOARD } from "./tabs";
import { TeamEditor } from "./Team";

const asked = vi.fn();
let off = () => {};
beforeEach(() => {
  asked.mockReset();
  off = registerActions([
    { id: "factory.follow.open", title: "Follow", run: ({ arg }) => asked(arg) as undefined },
  ]);
});
afterEach(() => {
  off();
  cleanup();
  setScene(null);
  useFactory.setState({ factory: undefined, details: new Map() });
  vi.restoreAllMocks();
});

const put = (over: Partial<FactorySnapshot>) => {
  const factory = tableForTwo(over);
  setScene({ factory });
  useFactory.setState({ factory });
  return factory;
};
const ROLES: Role[] = ["builder", "committer", "tester", "reviewer"];
const on49 = (role: Role) => member(role, null, busy(49, "Looks around", "14:48"));
const waiting = card(49, { title: "Waiting list", state: "building" });

describe("a card", () => {
  const show = (task: TaskCard, members: Member[]) => {
    put({ cards: [task], members });
    const open = vi.fn();
    render(<Card card={task} now={at("15:06")} onOpen={open} onMenu={() => {}} />);
    return open;
  };
  const follow = () => screen.queryByRole("button", { name: /^Follow/ });

  it.each(ROLES)("leads to its %s, and stays closed", (role) => {
    const open = show(waiting, [on49(role)]);
    expect(follow()).toHaveAttribute("data-tooltip", "Follow");
    fireEvent.click(follow()!);
    expect(asked).toHaveBeenCalledExactlyOnceWith({ task: 49 });
    expect(open).not.toHaveBeenCalled();
  });

  it("has no way there when nobody is on it, or it is done", () => {
    show(waiting, []);
    expect(follow()).toBeNull();
    cleanup();
    show({ ...waiting, state: "done" }, [on49("builder")]);
    expect(follow()).toBeNull();
  });

  it("of a ticket the person only watches says so", () => {
    const mirror = {
      kind: "following",
      key: "CRT-806",
      status: "Open",
      category: "new",
      assignee: "Ida Holm",
      pullRequests: [],
    } as unknown as TaskCard["mirror"];
    show({ ...waiting, mirror, people: ["Builder-1"] }, [on49("builder")]);
    expect(follow()).toBeNull();
    expect(screen.getByText("Watching")).toHaveAttribute(
      "data-tooltip",
      "You watch it in Jira. The team leaves it alone.",
    );
  });
});

it("leads from everyone on the Team page who is at work to what they do", () => {
  const working = member("lead", null, { state: "working" });
  put({ cards: [waiting], members: [working, ...ROLES.map(on49), member("designer", null)] });
  render(<TeamEditor />);
  const buttons = screen.getAllByRole("button", { name: /^Follow / });
  // Nobody is free to be looked at: the Designer has nothing in hand.
  expect(buttons).toHaveLength(ROLES.length + 1);
  for (const button of buttons) fireEvent.click(button);
  expect(asked.mock.calls.filter(([arg]) => "task" in arg)).toEqual(ROLES.map(() => [{ task: 49 }]));
  expect(asked).toHaveBeenCalledWith({ lead: true });
});

it("leads from the conversation to the Lead while the Lead works", () => {
  put({ members: [member("lead", null, { state: "working" })] });
  const { unmount } = render(<LeadHeader />);
  fireEvent.click(screen.getByRole("button", { name: "Follow Lead" }));
  expect(asked).toHaveBeenCalledExactlyOnceWith({ lead: true });
  unmount();
  put({ members: [member("lead", null, { state: "idle" })] });
  render(<LeadHeader />);
  expect(screen.queryByRole("button", { name: "Follow Lead" })).toBeNull();
});

it("leads from a task the Lead names, by its number or its key, and only in what the Lead says", () => {
  put({ cards: [{ ...waiting, ticket: "CRT-741" }], members: [on49("builder")] });
  const names = (
    <>
      <TaskRef id={49} />
      <TicketRef name="CRT-741" />
    </>
  );
  const { rerender } = render(names);
  expect(screen.queryByRole("button", { name: /^Follow/ })).toBeNull();
  rerender(<FollowNamed value={true}>{names}</FollowNamed>);
  const buttons = screen.getAllByRole("button", { name: "Follow Waiting list" });
  expect(buttons).toHaveLength(2);
  for (const button of buttons) fireEvent.click(button);
  expect(asked.mock.calls).toEqual([[{ task: 49 }], [{ task: 49 }]]);
});

it("opens Work in place of a saved tab of the live view of every task", async () => {
  const { activateBoard } = await import("./activate");
  const opened: EditorInput[] = [];
  const closed: string[] = [];
  provideEditorService({
    openInput: async (input: EditorInput) => void opened.push(input),
    closeInput: async (key: string) => closed.push(key) > 0,
    openTabs: () => [],
  } as never);
  const stop = activateBoard();
  try {
    const kind = useContributions.getState().editorKinds.get("factory.live")!;
    expect(kind.restorable).toBeFalsy();
    const input = { kind: "factory.live", key: "factory.live" };
    expect(kind.title(input)).toBe("Work");
    render(createElement(kind.component, { input }));
    await waitFor(() => expect(closed).toEqual(["factory.live"]));
    expect(opened).toContainEqual(expect.objectContaining({ kind: BOARD }));
  } finally {
    stop();
    provideEditorService(null as never);
  }
});

it("has no words left of the live views of before", () => {
  const gone = ["Watch It", "All"].map((word) => `${word} Live`);
  const root = join(process.cwd(), "src");
  const found = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((path) => /\.(ts|tsx|json)$/.test(path))
    .filter((path) => {
      const text = readFileSync(join(root, path), "utf8");
      return gone.some((words) => text.includes(words));
    });
  expect(found).toEqual([]);
});
