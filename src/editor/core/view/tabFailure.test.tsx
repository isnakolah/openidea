import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  registerEditorKind,
  registerEditorPlace,
  useWorkbenchSlots,
  type EditorInput,
  type EditorPlace,
} from "@/workbench/contributions";
import { EditorArea } from "@/workbench/EditorArea";
import { useTabs } from "../controller";
import type { Tab } from "../model/tabs";
import { EditorAreaView } from "./EditorArea";

vi.mock("../controller", async (original) => ({
  ...(await original<object>()),
  editorController: () => ({ publishContext: vi.fn(), tabMenu: () => [] }),
}));
vi.mock("./SideTabsResizer", () => ({
  SideTabsResizer: () => null,
  useSideTabsStyle: () => {
    if (broken.group) throw new Error("No style");
    return {};
  },
}));
vi.mock("./TextEditorHost", () => ({ TextEditorHost: () => <input aria-label="Source" /> }));
vi.mock("./FindBar", () => ({ FindBar: () => null }));
vi.mock("./Banner", () => ({ EditorBanners: () => null, VirtualBanner: () => null }));
vi.mock("./StatusItems", () => ({ CodeBreadcrumbs: () => null }));

const broken = vi.hoisted(() => ({ page: true, title: false, frame: false, group: false }));
function Board() {
  if (broken.page) throw new Error("No column for the card\nat Board");
  return <p>The board</p>;
}
const Page = ({ input }: { input: EditorInput }) => <p>Page {input.key}</p>;
const title = (i: EditorInput) => i.key;
const disposers = [
  registerEditorKind({ kind: "board", component: Board, title, keepAlive: true }),
  registerEditorKind({
    kind: "page",
    component: Page,
    title,
  }),
  registerEditorKind({ kind: "shared", component: Page, title, keepAlive: true }),
  registerEditorPlace({
    id: "place",
    takes: (i) => i.kind === "shared",
    frame: ({ children }) => {
      if (broken.frame) throw new Error("No frame");
      return <div>{children}</div>;
    },
    title: (i: EditorInput) => {
      if (broken.title) throw new Error("No title");
      return i.key;
    },
    icon: () => "file",
  } as Partial<EditorPlace> as EditorPlace),
];

const tab = (id: string, kind: string): Tab => ({ id, input: { kind, key: id }, preview: false, pinned: false });
const original = useTabs.getState();
const slot = useWorkbenchSlots.getState().editorArea;
const show = (tabs: Tab[], active: string) =>
  act(() =>
    useTabs.setState({
      layout: { kind: "pane", paneId: "p1" },
      panes: { p1: { id: "p1", tabs, active, mru: [active] } },
      activePane: "p1",
      closed: [],
    }),
  );
const names = () => screen.getAllByRole("tab").map((t) => t.textContent);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(broken, { page: true, title: false, frame: false, group: false });
  useWorkbenchSlots.setState({ editorArea: EditorAreaView });
});
afterEach(() => {
  cleanup();
  useTabs.setState(original, true);
  useWorkbenchSlots.setState({ editorArea: slot });
  vi.restoreAllMocks();
});
afterAll(() => disposers.forEach((d) => d()));

it("a page that throws says so in its own tab; the strip and the other tabs work", () => {
  const tabs = [tab("work", "board"), tab("notes", "page")];
  show(tabs, "work");
  render(<EditorArea />);
  expect(names()).toEqual(["work", "notes"]);
  expect(screen.getByText("This page could not be displayed")).toBeVisible();
  expect(screen.getByText("No column for the card")).toBeVisible();

  show(tabs, "notes");
  expect(screen.getByText("Page notes")).toBeVisible();
  expect(names()).toEqual(["work", "notes"]);
});

it("Reload shows the page once it can be shown, and keeps the keyboard in the tab", () => {
  show([tab("work", "board")], "work");
  render(<EditorArea />);
  const reload = screen.getByRole("button", { name: "Reload" });
  reload.focus();
  fireEvent.click(reload);
  expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
  broken.page = false;
  fireEvent.click(screen.getByRole("button", { name: "Reload" }));
  expect(screen.getByText("The board")).toBeVisible();
  expect(document.activeElement).not.toBe(document.body);
});

it("a page that starts to throw while it is open does not take the area with it", () => {
  broken.page = false;
  const tabs = [tab("work", "board"), tab("notes", "page")];
  show(tabs, "work");
  render(<EditorArea />);
  expect(screen.getByText("The board")).toBeVisible();
  broken.page = true;
  show([{ ...tabs[0]!, input: { ...tabs[0]!.input, data: 2 } }, tabs[1]!], "work");
  expect(screen.getByText("This page could not be displayed")).toBeVisible();
  expect(names()).toEqual(["work", "notes"]);
});

it("a frame that throws is tried again for the next page of its place", () => {
  broken.frame = true;
  show([tab("one", "shared"), tab("notes", "page")], "one");
  render(<EditorArea />);
  expect(screen.getByText("No frame")).toBeVisible();
  expect(names()).toEqual(["one", "notes"]);
  broken.frame = false;
  show([{ ...tab("one", "shared"), input: { kind: "shared", key: "two" } }, tab("notes", "page")], "one");
  expect(screen.getByText("Page two")).toBeVisible();
});

it("a group that throws comes back with the next change of its tabs", () => {
  broken.group = true;
  show([tab("bad", "page")], "bad");
  render(<EditorArea />);
  expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
  broken.group = false;
  show([tab("notes", "page")], "notes");
  expect(screen.getByText("Page notes")).toBeVisible();
});

it("a shared tab whose name throws keeps its row", () => {
  broken.title = true;
  show([tab("one", "shared")], "one");
  render(<EditorArea />);
  expect(names()).toEqual(["one"]);
  expect(screen.getByText("Page one")).toBeVisible();
});

it("a listener that throws on a change of the tabs does not keep the area from showing it", () => {
  const off = useTabs.subscribe(() => {
    throw new Error("No worktree for the task");
  });
  const tabs = [tab("notes", "page"), tab("other", "page")];
  show(tabs, "notes");
  render(<EditorArea />);
  const heard = vi.fn();
  const offHeard = useTabs.subscribe(heard);
  expect(() => show(tabs, "other")).not.toThrow();
  expect(screen.getByText("Page other")).toBeVisible();
  expect(heard).toHaveBeenCalledOnce();
  off();
  offHeard();
});
