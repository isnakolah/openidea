import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PEEK_CLOSE_MS, PEEK_OPEN_MS, endPeek, peekEnter, peekHold, peekLeave, usePeek } from "./peek";
import { useToolWindowLayout } from "./store";
import { openLayer } from "@/ui/popupState";

/** Peeks `id`, with its stripe button and window in the DOM as the workbench renders them. */
function peekWithDom(id: string) {
  const button = document.createElement("button");
  button.setAttribute("data-stripe-button", id);
  const island = document.createElement("div");
  island.setAttribute("data-peek", "");
  const content = document.createElement("span");
  island.append(content);
  const editor = document.createElement("div");
  document.body.append(button, island, editor);
  peekEnter(id);
  vi.advanceTimersByTime(PEEK_OPEN_MS);
  return { button, content, editor };
}

const press = (el: Element) => el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));

describe("peeking a tool window", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    endPeek();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("opens after resting on the button, and remembers the window afterwards", () => {
    peekEnter("project");
    vi.advanceTimersByTime(PEEK_OPEN_MS - 1);
    expect(usePeek.getState().id).toBeNull();
    vi.advanceTimersByTime(1);
    expect(usePeek.getState().id).toBe("project");
    expect(useToolWindowLayout.getState().mounted.has("project")).toBe(true);
  });

  it("doesn't open when the pointer only passes over the button", () => {
    peekEnter("project");
    peekLeave();
    vi.advanceTimersByTime(PEEK_OPEN_MS * 2);
    expect(usePeek.getState().id).toBeNull();
  });

  it("stays while the pointer crosses from the button into the window, and closes once it leaves", () => {
    peekEnter("project");
    vi.advanceTimersByTime(PEEK_OPEN_MS);
    peekLeave();
    vi.advanceTimersByTime(PEEK_CLOSE_MS / 2);
    peekHold();
    vi.advanceTimersByTime(PEEK_CLOSE_MS * 4);
    expect(usePeek.getState().id).toBe("project");
    peekLeave();
    vi.advanceTimersByTime(PEEK_CLOSE_MS);
    expect(usePeek.getState().id).toBeNull();
  });

  it("waits for a menu the window opened before closing", () => {
    peekEnter("project");
    vi.advanceTimersByTime(PEEK_OPEN_MS);
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.append(menu);
    const layer = openLayer(() => menu);
    peekLeave();
    vi.advanceTimersByTime(PEEK_CLOSE_MS * 3);
    expect(usePeek.getState().id).toBe("project");
    layer.release();
    vi.advanceTimersByTime(PEEK_CLOSE_MS);
    expect(usePeek.getState().id).toBeNull();
  });

  it("isn't held open by a list in some mounted view", () => {
    const list = document.createElement("div");
    list.setAttribute("role", "listbox");
    document.body.append(list);
    peekEnter("project");
    vi.advanceTimersByTime(PEEK_OPEN_MS);
    peekLeave();
    vi.advanceTimersByTime(PEEK_CLOSE_MS);
    expect(usePeek.getState().id).toBeNull();
  });

  it("closes on a press outside the window and its button, even with the pointer still counted inside", () => {
    const { button, content, editor } = peekWithDom("project");
    peekHold();
    press(content);
    press(button);
    expect(usePeek.getState().id).toBe("project");
    // The editor stops propagation of some presses: the peek listens in the capture phase.
    editor.addEventListener("pointerdown", (e) => e.stopPropagation());
    press(editor);
    expect(usePeek.getState().id).toBeNull();
  });

  it("stays on a press in a popup the window opened", () => {
    peekWithDom("project");
    const menu = document.createElement("div");
    document.body.append(menu);
    const layer = openLayer(() => menu);
    press(menu);
    expect(usePeek.getState().id).toBe("project");
    layer.release();
  });

  it("closes when the app window loses focus", () => {
    peekWithDom("project");
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    window.dispatchEvent(new Event("blur"));
    vi.advanceTimersByTime(0);
    expect(usePeek.getState().id).toBeNull();
    hasFocus.mockRestore();
  });
});
