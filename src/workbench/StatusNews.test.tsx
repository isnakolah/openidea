import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { Diagnostic } from "@/bindings";
import { setFileDiagnostics } from "@/editor/lsp/diagnostics";
import { registerAction } from "@/platform/actions";
import {
  provideEditorService,
  provideToolWindowService,
  type EditorService,
  type ToolWindowService,
} from "./contributions";
import { NOTIFICATIONS_TOOL_WINDOW } from "./Notifications";
import { BALLOON_TIMEOUT, clearNotifications, notify, useNotifications } from "./notificationStore";
import { StatusNews } from "./StatusNews";
import { FIXED_LINGER_MS, resetStatusNews } from "./newsModel";

const PATH = "/proj/src/OrderValidator.cs";

const news = () => document.querySelector<HTMLElement>("[data-status-news]")!;

function diag(message: string, line = 40): Diagnostic {
  return {
    range: { start: { line, col: 8 }, end: { line, col: 20 } },
    severity: "error",
    message,
    source: "build",
    code: null,
  };
}

describe("StatusNews", () => {
  beforeEach(() => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
  });
  afterEach(() => {
    act(() => {
      clearNotifications();
      resetStatusNews();
      setFileDiagnostics(PATH, "build", []);
    });
    vi.useRealTimers();
    vi.restoreAllMocks();
    provideEditorService(undefined);
  });

  it("shows the most severe first, with a counter that steps to the rest; finished news fades", () => {
    vi.useFakeTimers();
    render(<StatusNews />);
    act(() => {
      notify({ level: "info", title: "Saved" });
      notify({ level: "error", title: "Sync failed", body: "The server refused the token." });
    });
    expect(news()).toHaveTextContent("Sync failed");
    expect(news()).toHaveTextContent("The server refused the token.");
    expect(screen.getByRole("alert")).toBe(news());
    fireEvent.click(screen.getByRole("button", { name: "1 of 2. Show the next" }));
    expect(news()).toHaveTextContent("Saved");
    act(() => vi.advanceTimersByTime(BALLOON_TIMEOUT.info! + 10));
    expect(news()).toHaveTextContent("Sync failed");
    expect(screen.queryByRole("group", { name: /waiting/ })).toBeNull();
  });

  it("hides until something new arrives, leaving a count that brings it back", () => {
    render(<StatusNews />);
    act(() => void notify({ level: "error", title: "Sync failed" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide until something new" }));
    expect(document.querySelector("[data-status-news]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "1 notification. Show it" }));
    expect(news()).toHaveTextContent("Sync failed");
    fireEvent.click(screen.getByRole("button", { name: "Hide until something new" }));
    act(() => void notify({ level: "warning", title: "Push rejected" }));
    expect(news()).toHaveTextContent("Sync failed");
  });

  it("opens a problem at its line and leaves once the problem is gone from the file", () => {
    const openFile = vi.fn(async () => {});
    provideEditorService({ openFile } as unknown as EditorService);
    act(() => setFileDiagnostics(PATH, "build", [diag("'OrderStatus' has no member 'Draft'")]));
    render(<StatusNews />);
    act(
      () =>
        void notify({
          level: "error",
          title: "Build failed",
          problems: [{ path: PATH, line: 40, col: 52, message: "'OrderStatus' has no member 'Draft'" }],
        }),
    );
    const status = news();
    expect(status).toHaveTextContent("OrderValidator.cs:41");
    fireEvent.click(screen.getByRole("button", { name: /^Open: Build failed/ }));
    expect(openFile).toHaveBeenCalledWith(PATH, { selection: { line: 40, col: 52 } });
    act(() => setFileDiagnostics(PATH, "build", []));
    expect(document.querySelector("[data-status-news]")).toBeNull();
    expect(useNotifications.getState().items[0]).toMatchObject({ title: "Build failed", balloon: false });
  });

  it("hands a problem to Claude, shows it being fixed, then fixed, then leaves", async () => {
    vi.useFakeTimers();
    const sent: unknown[] = [];
    const off = registerAction({ id: "agents.enqueue", title: "Send", run: ({ arg }) => void sent.push(arg) });
    act(() => setFileDiagnostics(PATH, "build", [diag("Cannot convert 'string' to 'OrderId'", 43)]));
    render(<StatusNews />);
    act(
      () =>
        void notify({
          level: "error",
          title: "Build failed",
          problems: [{ path: PATH, line: 43, message: "Cannot convert 'string' to 'OrderId'" }],
        }),
    );
    // Fix with Claude is on the item itself: nothing opens over the editor.
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Fix with Claude" })));
    expect(sent[0]).toMatchObject({
      origin: "askBox",
      preferSessionForPath: PATH,
      context: [{ label: "OrderValidator.cs:44", path: PATH, startLine: 44, endLine: 44 }],
    });
    expect(news()).toHaveTextContent("Claude is fixing");
    act(() => setFileDiagnostics(PATH, "build", []));
    expect(news()).toHaveTextContent("Fixed");
    act(() => vi.advanceTimersByTime(FIXED_LINGER_MS + 10));
    expect(document.querySelector("[data-status-news]")).toBeNull();
    off();
  });

  it("opens the Notifications window, with the notification's actions, on a click without running any", () => {
    const run = vi.fn();
    const shown: string[] = [];
    provideToolWindowService({ show: (id: string) => void shown.push(id) } as unknown as ToolWindowService);
    render(<StatusNews />);
    act(() => void notify({ level: "warning", title: "Push rejected", actions: [{ label: "Pull and Push", run }] }));
    expect(screen.queryByRole("button", { name: "Pull and Push" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Open: Push rejected/ }));
    expect(run).not.toHaveBeenCalled();
    expect(shown).toContain(NOTIFICATIONS_TOOL_WINDOW);
  });

  describe("a notification with an undo", () => {
    const setAside = (run = vi.fn()) => {
      act(
        () =>
          void notify({
            level: "info",
            title: "#52 is set aside",
            actions: [
              { label: "Show", run: vi.fn() },
              { label: "Undo", undo: true, run },
            ],
          }),
      );
      return run;
    };

    it("offers it beside the text, and only it; pressing it runs it once and the item leaves", () => {
      render(<StatusNews />);
      const run = setAside();
      expect(news()).toHaveTextContent("#52 is set aside");
      expect(screen.queryByRole("button", { name: "Show" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      expect(run).toHaveBeenCalledTimes(1);
      expect(document.querySelector("[data-status-news]")).toBeNull();
      expect(useNotifications.getState().items[0]).toMatchObject({ title: "#52 is set aside", balloon: false });
    });

    it("comes to the front, and what was shown returns when it leaves", () => {
      vi.useFakeTimers();
      render(<StatusNews />);
      act(() => {
        notify({ level: "info", title: "Saved", sticky: true });
        notify({ level: "error", title: "Sync failed" });
      });
      expect(news()).toHaveTextContent("Sync failed");
      setAside();
      expect(news()).toHaveTextContent("#52 is set aside");
      expect(screen.getByRole("button", { name: "2 of 3. Show the next" })).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(BALLOON_TIMEOUT.info! + 10));
      expect(news()).toHaveTextContent("Sync failed");
    });

    it("gives the keyboard back to where it was, before the undo runs", () => {
      render(
        <>
          <button type="button">Card</button>
          <StatusNews />
        </>,
      );
      const card = screen.getByRole("button", { name: "Card" });
      act(() => card.focus());
      let at: Element | null = null;
      setAside(vi.fn(() => void (at = document.activeElement)));
      act(() => screen.getByRole("button", { name: "Undo" }).focus());
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      expect(at).toBe(card);
      expect(card).toHaveFocus();
    });

    it("lets what comes after it fade, when it left from under the pointer", () => {
      vi.useFakeTimers();
      render(<StatusNews />);
      setAside();
      fireEvent.pointerEnter(news());
      act(() => vi.advanceTimersByTime(BALLOON_TIMEOUT.info! + 10));
      expect(news()).toHaveTextContent("#52 is set aside");
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      act(() => void notify({ level: "info", title: "Saved" }));
      expect(news()).toHaveTextContent("Saved");
      act(() => vi.advanceTimersByTime(BALLOON_TIMEOUT.info! + 10));
      expect(document.querySelector("[data-status-news]")).toBeNull();
    });
  });
});
