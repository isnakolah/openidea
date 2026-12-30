import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  provideBrowserPages,
  provideEditorService,
  registerEditorKind,
  type EditorInput,
} from "@/workbench/contributions";
import { TOOLTIP_DELAY, TooltipHost } from "@/ui/Tooltip";
import { DESIGN_KIND } from "../design/kind";
import { workScenes } from "../sample/board";
import { samplePages } from "../sample/browserPages";
import { useFactory } from "../store";
import { BOARD, openTab } from "./tabs";
import { setView, viewOf } from "./view";
import { PageBar, WorkBar } from "./WorkBar";
import { openWorkView, registerWorkView, type WorkView } from "./workViews";

vi.mock("./tabs", async (load) => ({ ...(await load<object>()), openTab: vi.fn(async () => {}) }));

const factory = workScenes.LightBoard!().factory!;
const page = (kind: string): EditorInput => ({ kind, key: kind, data: {} });
const tabs = () => within(screen.getByRole("navigation", { name: "Views" })).getAllByRole("button");
const inRow = () => tabs().flatMap((t) => (t.className.includes("over") ? [] : [t.dataset.workView]));
const current = () => tabs().find((t) => t.getAttribute("aria-current") === "page")!;
const more = () => {
  fireEvent.click(screen.getByRole("button", { name: "More Pages" }));
  return screen.getAllByRole("menuitem").map((i) => i.textContent);
};

type Told = (entries: unknown[]) => void;

/** Tells the row its width, as the browser does; a tab is 100 px wide. */
let resize = (_: number) => {};
let off: (() => void)[] = [];
beforeEach(() => {
  let width = 1000;
  const observers = new Set<Told>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      told: Told;
      constructor(told: Told) {
        this.told = told;
      }
      observe() {
        observers.add(this.told);
        this.told([]);
      }
      unobserve() {}
      disconnect() {
        observers.delete(this.told);
      }
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 100, 28));
  resize = (to) =>
    act(() => {
      width = to;
      observers.forEach((told) => told([]));
    });
  useFactory.setState({ factory });
  setView(factory.projectId, { view: "board", adding: false, pages: {} });
  off = (["standup", "browser", "health"] satisfies WorkView[]).map((id) =>
    registerWorkView({ id, render: () => null }),
  );
  off.push(registerEditorKind({ kind: "plan", component: () => null, title: () => "Plan", icon: () => "document" }));
});
afterEach(() => {
  cleanup();
  off.forEach((dispose) => dispose());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("moves the views that find no room into More Pages, but never the Factory, and brings them back", () => {
  render(<WorkBar factory={factory} slot={() => {}} />);
  expect(inRow()).toEqual(["board", "standup", "browser", "health"]);
  resize(320);
  expect(inRow()).toEqual(["board", "standup", "health"]);
  expect(more()[0]).toBe("Browser");
  fireEvent.click(screen.getByRole("menuitem", { name: "Browser" }));
  expect(viewOf(factory.projectId).view).toBe("browser");
  resize(90);
  expect(inRow()).toEqual(["browser", "health"]);
  resize(1000);
  expect(inRow()).toHaveLength(4);
});

const told = (healthWaiting: number) => {
  off.push(
    registerWorkView({
      id: "health",
      count: (f) => f.healthWaiting ?? 0,
      tip: (f) => (f.healthWaiting ? `Health: ${f.healthWaiting} suggestions` : "Health, limits, team and versions"),
      render: () => null,
    }),
  );
  return { ...factory, healthWaiting };
};

it("counts on the Factory what waits in Health, and says so in its name", () => {
  const { rerender } = render(<WorkBar factory={told(3)} slot={() => {}} />);
  const tab = screen.getByRole("button", { name: "Factory. Health: 3 suggestions" });
  expect(tab).toHaveTextContent("Factory3");
  expect(tab).toHaveAttribute("data-tooltip", "Health: 3 suggestions");
  rerender(<WorkBar factory={{ ...factory, healthWaiting: 0 }} slot={() => {}} />);
  expect(screen.getByRole("button", { name: "Factory" })).toBe(tab);
  expect(tab).toHaveTextContent(/^Factory$/);
  expect(tab).toHaveAttribute("data-tooltip", "Health, limits, team and versions");
});

it("tells the keyboard's focus what the number of a view counts", () => {
  vi.useFakeTimers();
  try {
    render(
      <>
        <TooltipHost />
        <WorkBar factory={told(3)} slot={() => {}} />
      </>,
    );
    const tab = screen.getByRole("button", { name: "Factory. Health: 3 suggestions" });
    fireEvent.keyDown(document.body, { key: "Tab" });
    // jsdom only guesses at `:focus-visible` outside of text fields.
    vi.spyOn(tab, "matches").mockReturnValue(true);
    act(() => tab.focus());
    act(() => void vi.advanceTimersByTime(TOOLTIP_DELAY));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Health: 3 suggestions");
  } finally {
    vi.useRealTimers();
  }
});

it("goes back to the Factory as it was left, and by its name to what that says", async () => {
  const named = vi.fn();
  off.push(registerWorkView({ id: "health", named, render: () => null }));
  render(<PageBar input={page("plan")} slot={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Factory" }));
  expect(viewOf(factory.projectId).view).toBe("health");
  expect(named).not.toHaveBeenCalled();
  await openWorkView("health");
  expect(named).toHaveBeenCalledOnce();
});

it("keeps the view that shows in the row, however narrow it is", () => {
  setView(factory.projectId, { view: "health" });
  render(<WorkBar factory={factory} slot={() => {}} />);
  resize(210);
  expect(inRow()).toEqual(["board", "health"]);
  resize(90);
  expect(inRow()).toEqual(["health"]);
});

it("is over every other page of the tab too, with that page beside the views", () => {
  render(<PageBar input={page("plan")} slot={() => {}} />);
  expect(current()).toHaveTextContent("Plan");
  expect(tabs().map((t) => t.textContent)).toEqual(["Board", "Standup", "Browser", "Factory", "Plan"]);
  setView(factory.projectId, { view: "standup" });
  // Board is always the board, not the view it was left on.
  fireEvent.click(tabs()[0]!);
  expect(openTab).toHaveBeenCalledWith(BOARD);
  expect(viewOf(factory.projectId).view).toBe("board");
});

/** Leaves `kind` for the board, and answers what the bar over the board then opens. */
function leave(kind: string) {
  const openInput = vi.fn(async (_: EditorInput) => {});
  provideEditorService({ openInput } as never);
  off.push(() => provideEditorService(undefined));
  vi.mocked(openTab).mockClear();
  const over = render(<PageBar input={page(kind)} slot={() => {}} />);
  // On the page itself the marked view changes nothing.
  fireEvent.click(current());
  expect(openTab).not.toHaveBeenCalled();
  expect(openInput).not.toHaveBeenCalled();
  fireEvent.click(tabs()[0]!);
  expect(openTab).toHaveBeenCalledWith(BOARD);
  over.unmount();
  render(<WorkBar factory={factory} slot={() => {}} />);
  return openInput;
}

const withPages = () => {
  const pages = samplePages();
  provideBrowserPages(pages);
  off.push(() => provideBrowserPages(null));
  return pages;
};

it("goes back to the page left under Browser, and to the view itself from More Pages", () => {
  const [name, itself] = ["Browser", "Watch the Product Run"];
  withPages().open("http://orders.example.test/");
  const openInput = leave("browser");
  fireEvent.click(screen.getByRole("button", { name }));
  expect(openInput.mock.calls[0]![0]).toMatchObject({ kind: "browser" });
  expect(viewOf(factory.projectId).view).toBe("board");
  expect(more()).toContain(itself);
  fireEvent.click(screen.getByRole("menuitem", { name: itself }));
  expect(viewOf(factory.projectId).view).toBe("browser");
  expect(current()).toHaveTextContent(name);
  // The view itself is what is gone back to now.
  fireEvent.click(tabs()[0]!);
  fireEvent.click(screen.getByRole("button", { name }));
  expect(openInput).toHaveBeenCalledOnce();
  expect(viewOf(factory.projectId).view).toBe("browser");
});

it("shows the running result under Browser once the person has no page of their own left", () => {
  withPages();
  const openInput = leave("browser");
  fireEvent.click(screen.getByRole("button", { name: "Browser" }));
  expect(openInput).not.toHaveBeenCalled();
  expect(viewOf(factory.projectId).view).toBe("browser");
});

describe("Design, which is a page and nothing else", () => {
  const open = vi.fn(async () => true);
  beforeEach(() => {
    open.mockClear();
    off.push(
      registerWorkView({ id: "design", page: open, dot: () => "One design waits for your choice", render: () => null }),
      registerEditorKind({ kind: DESIGN_KIND, component: () => null, title: () => "Design", icon: () => "document" }),
    );
  });

  it("has its tab without the page, which a press opens", () => {
    render(<WorkBar factory={factory} slot={() => {}} />);
    expect(inRow()).toEqual(["board", "standup", "design", "browser", "health"]);
    const tab = tabs()[2]!;
    expect(within(tab).getByRole("img", { name: "One design waits for your choice" })).toBeInTheDocument();
    expect(current()).toHaveTextContent("Board");
    fireEvent.click(tab);
    expect(open).toHaveBeenCalledOnce();
    // Under the page Work stays on the view it was on.
    expect(viewOf(factory.projectId).view).toBe("board");
  });

  it("is the marked tab over its page, once, and leads on from there and back", () => {
    const over = render(<PageBar input={page(DESIGN_KIND)} slot={() => {}} />);
    expect(tabs().map((t) => t.textContent)).toEqual(["Board", "Standup", "Design", "Browser", "Factory"]);
    expect(current()).toHaveTextContent("Design");
    fireEvent.click(current());
    expect(open).not.toHaveBeenCalled();
    expect(more()).not.toContain("Design");
    vi.mocked(openTab).mockClear();
    fireEvent.click(tabs()[0]!);
    expect(openTab).toHaveBeenCalledWith(BOARD);
    over.unmount();
    render(<WorkBar factory={factory} slot={() => {}} />);
    fireEvent.click(tabs()[2]!);
    expect(open).toHaveBeenCalledOnce();
  });

  it("gives way into More Pages, opens from there, and comes back", () => {
    render(<WorkBar factory={factory} slot={() => {}} />);
    resize(320);
    expect(inRow()).toEqual(["board", "standup", "health"]);
    expect(more().slice(0, 2)).toEqual([expect.stringContaining("Design"), "Browser"]);
    fireEvent.click(screen.getByRole("menuitem", { name: /^Design/ }));
    expect(open).toHaveBeenCalledOnce();
    resize(1000);
    expect(tabs().map((t) => t.dataset.workView)).toEqual(inRow());
    expect(screen.getAllByRole("button", { name: /^Design/ })).toHaveLength(1);
  });

  it("is opened by what asks for the view by its name", async () => {
    await openWorkView("design");
    expect(open).toHaveBeenCalledOnce();
    expect(viewOf(factory.projectId).view).toBe("board");
  });
});

it("keeps a card that is being written while another view is looked at", () => {
  setView(factory.projectId, { adding: true });
  render(<WorkBar factory={factory} slot={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Standup" }));
  fireEvent.click(tabs()[0]!);
  expect(viewOf(factory.projectId)).toMatchObject({ view: "board", adding: true });
});
