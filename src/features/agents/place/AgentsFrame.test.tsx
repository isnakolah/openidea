import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { acquirePopup } from "@/ui";
import { AgentsBar } from "@/workbench/AgentsBar";
import {
  registerAgentSource,
  registerEditorKind,
  useAgentPlace,
  type AgentSource,
  type EditorInput,
} from "@/workbench/contributions";
import { AgentsFrame } from "./AgentsFrame";

const openInput = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/workbench/contributions/shellServices", async (original) => ({
  ...(await original<typeof import("@/workbench/contributions/shellServices")>()),
  maybeEditorService: () => ({ openInput }),
}));

const page = (kind: string): EditorInput => ({ kind, key: kind, data: {} });
const view = (id: string, title: string) => ({ id, title, input: page(id) });
const source: AgentSource = {
  id: "factory",
  order: 0,
  rows: () => [],
  subscribe: () => () => {},
  owns: (key) => key === "lead" || key === "task:42",
  home: () => "lead",
  takes: () => true,
  rowOf: () => null,
  views: (key) =>
    key === "lead" ? [view("board", "Board"), view("live", "Everyone at Work")] : [view("overview", "Overview")],
  first: (key) => (key === "lead" ? "board" : "overview"),
  tabTitle: () => "Work",
  tabIcon: () => "board",
  Conversation: () => null,
  ViewTools: () => <span>Branch</span>,
};

const show = (kind: string) =>
  render(
    <AgentsFrame input={page(kind)}>
      <AgentsBar>
        <span>Filter</span>
      </AgentsBar>
      <button type="button">Card</button>
      <input aria-label="Note" />
    </AgentsFrame>,
  );
const back = () => screen.queryByRole("button", { name: /^(Board|Everyone at Work)$/ });
const opened = () => openInput.mock.calls.map((c) => (c as unknown as [EditorInput])[0].kind);

let disposers: (() => void)[];
beforeEach(() => {
  openInput.mockClear();
  useAgentPlace.setState({ sources: [], picked: "task:42", views: {}, writing: null, side: null });
  disposers = [
    registerAgentSource(source),
    registerEditorKind({ kind: "manage", component: () => null, title: () => "Manage", icon: () => "settings" }),
  ];
});
afterEach(() => act(() => disposers.forEach((dispose) => dispose())));

describe("the way back in the agents' tab", () => {
  it("names the home row's first view, and is not there on the home row itself", () => {
    const shown = show("overview");
    expect(back()).toHaveTextContent("Board");
    expect(back()).toHaveAttribute("data-tooltip", "Back to the Board");
    expect(back()).toHaveAttribute("data-tooltip-shortcut", "Esc");
    fireEvent.click(back()!);
    expect(useAgentPlace.getState().picked).toBe("lead");
    expect(opened()).toEqual(["board"]);
    shown.unmount();
    show("board");
    expect(back()).toBeNull();
  });

  it("returns to the view the person came from, also from a page that is no view", () => {
    useAgentPlace.setState({ picked: "lead", views: { lead: "live" } });
    show("manage");
    expect(screen.getByText("Manage")).toBeInTheDocument();
    expect(back()).toHaveTextContent("Everyone at Work");
    fireEvent.click(back()!);
    expect(opened()).toEqual(["live"]);
  });

  it("is Escape too, but not while writing or with a popup open", () => {
    show("overview");
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Note" }), { key: "Escape" });
    const close = acquirePopup();
    fireEvent.keyDown(screen.getByRole("button", { name: "Card" }), { key: "Escape" });
    close();
    expect(opened()).toEqual([]);
    fireEvent.keyDown(screen.getByRole("button", { name: "Card" }), { key: "Escape" });
    expect(opened()).toEqual(["board"]);
  });

  it("leaves the row of the views to a page that draws its own", () => {
    disposers.push(registerAgentSource({ ...source, id: "own", drawsViews: (input) => input.kind === "board" }));
    useAgentPlace.setState((s) => ({ sources: s.sources.filter((x) => x.id === "own"), picked: "lead" }));
    const shown = show("board");
    expect(screen.queryByRole("toolbar", { name: "Views" })).toBeNull();
    shown.unmount();
    show("live");
    expect(screen.getByRole("toolbar", { name: "Views" })).toBeTruthy();
  });

  it("gives way to the source's own row over every page it names, whatever is picked", () => {
    const Bar = ({ input, slot }: { input: EditorInput; slot: (el: HTMLElement | null) => void }) => (
      <nav aria-label="Work">
        {input.kind}
        <div ref={slot} />
      </nav>
    );
    const barOf = (input: EditorInput) => (input.kind === "overview" ? undefined : Bar);
    disposers.push(registerAgentSource({ ...source, id: "own", barOf }));
    useAgentPlace.setState((s) => ({ sources: s.sources.filter((x) => x.id === "own") }));
    const shown = show("manage");
    expect(screen.queryByRole("toolbar", { name: "Views" })).toBeNull();
    const bar = screen.getByRole("navigation", { name: "Work" });
    expect(bar).toHaveTextContent("manage");
    // What the page itself can do stands in that row.
    expect(bar).toContainElement(screen.getByText("Filter"));
    shown.unmount();
    show("overview");
    expect(screen.getByRole("toolbar", { name: "Views" })).toBeTruthy();
  });

  it("stands before the views, then the page's own row, then what the source adds", () => {
    show("overview");
    const order = [
      back()!,
      screen.getByRole("radio", { name: "Overview" }),
      screen.getByText("Filter"),
      screen.getByText("Branch"),
    ];
    for (let i = 1; i < order.length; i++)
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
