import { act, render } from "@testing-library/react";
import { useEffect, useLayoutEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  callDesktop: vi.fn(),
  isTauri: () => true,
  commands: { logFrontend: vi.fn((_level: string, _message: string) => Promise.resolve()) },
}));
vi.mock("@/platform/ipc", () => ipc);
const channels = vi.hoisted(() => [] as ((e: unknown) => void)[]);
vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    constructor(onmessage: (e: unknown) => void) {
      channels.push(onmessage);
    }
  },
}));

import { floatsOverPanes } from "@/ui/popupState";
import { browserNative } from "./native";
import { useCovered } from "./stillFrame";

type Box = { left: number; top: number; right: number; bottom: number };
const PANE: Box = { left: 0, top: 40, right: 800, bottom: 640 };
const PAGE: Box = { left: 0, top: 80, right: 800, bottom: 640 };
const POPUP: Box = { left: 500, top: 30, right: 780, bottom: 300 };

const boxes = new WeakMap<Element, Box>();
const place = (el: Element, box: Box) => boxes.set(el, box);

/** The native calls and the pane's own changes, in order. */
let log: string[] = [];
let frameCallbacks = new Map<number, FrameRequestCallback>();
let frameId = 0;
let clock = 1000;
let images = 0;
/** Holds `browser_set_frame` answers until released. */
let holdFrames = false;
let heldFrames: (() => void)[] = [];
/** Holds `browser_snapshot` answers until released. */
let holdSnapshots = false;
let heldSnapshots: (() => void)[] = [];

const flush = async () => {
  // oxlint-disable-next-line no-await-in-loop -- frames and microtasks run one after another
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

async function frames(n = 1) {
  for (let i = 0; i < n; i++) {
    // oxlint-disable-next-line no-await-in-loop -- frames and microtasks run one after another
    await act(async () => {
      clock += 16;
      const due = [...frameCallbacks.values()];
      frameCallbacks = new Map();
      due.forEach((cb) => cb(clock));
      await flush();
    });
  }
}
/** Long enough for any cover or uncover to finish. */
const settle = () => frames(40);

const count = (entry: string, from = 0) => log.slice(from).filter((e) => e === entry).length;
const lastCovered = () => [...log].reverse().find((e) => e === "covered" || e === "live") === "covered";
const stillImage = (container: HTMLElement) => container.querySelector("img");

beforeEach(() => {
  log = [];
  ipc.commands.logFrontend.mockClear();
  frameCallbacks = new Map();
  holdFrames = false;
  heldFrames = [];
  holdSnapshots = false;
  heldSnapshots = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frameCallbacks.set(++frameId, cb);
    return frameId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frameCallbacks.delete(id));
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const b = boxes.get(this) ?? { left: 0, top: 0, right: 0, bottom: 0 };
    return DOMRect.fromRect({ x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top });
  });
  ipc.callDesktop.mockImplementation((command: string, args: Record<string, unknown>) => {
    switch (command) {
      case "browser_set_frame": {
        const what = args.visible ? "show" : "hide";
        log.push(what);
        if (!holdFrames) return Promise.resolve();
        return new Promise<void>((resolve) => heldFrames.push(resolve));
      }
      case "browser_snapshot": {
        log.push("snapshot");
        const data = `IMG${++images}`;
        if (!holdSnapshots) return Promise.resolve(data);
        return new Promise<string>((resolve) => heldSnapshots.push(() => resolve(data)));
      }
      case "browser_open":
        return Promise.resolve(args.url === "view:11" ? 11 : 99);
      case "browser_click":
        return Promise.resolve({ ok: true, tookOver: false, message: "Clicked", element: "button" });
      default:
        return Promise.resolve(undefined);
    }
  });
});

afterEach(() => {
  document.body.querySelectorAll("[data-test-overlay], #root").forEach((el) => el.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openPopup(parent: HTMLElement = document.body, box: Box = POPUP) {
  const popup = document.createElement("div");
  popup.setAttribute("data-test-overlay", "");
  place(popup, box);
  parent.appendChild(popup);
  return () => popup.remove();
}

// What `BrowserEditor` does with these APIs: the native view follows the placeholder while the
// pane isn't covered; while covered it shows the still frame from `snapshot`.
function useNativeFrame(view: number, placeholder: HTMLElement | null, visible: boolean, keepsSize = false) {
  useLayoutEffect(() => {
    if (!placeholder) return;
    let last = "";
    const r = placeholder.getBoundingClientRect();
    const shown = visible && r.width > 0 && r.height > 0 && placeholder.isConnected;
    const key = `${r.left},${r.top},${r.width},${r.height},${shown}`;
    if (key !== last) {
      last = key;
      void browserNative
        .setFrame(view, { x: r.left, y: r.top, width: r.width, height: r.height, zoom: 1 }, shown)
        .catch(() => {});
    }
    return () => {
      // The pane leaves a page hidden at its size; here only where a test closes it after.
      const [width, height] = keepsSize ? [r.width, r.height] : [0, 0];
      void browserNative.setFrame(view, { x: r.left, y: r.top, width, height, zoom: 1 }, false).catch(() => {});
    };
  }, [view, placeholder, visible, keepsSize]);
}

function useStill(view: number, covered: boolean) {
  const [still, setStill] = useState<{ view: number; src: string } | null>(null);
  useEffect(() => {
    if (!covered) return;
    let live = true;
    void browserNative
      .snapshot(view, false)
      .then((data) => live && setStill({ view, src: `data:image/jpeg;base64,${data}` }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [covered, view]);
  return covered && still?.view === view ? still.src : null;
}

/** `stopped`: "App stopped" shows over the page (the pane hides it). */
interface PaneProps {
  view: number;
  tick?: number;
  stopped?: boolean;
  /** Tells the still frame which view it is about, as the real panes do. */
  says?: boolean;
}

function Pane({ view, tick = 0, stopped = false, says = false }: PaneProps) {
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  const [placeholder, setPlaceholder] = useState<HTMLDivElement | null>(null);
  const covered = useCovered(pane, says ? view : undefined);
  useNativeFrame(view, placeholder, !covered && !stopped, says);
  const still = useStill(view, covered);
  useLayoutEffect(() => {
    log.push(covered ? "covered" : "live");
  }, [covered]);
  useLayoutEffect(() => {
    if (still) log.push("still");
  }, [still]);
  return (
    <div
      ref={(el) => {
        if (el) place(el, PANE);
        setPane(el);
      }}
    >
      <span>{tick}</span>
      <div
        ref={(el) => {
          if (el) place(el, PAGE);
          setPlaceholder(el);
        }}
      />
      {still && (
        <figure>
          <img src={still} alt="" />
        </figure>
      )}
    </div>
  );
}

describe("still frame while an overlay covers the browser pane", () => {
  it("stays covered while the pane re-renders (console and network events, Claude's status)", async () => {
    const { rerender } = render(<Pane view={1} />);
    await frames(2);
    openPopup();
    await settle();
    expect(lastCovered()).toBe(true);
    const mark = log.length;
    for (let tick = 1; tick <= 8; tick++) {
      rerender(<Pane view={1} tick={tick} />);
      // oxlint-disable-next-line no-await-in-loop -- frames and microtasks run one after another
      await frames(2);
    }
    expect(log.slice(mark)).not.toContain("live");
    expect(count("show", mark)).toBe(0);
    expect(count("snapshot", mark)).toBe(0);
  });

  it("takes the still frame while the page shows, and hides the page only once the still frame is up", async () => {
    const { container } = render(<Pane view={2} />);
    await frames(2);
    const mark = log.length;
    openPopup();
    await settle();
    const after = log.slice(mark);
    expect(after).toContain("hide");
    expect(after.indexOf("snapshot")).toBeGreaterThanOrEqual(0);
    expect(after.indexOf("snapshot")).toBeLessThan(after.indexOf("hide"));
    expect(after.indexOf("still")).toBeLessThan(after.indexOf("hide"));
    expect(count("snapshot", mark)).toBe(1);
    expect(stillImage(container)).not.toBeNull();
  });

  it("shows the live page before the still frame goes, after the overlay has stayed away", async () => {
    const { container } = render(<Pane view={3} />);
    await frames(2);
    const close = openPopup();
    await settle();
    holdFrames = true;
    const mark = log.length;
    close();
    await frames(4);
    // Not yet: an overlay that comes straight back (a menu bar, a tooltip) mustn't flash the page.
    expect(count("show", mark)).toBe(0);
    expect(lastCovered()).toBe(true);
    await frames(12);
    expect(count("show", mark)).toBe(1);
    expect(lastCovered()).toBe(true);
    expect(stillImage(container)).not.toBeNull();
    await act(async () => {
      heldFrames.splice(0).forEach((done) => done());
      await flush();
    });
    await frames(6);
    expect(lastCovered()).toBe(false);
    expect(stillImage(container)).toBeNull();
    // One native call: the pane's own hide-then-show on uncover is folded into what already shows.
    expect(log.slice(mark).filter((e) => e === "show" || e === "hide")).toEqual(["show"]);
  });

  it("leaves the page hidden after the overlay when the pane stopped wanting it meanwhile", async () => {
    const { rerender } = render(<Pane view={8} />);
    await frames(2);
    const close = openPopup();
    await settle();
    rerender(<Pane view={8} stopped />);
    await frames(2);
    close();
    await settle();
    expect(lastCovered()).toBe(false);
    expect(log.filter((e) => e === "show" || e === "hide").at(-1)).toBe("hide");
  });

  it("doesn't flash the page while an overlay flaps on and off", async () => {
    render(<Pane view={4} />);
    await frames(2);
    let close = openPopup();
    await settle();
    const mark = log.length;
    for (let i = 0; i < 6; i++) {
      close();
      // oxlint-disable-next-line no-await-in-loop -- frames and microtasks run one after another
      await frames(1);
      close = openPopup();
      // oxlint-disable-next-line no-await-in-loop -- frames and microtasks run one after another
      await frames(1);
    }
    await frames(4);
    expect(count("show", mark)).toBe(0);
    expect(log.slice(mark)).not.toContain("live");
  });

  it("leaves the page alone when an overlay is gone before its still frame is taken", async () => {
    render(<Pane view={5} />);
    await frames(2);
    holdSnapshots = true;
    const mark = log.length;
    const close = openPopup();
    await frames(1);
    close();
    await frames(30);
    await act(async () => {
      heldSnapshots.splice(0).forEach((done) => done());
      await flush();
    });
    await frames(10);
    expect(count("hide", mark)).toBe(0);
    expect(log.slice(mark)).not.toContain("covered");
  });

  it("never shows the page when the pane opens under an open popup", async () => {
    openPopup();
    const { container } = render(<Pane view={6} />);
    await settle();
    expect(count("show")).toBe(0);
    expect(lastCovered()).toBe(true);
    expect(stillImage(container)).not.toBeNull();
  });

  it("covers the page for a tool window peeked over it", async () => {
    const root = document.createElement("div");
    root.id = "root";
    document.body.appendChild(root);
    const host = root.appendChild(document.createElement("div"));
    const peek = root.appendChild(document.createElement("div"));
    peek.setAttribute("data-slot", "right");
    peek.hidden = true;
    render(<Pane view={7} />, { container: host });
    await frames(2);
    place(peek, { left: 560, top: 40, right: 800, bottom: 640 });
    peek.hidden = false;
    peek.setAttribute("data-peek", "");
    await settle();
    expect(lastCovered()).toBe(true);
    expect(count("hide")).toBeGreaterThan(0);
  });

  it("shows the page while the board is kept laid out in the tab behind it", async () => {
    const root = document.createElement("div");
    root.id = "root";
    document.body.appendChild(root);
    const host = root.appendChild(document.createElement("div"));
    // A kept tab keeps its place under `content-visibility: hidden`.
    const kept = root.appendChild(document.createElement("div"));
    const inKept = (slot: string) => {
      const el = kept.appendChild(document.createElement("div"));
      el.setAttribute("data-slot", slot);
      el.checkVisibility = () => false;
      place(el, { left: 40, top: 200, right: 260, bottom: 320 });
      return el;
    };
    // No tool window has this name, whether it shows or not.
    inKept("53").checkVisibility = () => true;
    const area = inKept("left");
    render(<Pane view={31} />, { container: host });
    await settle();
    expect(lastCovered()).toBe(false);
    expect(log.filter((e) => e === "show" || e === "hide").at(-1)).toBe("show");
    area.checkVisibility = () => true;
    area.hidden = true;
    area.hidden = false;
    await settle();
    expect(lastCovered()).toBe(true);
  });

  it("logs once what keeps a page covered", async () => {
    render(<Pane view={32} />);
    await frames(2);
    const popup = document.createElement("div");
    popup.setAttribute("data-test-overlay", "");
    popup.setAttribute("data-kind", "menu");
    popup.setAttribute("data-tooltip", "private");
    popup.className = "forgotten";
    place(popup, POPUP);
    document.body.appendChild(popup);
    await settle();
    expect(ipc.commands.logFrontend).not.toHaveBeenCalled();
    await frames(700);
    expect(ipc.commands.logFrontend.mock.calls).toEqual([
      [
        "info",
        'browser page 32 still covered after 5 s (covered), under div.forgotten[data-test-overlay][data-kind="menu"] 500,30 280×270',
      ],
    ]);
    popup.remove();
  });

  it("logs a page that doesn't come back though nothing covers it", async () => {
    render(<Pane view={33} />);
    await frames(2);
    const close = openPopup();
    await settle();
    holdFrames = true;
    close();
    await frames(400);
    expect(ipc.commands.logFrontend.mock.calls).toEqual([
      ["warn", "browser page 33 still covered after 5 s (revealing), with nothing over it"],
    ]);
    await act(async () => {
      heldFrames.splice(0).forEach((done) => done());
      await flush();
    });
    await frames(6);
    expect(lastCovered()).toBe(false);
  });

  it("refreshes the still frame calmly when the page changes, without showing the page", async () => {
    let onEvent: ((e: unknown) => void) | undefined;
    await act(async () => {
      await browserNative.open("view:11", null, () => {});
      onEvent = channels[channels.length - 1];
    });
    const { container } = render(<Pane view={11} />);
    await frames(2);
    openPopup();
    await settle();
    const first = stillImage(container)?.getAttribute("src");
    const mark = log.length;
    for (let i = 0; i < 5; i++) {
      onEvent?.({ type: "network", entry: { id: `r${i}` } });
      // oxlint-disable-next-line no-await-in-loop -- frames and microtasks run one after another
      await frames(1);
    }
    expect(count("snapshot", mark)).toBe(0);
    await frames(60);
    expect(count("snapshot", mark)).toBe(1);
    const refreshed = stillImage(container)?.getAttribute("src");
    expect(refreshed).toBeTruthy();
    expect(refreshed).not.toBe(first);
    // Claude clicking in the covered page refreshes it too.
    await act(async () => {
      await browserNative.click(11, "e1", "Claude · clicking", false);
    });
    await frames(80);
    expect(count("snapshot", mark)).toBe(2);
    expect(count("show", mark)).toBe(0);
    expect(log.slice(mark)).not.toContain("live");
  });

  it("gives way to a balloon inside the app, until the user clicks the page", async () => {
    const root = document.createElement("div");
    root.id = "root";
    document.body.appendChild(root);
    const { container } = render(<Pane view={1} />, { container: root });
    await frames(2);
    const balloon = document.createElement("div");
    place(balloon, { left: 600, top: 500, right: 780, bottom: 600 });
    root.appendChild(balloon);
    await settle();
    // Nothing tells the browser about it yet.
    expect(lastCovered()).toBe(false);
    const gone = floatsOverPanes(balloon)!;
    await settle();
    expect(lastCovered()).toBe(true);
    expect(log.filter((e) => e === "show" || e === "hide").at(-1)).toBe("hide");
    stillImage(container as HTMLElement)!.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    await settle();
    expect(lastCovered()).toBe(false);
    expect(log.filter((e) => e === "show" || e === "hide").at(-1)).toBe("show");
    gone();
    // The next one is seen again.
    const next = document.createElement("div");
    place(next, { left: 600, top: 500, right: 780, bottom: 600 });
    root.appendChild(next);
    const closed = floatsOverPanes(next)!;
    await settle();
    expect(lastCovered()).toBe(true);
    closed();
    await settle();
    expect(lastCovered()).toBe(false);
  });
});

describe("after what covered the page is gone", () => {
  const shownViews = (from: number) =>
    ipc.callDesktop.mock.calls
      .slice(from)
      .filter(([command, args]) => command === "browser_set_frame" && (args as { visible: boolean }).visible)
      .map(([, args]) => (args as { view: number }).view);
  const focusCalls = () => ipc.callDesktop.mock.calls.filter(([command]) => command === "browser_focus");

  it("a page whose tab went behind another meanwhile never flashes over that one", async () => {
    const { container, rerender } = render(<Pane view={41} />);
    await frames(2);
    const close = openPopup();
    await settle();
    const from = ipc.callDesktop.mock.calls.length;
    // A file was chosen in the popup.
    (container.firstElementChild as HTMLElement).checkVisibility = () => false;
    rerender(<Pane view={41} stopped />);
    close();
    await frames(3);
    expect(lastCovered()).toBe(false);
    expect(shownViews(from).filter((view) => view === 41)).toEqual([]);
  });

  it("only the browser tab chosen from the menu shows, not the one it was opened over", async () => {
    const { rerender, unmount } = render(<Pane view={42} says />);
    await frames(2);
    const close = openPopup();
    await settle();
    const from = ipc.callDesktop.mock.calls.length;
    rerender(<Pane view={43} says />);
    await frames(2);
    close();
    await settle();
    expect(lastCovered()).toBe(false);
    expect(new Set(shownViews(from))).toEqual(new Set([43]));
    unmount();
    for (const view of [42, 43]) void browserNative.close(view);
  });

  /** A page that has the keyboard, under a popup. */
  async function typingUnderPopup() {
    let onEvent = (_: unknown) => {};
    await act(async () => {
      await browserNative.open("view:11", null, () => {});
      onEvent = channels[channels.length - 1]!;
    });
    const view = render(<Pane view={11} />);
    await frames(2);
    onEvent({ type: "focus", focused: true });
    const close = openPopup();
    await settle();
    // Hiding the page took it away.
    onEvent({ type: "focus", focused: false });
    ipc.callDesktop.mockClear();
    return { ...view, close };
  }

  it("the page has the keyboard again when it had it before", async () => {
    const { close } = await typingUnderPopup();
    close();
    await settle();
    expect(focusCalls()).toEqual([["browser_focus", { view: 11, focused: true }]]);
  });

  it("the keyboard stays where the user went on", async () => {
    const field = document.body.appendChild(document.createElement("input"));
    field.setAttribute("data-test-overlay", "");
    const root = document.body.appendChild(document.createElement("div"));
    root.id = "root";
    const { close } = await typingUnderPopup();
    field.focus();
    close();
    await settle();
    expect(focusCalls()).toEqual([]);
    field.blur();

    const again = await typingUnderPopup();
    root.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    again.close();
    await settle();
    expect(focusCalls()).toEqual([]);
  });
});

describe("native frame calls", () => {
  it("folds a hide-then-show from one layout pass into one call", async () => {
    const before = ipc.callDesktop.mock.calls.length;
    void browserNative.setFrame(21, { x: 0, y: 0, width: 0, height: 0, zoom: 1 }, false);
    void browserNative.setFrame(21, { x: 0, y: 80, width: 800, height: 560, zoom: 1 }, true);
    await act(flush);
    const calls = ipc.callDesktop.mock.calls.slice(before).filter(([command]) => command === "browser_set_frame");
    expect(calls.map(([, args]) => (args as { visible: boolean }).visible)).toEqual([true]);
  });

  it("applies frame calls one at a time, ending in the last one asked for", async () => {
    holdFrames = true;
    const frame = { x: 0, y: 80, width: 800, height: 560, zoom: 1 };
    void browserNative.setFrame(22, frame, true);
    await act(flush);
    void browserNative.setFrame(22, frame, false);
    await act(flush);
    void browserNative.setFrame(22, frame, true);
    await act(flush);
    void browserNative.setFrame(22, { ...frame, width: 700 }, true);
    await act(flush);
    // Only the first is in flight; the rest wait for it.
    expect(heldFrames).toHaveLength(1);
    await act(async () => {
      heldFrames.splice(0).forEach((done) => done());
      await flush();
    });
    const calls = ipc.callDesktop.mock.calls.filter(
      ([command, args]) => command === "browser_set_frame" && (args as { view: number }).view === 22,
    );
    expect(calls.map(([, args]) => (args as { frame: { width: number } }).frame.width)).toEqual([800, 700]);
  });
});
