import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PEEK_CLOSE_MS, PEEK_OPEN_MS, endPeek, peekEnter, peekHold, peekLeave, usePeek } from "./peek";
import { useToolWindowLayout } from "./store";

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
    peekLeave();
    vi.advanceTimersByTime(PEEK_CLOSE_MS * 3);
    expect(usePeek.getState().id).toBe("project");
    menu.remove();
    vi.advanceTimersByTime(PEEK_CLOSE_MS);
    expect(usePeek.getState().id).toBeNull();
  });
});
