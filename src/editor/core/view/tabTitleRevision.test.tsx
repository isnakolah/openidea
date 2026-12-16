import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { notifyTabTitlesChanged, registerEditorKind, registerEditorTabViewTitle } from "@/workbench/contributions";
import { useTabs } from "../controller";
import { splitPane, type Tab } from "../model/tabs";
import { EditorAreaView } from "./EditorArea";

vi.mock("../controller", async (original) => ({
  ...(await original<object>()),
  editorController: () => ({ publishContext: vi.fn(), tabMenu: () => [] }),
}));
vi.mock("./TextEditorHost", () => ({ TextEditorHost: () => null }));
vi.mock("./FindBar", () => ({ FindBar: () => null }));
vi.mock("./Banner", () => ({ EditorBanners: () => null, VirtualBanner: () => null }));
vi.mock("./StatusItems", () => ({ CodeBreadcrumbs: () => null }));

/** The title a kind reports; changed behind the tab strip's back, like a renamed task. */
let title = "Alpha";
const disposer = registerEditorKind({
  kind: "renamable",
  component: () => null,
  title: () => title,
  document: {
    isDirty: () => true,
    flush: async () => {},
    save: async () => {},
    prepareClose: async () => {},
    cancelClose: () => {},
    discard: async () => {},
    close: async () => {},
  },
});

const tab: Tab = { id: "t1", input: { kind: "renamable", key: "k" }, preview: false, pinned: false };
const original = useTabs.getState();

function show() {
  act(() =>
    useTabs.setState({
      layout: { kind: "pane", paneId: "p1" },
      panes: { p1: { id: "p1", tabs: [tab], active: tab.id, mru: [tab.id] } },
      activePane: "p1",
      closed: [],
    }),
  );
}

const label = () => screen.getByRole("tab").textContent ?? "";

afterEach(() => {
  cleanup();
  useTabs.setState(original, true);
  title = "Alpha";
});
afterAll(() => disposer());

describe("editor tab titles", () => {
  it("recomputes a kind's title when the tab-title revision is bumped", () => {
    show();
    render(<EditorAreaView />);
    expect(label()).toContain("Alpha");

    // The task was renamed: the kind reports the new title, and the store says so.
    title = "Beta";
    act(() => notifyTabTitlesChanged());

    expect(label()).toContain("Beta");
  });

  it("leaves unrelated tab state alone", () => {
    show();
    render(<EditorAreaView />);
    const modified = screen.getAllByLabelText("Modified");
    const state = useTabs.getState();
    title = "Beta";
    act(() => notifyTabTitlesChanged());
    expect(useTabs.getState()).toBe(state);
    expect(screen.getAllByRole("tab")).toHaveLength(1);
    expect(label()).not.toContain("Alpha");
    expect(screen.getAllByLabelText("Modified")).toEqual(modified);
  });

  it("shows a kind's detail after its title, its trailing mark and its pin toggle, and reads them again", () => {
    let count = 4;
    let busy = false;
    const stop = registerEditorKind({
      kind: "counted",
      component: () => null,
      title: () => "Web",
      detail: () => (count === 1 ? "1 tab" : `${count} tabs`),
      trailing: () => (busy ? <span role="img" aria-label="In use" /> : null),
      pinToggle: {
        pin: { label: "Pin the Web tab", tooltip: "Pin" },
        unpin: { label: "Unpin the Web tab", tooltip: "Pinned" },
      },
    });
    const web: Tab = { id: "t2", input: { kind: "counted", key: "web" }, preview: false, pinned: true };
    act(() =>
      useTabs.setState({
        layout: { kind: "pane", paneId: "p1" },
        panes: { p1: { id: "p1", tabs: [web], active: web.id, mru: [web.id] } },
        activePane: "p1",
        closed: [],
      }),
    );
    render(<EditorAreaView />);
    expect(screen.getByRole("tab", { name: "Web · 4 tabs Pinned" })).toBeVisible();
    expect(screen.getByText("4 tabs").tagName).toBe("SPAN");
    expect(screen.getByRole("button", { name: "Unpin the Web tab" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "Close Tab" })).toBeNull();
    expect(screen.queryByLabelText("In use")).toBeNull();

    count = 1;
    busy = true;
    act(() => notifyTabTitlesChanged());
    expect(screen.getByRole("tab", { name: "Web · 1 tab Pinned" })).toBeVisible();
    expect(screen.getByLabelText("In use")).toBeVisible();
    act(() => stop());
  });

  it("limits a view title to its tab and restores the kind title on disposal", () => {
    show();
    act(() => useTabs.setState(splitPane(useTabs.getState(), "p1", "row").state));
    render(<EditorAreaView />);
    let dispose: () => void;
    act(() => {
      dispose = registerEditorTabViewTitle(tab.id, tab.input, "Reversed");
    });
    const labels = () => screen.getAllByRole("tab").map((el) => el.textContent);
    try {
      expect(labels()).toEqual(["Reversed", "Alpha"]);
    } finally {
      act(() => dispose());
    }
    expect(labels()).toEqual(["Alpha", "Alpha"]);
  });

  it("refreshes the same input in every split pane", () => {
    show();
    act(() =>
      useTabs.setState({
        layout: {
          kind: "split",
          id: "split",
          dir: "row",
          children: [
            { kind: "pane", paneId: "p1" },
            { kind: "pane", paneId: "p2" },
          ],
        },
        panes: {
          ...useTabs.getState().panes,
          p2: { id: "p2", tabs: [tab], active: tab.id, mru: [tab.id] },
        },
      }),
    );
    render(<EditorAreaView />);
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    title = "Beta";
    act(() => notifyTabTitlesChanged());
    expect(screen.getAllByRole("tab").every((el) => el.textContent?.includes("Beta"))).toBe(true);
  });
});
