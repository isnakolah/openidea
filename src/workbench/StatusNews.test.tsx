import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { Diagnostic } from "@/bindings";
import { setFileDiagnostics } from "@/editor/lsp/diagnostics";
import { registerAction } from "@/platform/actions";
import { provideEditorService, type EditorService } from "./contributions";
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

  it("shows the most severe first, with dots to reach the rest; finished news fades", () => {
    vi.useFakeTimers();
    render(<StatusNews />);
    act(() => {
      notify({ level: "info", title: "Saved" });
      notify({ level: "error", title: "Sync failed", body: "The server refused the token." });
    });
    expect(news()).toHaveTextContent("Sync failed");
    expect(news()).toHaveTextContent("The server refused the token.");
    expect(screen.getByRole("alert")).toBe(news());
    fireEvent.click(screen.getByRole("button", { name: /^2 of 2: Saved/ }));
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
    fireEvent.pointerEnter(news());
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

  it("offers a notification's own actions in the peek and runs them", () => {
    const run = vi.fn();
    render(<StatusNews />);
    act(() => void notify({ level: "warning", title: "Push rejected", actions: [{ label: "Pull and Push", run }] }));
    fireEvent.pointerEnter(news());
    fireEvent.click(screen.getByRole("button", { name: "Pull and Push" }));
    expect(run).toHaveBeenCalled();
    expect(document.querySelector("[data-status-news]")).toBeNull();
  });
});
