import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEntry, AgentTask, WorkflowCard } from "@/bindings";
import { setLocale } from "@/platform/i18n";
import { registerChatCardRenderer } from "@/workbench/contributions";

const ipc = vi.hoisted(() => ({
  agentPrompt: vi.fn(async (..._args: unknown[]) => ({ status: "ok", data: null })),
  agentRespond: vi.fn(async (..._args: unknown[]) => ({ status: "ok", data: null })),
  agentShell: vi.fn(async (..._args: unknown[]): Promise<unknown> => ({ status: "ok", data: 0 })),
}));
vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return { ...real, commands: { ...real.commands, ...ipc } };
});

import { CommandsCard } from "../session/CommandsCard";
import { useAgents } from "../store";
import { commandsAsks } from "./cardAsks";
import { useCardAnswers } from "./cardAnswers";
import { useCommandRuns } from "./commandRuns";
import { useDocks } from "./dockState";
import { RequestDock } from "./RequestDock";

const task = {
  id: "T",
  title: "Chat",
  provider: "claude",
  cwd: "/p",
  status: "ready",
  isolation: "local",
  queue: [],
  config: [],
} as unknown as AgentTask;

const ask = (id: string, patch: Partial<WorkflowCard> = {}): AgentEntry => ({
  type: "card",
  card: {
    id,
    kind: "decision",
    title: `Card ${id}`,
    state: "active",
    data: {},
    actions: [
      { id: "yes", label: `Yes to ${id}`, primary: true },
      { id: "no", label: "No" },
    ],
    updatedMs: 1,
    ...patch,
  },
});
const permission = (id: number): AgentEntry => ({
  type: "permission",
  id,
  title: `Run ls ${id}`,
  command: `ls ${id}`,
  options: [
    { id: "once", name: "Allow Once", kind: "allow_once" },
    { id: "no", name: "Decline", kind: "reject_once" },
  ],
  chosen: null,
});

const drafts = { current: new Map() };
const ui = (entries: AgentEntry[]) => (
  <div data-agent-task="T">
    <button type="button">Elsewhere</button>
    <div>
      <RequestDock task={task} entries={entries} drafts={drafts} />
      <div className="cm-content" tabIndex={0} aria-label="Message" role="textbox" />
    </div>
  </div>
);
function show(entries: AgentEntry[]) {
  useAgents.setState({ tasks: new Map([["T", task]]), entries: new Map([["T", entries]]) });
  const view = render(ui(entries));
  return (next: AgentEntry[]) => {
    act(() => useAgents.setState({ entries: new Map([["T", next]]) }));
    view.rerender(ui(next));
  };
}
const dock = () => screen.getByRole("region", { name: "Requests" });
const press = (name: string) => fireEvent.click(within(dock()).getByRole("button", { name }));
const key = (target: Element, k: string) => fireEvent.keyDown(target, { key: k });
/** Presses right after an answer are ignored: they were meant for the request before. */
const settle = () => act(() => new Promise((r) => setTimeout(r, 320)));

beforeEach(() => {
  useDocks.setState({ byTask: new Map() });
  useCardAnswers.setState({ answers: new Map(), reopened: new Set(), busy: new Set() });
  useCommandRuns.setState({ runs: new Map() });
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("the requests above the message box", () => {
  it("go one after the other without losing the rest, and end in a receipt", async () => {
    show([ask("a"), ask("b"), ask("c")]);
    expect(within(dock()).getByText("0 of 3 answered")).toBeInTheDocument();
    press("Yes to a");
    await within(dock()).findByRole("region", { name: "Card b" });
    expect(ipc.agentPrompt.mock.calls[0]![1]).toMatchObject({ text: expect.stringContaining('Chose "Yes to a"') });
    expect(within(dock()).getByText("1 of 3 answered")).toBeInTheDocument();

    // Out of order is fine: what was skipped stays.
    fireEvent.click(within(dock()).getByRole("button", { name: /Card c/ }));
    press("Yes to c");
    await within(dock()).findByRole("region", { name: "Card b" });
    press("No");
    expect(await within(dock()).findByText("3 requests answered")).toBeInTheDocument();
    press("Show");
    expect(
      within(dock())
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Card aYes to aChange", "Card bNoChange", "Card cYes to cChange"]);
    press("Dismiss");
    expect(screen.queryByRole("region", { name: "Requests" })).toBeNull();
  });

  it("asks an answered one again from the list", async () => {
    show([ask("a"), ask("b")]);
    press("Yes to a");
    await within(dock()).findByRole("region", { name: "Card b" });
    fireEvent.click(within(dock()).getByRole("button", { name: "1 of 2 answered" }));
    press("Change");
    expect(within(dock()).getByRole("region", { name: "Card a" })).toBeInTheDocument();
    expect(within(dock()).getByText("0 of 2 answered")).toBeInTheDocument();
  });

  it("gives the focus back to the message box after the last answer, without a receipt for one", async () => {
    show([ask("a")]);
    const yes = within(dock()).getByRole("button", { name: "Yes to a" });
    yes.focus();
    fireEvent.click(yes);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Requests" })).toBeNull());
    expect(screen.getByRole("textbox", { name: "Message" })).toHaveFocus();
  });

  it("unfolds for what pauses the agent, and shows it", () => {
    const update = show([ask("a"), ask("b")]);
    press("Hide Requests");
    expect(within(dock()).queryByRole("button", { name: "Yes to a" })).toBeNull();
    update([ask("a"), ask("b"), permission(1)]);
    expect(within(dock()).getByRole("button", { name: "Allow Once" })).toBeInTheDocument();
    expect(within(dock()).getByText("claude is paused until you answer")).toBeInTheDocument();
  });

  it("keeps the request shown in place when the agent pauses, and lists the new one next", async () => {
    const update = show([ask("a")]);
    update([ask("a"), permission(1)]);
    expect(within(dock()).getByRole("button", { name: "Yes to a" })).toBeInTheDocument();
    expect(within(dock()).queryByRole("button", { name: "Allow Once" })).toBeNull();
    expect(within(dock()).getByRole("button", { name: /Run ls 1.*Next/ })).toBeInTheDocument();
    // Not 下一题, the next question of a form.
    await act(() => setLocale("zh"));
    expect(screen.getByRole("button", { name: /Run ls 1.*下一个/ })).toBeInTheDocument();
    await act(() => setLocale("en"));
  });
});

describe("its keys", () => {
  it("Enter answers and Escape declines from inside it; the arrows move between requests", async () => {
    show([ask("a"), ask("b")]);
    key(dock(), "ArrowRight");
    expect(within(dock()).getByRole("region", { name: "Card b" })).toBeInTheDocument();
    key(dock(), "Enter");
    await within(dock()).findByRole("region", { name: "Card a" });
    expect(ipc.agentPrompt.mock.calls[0]![1]).toMatchObject({ text: expect.stringContaining('"Yes to b"') });
    // The same press held, or doubled, doesn't answer the next one.
    key(dock(), "Enter");
    expect(ipc.agentPrompt).toHaveBeenCalledTimes(1);
    await settle();
    key(dock(), "Escape");
    await waitFor(() => expect(ipc.agentPrompt).toHaveBeenCalledTimes(2));
    expect(ipc.agentPrompt.mock.calls[1]![1]).toMatchObject({ text: expect.stringContaining('"No"') });
  });

  it("numbers never answer a card: no button shows one", () => {
    show([ask("a")]);
    key(dock(), "1");
    expect(ipc.agentPrompt).not.toHaveBeenCalled();
  });

  it("from the rest of the chat only what pauses the agent is answered, and not by Enter", async () => {
    const update = show([ask("a")]);
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    key(elsewhere, "Escape");
    update([permission(1)]);
    key(elsewhere, "Enter");
    key(screen.getByRole("textbox", { name: "Message" }).parentElement!.parentElement!, "x");
    expect(ipc.agentPrompt).not.toHaveBeenCalled();
    expect(ipc.agentRespond).not.toHaveBeenCalled();
    await settle();
    key(elsewhere, "1");
    await waitFor(() => expect(ipc.agentRespond).toHaveBeenCalledTimes(1));
    expect(ipc.agentRespond.mock.calls[0]).toEqual(["T", 1, "once"]);
  });
});

describe("the commands card", () => {
  const commands = (...list: string[]) =>
    ask("run", { kind: "commands", title: null, actions: [], data: { commands: list } });
  let off: () => void;
  beforeEach(() => (off = registerChatCardRenderer("commands", CommandsCard, commandsAsks)));
  afterEach(() => off());

  it("runs all in order, then tells the agent", async () => {
    show([commands("pnpm install", "pnpm build")]);
    expect(within(dock()).getByRole("region", { name: "Commands for you to run" })).toBeInTheDocument();
    press("Run all");
    await waitFor(() => expect(ipc.agentPrompt).toHaveBeenCalledTimes(1));
    expect(ipc.agentShell.mock.calls.map((c) => c[1])).toEqual(["pnpm install", "pnpm build"]);
    expect(ipc.agentPrompt.mock.calls[0]![1]).toMatchObject({
      text: expect.stringContaining('"pnpm install" ran, "pnpm build" ran; the output is in the conversation'),
    });
  });

  it("stops at one that fails; the results can be sent as they are, or it run again", async () => {
    ipc.agentShell.mockResolvedValueOnce({ status: "ok", data: 1 });
    show([commands("pnpm install", "pnpm build")]);
    press("Run all");
    expect(await within(dock()).findByText("Failed")).toBeInTheDocument();
    expect(ipc.agentShell).toHaveBeenCalledTimes(1);
    expect(ipc.agentPrompt).not.toHaveBeenCalled();
    expect(within(dock()).getByRole("button", { name: "Run again" })).toBeEnabled();
    press("More ways to answer");
    fireEvent.click(screen.getByRole("menuitem", { name: "Send the results" }));
    await waitFor(() => expect(ipc.agentPrompt).toHaveBeenCalledTimes(1));
    expect(ipc.agentPrompt.mock.calls[0]![1]).toMatchObject({
      text: expect.stringContaining('"pnpm install" failed, "pnpm build" was not run'),
    });
  });
});
