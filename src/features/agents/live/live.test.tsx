import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentEntry, AgentTask } from "@/bindings";
import { PaneShownProvider } from "@/ui/paneShown";

const mocks = vi.hoisted(() => ({ files: new Map<string, string>(), read: vi.fn() }));
vi.mock("@/bindings", async (original) => {
  const actual = await original<typeof import("@/bindings")>();
  const ok = (data: unknown) => Promise.resolve({ status: "ok", data });
  return {
    ...actual,
    commands: {
      ...actual.commands,
      fsReadText: (path: string) => {
        mocks.read(path);
        return mocks.files.has(path)
          ? ok(mocks.files.get(path))
          : Promise.resolve({ status: "error", error: { message: "gone" } });
      },
      agentBaseText: () => ok(null),
      agentRevealEdits: () => ok(null),
    },
  };
});
import { activateFollowController } from "../follow/controller";
import { resetFollow, useFollow } from "../follow/followStore";
import type { ToolEntry } from "../follow/model";
import { turnStep } from "../follow/pacer";
import { useAgents } from "../store";
import { Live } from "./Live";
import { Tile } from "./Tile";

const user: AgentEntry = { type: "user", text: "go", attachments: [] };
const say = (text: string) => ({ type: "agent", text }) as AgentEntry;
const call = (id: string, over: Partial<ToolEntry>): ToolEntry => ({
  type: "tool",
  id,
  title: id,
  kind: "execute",
  status: "completed",
  locations: [],
  output: null,
  diffs: [],
  ...over,
});
const edit = (id: string, path: string, oldText: string, newText: string) =>
  call(id, { kind: "edit", locations: [path], diffs: [{ path, added: 1, removed: 1, oldText, newText }] });
const task = (id: string, over: Partial<AgentTask> = {}) =>
  ({ id, cwd: `/trees/${id}`, status: "running", provider: "claude", title: `Task ${id}`, ...over }) as AgentTask;
const works = (id: string, entries: AgentEntry[]) =>
  act(() => useAgents.setState((s) => ({ entries: new Map(s.entries).set(id, entries) })));

const A = "/trees/a/src/Pay.tsx";
const B = "/trees/b/src/Plan.tsx";
let dispose: () => void;

beforeEach(() => {
  mocks.read.mockClear();
  mocks.files = new Map([
    [A, "one\nTWO\nthree\n"],
    [B, "plan\ndrop\n"],
  ]);
  const factory = { project: "p", member: "Builder-1", role: "builder", task: 42 };
  useAgents.setState({
    tasks: new Map([
      ["a", task("a", { factory })],
      ["b", task("b")],
    ]),
    entries: new Map([
      ["a", [user, say("Makes it louder."), edit("a1", A, "two", "TWO")]],
      ["b", [user, say("Lets a table drop."), edit("b1", B, "", "drop")]],
    ]),
    docked: null,
  });
  dispose = activateFollowController();
});
afterEach(() => {
  cleanup();
  dispose();
  resetFollow();
});

const added = (root: ParentNode) => [...root.querySelectorAll(".cm-openidea-liveAdded")].map((e) => e.textContent);

it("shows the file of the step with its change, and the line that turns the steps under it", async () => {
  const { container } = render(<Live session="a" />);
  await waitFor(() => expect(added(container)).toEqual(["TWO"]));
  expect(container.querySelector(".cm-openidea-liveRemoved")).toHaveTextContent("two");
  expect(screen.getByText("Pay.tsx")).toBeTruthy();
  expect(useFollow.getState()).toMatchObject({ inPlace: "a", task: "a", at: "a1" });
  expect(screen.getByTestId("step-line")).toHaveTextContent("Makes it louder");
});

it("signs the caret in the person's own chat, and never says who of a factory writes", async () => {
  const { container, rerender } = render(<Live key="a" session="a" />);
  await waitFor(() => expect(container.querySelector(".cm-openidea-agentCaret")).toBeTruthy());
  expect(container.querySelector(".cm-openidea-agentFlag")).toBeNull();
  expect(container.innerHTML).not.toMatch(/builder/i);
  rerender(<Live key="b" session="b" />);
  await waitFor(() => expect(container.querySelector(".cm-openidea-agentFlag")).toHaveTextContent("claude"));
});

it("goes to the step the reader turns to", async () => {
  works("a", [
    user,
    edit("a1", A, "two", "TWO"),
    call("run", { surface: "run", command: "pnpm test", output: "12 passed", startedMs: 0, endedMs: 3_000 }),
  ]);
  const { container } = render(<Live session="a" />);
  expect(screen.getByText("pnpm test")).toBeTruthy();
  expect(screen.getByText("Finished in 3s")).toBeTruthy();
  act(() => turnStep(-1));
  await waitFor(() => expect(added(container)).toEqual(["TWO"]));
});

it("says what it is about before the first step, and keeps the last one when it is finished", async () => {
  works("a", [user, say("I look at the pay page first.")]);
  const { container } = render(<Live session="a" />);
  expect(screen.getByText("Reading the code…")).toBeTruthy();
  expect(screen.getByText("I look at the pay page first")).toBeTruthy();
  works("a", [user, edit("a1", A, "two", "TWO")]);
  await waitFor(() => expect(added(container)).toEqual(["TWO"]));
  act(() =>
    useAgents.setState((s) => ({ tasks: new Map(s.tasks).set("a", { ...s.tasks.get("a")!, status: "ready" }) })),
  );
  expect(added(container)).toEqual(["TWO"]);
  expect(screen.getByTestId("step-line")).toBeTruthy();
  expect(container.querySelector(".cm-openidea-agentCaret")).toBeNull();
});

it("gives the steps back out of sight, and stays as it was", async () => {
  const view = (shown: boolean) => (
    <PaneShownProvider value={shown}>
      <Live session="a" />
    </PaneShownProvider>
  );
  const { rerender } = render(view(true));
  expect(useFollow.getState().inPlace).toBe("a");
  rerender(view(false));
  await waitFor(() => expect(useFollow.getState().inPlace).toBeNull());
  works("a", [user, call("run", { surface: "run", command: "pnpm test" })]);
  expect(screen.queryByText("pnpm test")).toBeNull();
  rerender(view(true));
  expect(screen.getByText("pnpm test")).toBeTruthy();
});

it("shows any session in a tile, whoever is followed, and each on its own", async () => {
  render(<Live session="a" />);
  const { container } = render(
    <>
      <Tile session="a" />
      <Tile session="b" />
    </>,
  );
  const [a, b] = container.querySelectorAll('[data-testid="session-tile"]');
  await waitFor(() => expect(b!.querySelector('[data-kind="added"]')).toHaveTextContent("drop"));
  expect(b).toHaveTextContent("Step 1 of 1: Lets a table drop");
  expect(a!.innerHTML).not.toMatch(/builder/i);
  expect(container.querySelector("button")).toBeNull();
  expect(useFollow.getState().task).toBe("a");
  mocks.read.mockClear();
  works("b", [
    user,
    edit("b1", B, "", "drop"),
    call("build", { surface: "build", command: "pnpm build", output: "ok" }),
  ]);
  expect(b).toHaveTextContent("Step 2 of 2: build");
  expect(b).toHaveTextContent("pnpm build");
  await act(async () => {});
  expect(mocks.read.mock.calls.flat()).not.toContain(A);
});
