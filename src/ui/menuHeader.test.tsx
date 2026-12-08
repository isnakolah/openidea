import { useLayoutEffect, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ContextMenuHost, hideContextMenu, showContextMenu, type ContextMenuHeaderApi } from "./Menu";

function Field({ api }: { api: ContextMenuHeaderApi }) {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => ref.current?.focus(), []);
  return (
    <input
      ref={ref}
      aria-label="Ask"
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") api.focusItems("first");
        if (e.key === "ArrowUp") api.focusItems("last");
        if (e.key === "Enter") api.close();
      }}
    />
  );
}

const items = () => [
  { label: "Cut", run: vi.fn() },
  { kind: "separator" as const },
  { label: "Copy", run: vi.fn() },
  { label: "Paste", run: vi.fn() },
];

const rows = () => screen.getAllByRole("menuitem").map((r) => r.textContent);

afterEach(() => act(() => hideContextMenu()));

describe("a context menu header", () => {
  it("sits above the same rows, takes focus, and hands it to the rows and back", () => {
    render(<ContextMenuHost />);
    act(() => showContextMenu({ x: 0, y: 0 }, items()));
    const plain = rows();
    // Without a header the first row takes focus, as always.
    expect(screen.getByRole("menuitem", { name: "Cut" })).toHaveFocus();
    act(() => hideContextMenu());

    act(() => showContextMenu({ x: 0, y: 0 }, items(), { header: (api) => <Field api={api} /> }));
    expect(rows()).toEqual(plain);
    const field = screen.getByRole("textbox", { name: "Ask" });
    expect(field).toHaveFocus();

    fireEvent.keyDown(field, { key: "ArrowDown" });
    const cut = screen.getByRole("menuitem", { name: "Cut" });
    expect(cut).toHaveFocus();
    fireEvent.keyDown(cut, { key: "ArrowDown" });
    expect(screen.getByRole("menuitem", { name: "Copy" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "Copy" }), { key: "ArrowUp" });
    fireEvent.keyDown(cut, { key: "ArrowUp" });
    // Up from the first row returns to the field instead of wrapping.
    expect(field).toHaveFocus();

    fireEvent.keyDown(field, { key: "ArrowUp" });
    expect(screen.getByRole("menuitem", { name: "Paste" })).toHaveFocus();
  });

  it("types without the menu's type-ahead, and Escape closes the menu", () => {
    render(<ContextMenuHost />);
    act(() => showContextMenu({ x: 0, y: 0 }, items(), { header: (api) => <Field api={api} /> }));
    const field = screen.getByRole("textbox", { name: "Ask" });
    fireEvent.keyDown(field, { key: "p" });
    expect(field).toHaveFocus();
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes the menu through its api", () => {
    render(<ContextMenuHost />);
    act(() => showContextMenu({ x: 0, y: 0 }, items(), { header: (api) => <Field api={api} /> }));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Ask" }), { key: "Enter" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});
