import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openTab, selectTab, updateTab, useBrowser } from "./store";
import { TabRow } from "./TabRow";

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  useBrowser.setState({ tabs: {}, order: [], selected: null });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Address" });
const type = (value: string) => {
  fireEvent.focus(field());
  fireEvent.change(field(), { target: { value } });
};

it("keeps what was typed in the address over a click elsewhere and another tab", () => {
  const other = openTab({ url: "http://localhost:4174/" });
  const key = openTab({ url: "http://localhost:4173/" });
  render(<TabRow sizeLabel="" />);
  type("localhost:4173/orders");
  fireEvent.blur(field());
  expect(field().value).toBe("localhost:4173/orders");
  act(() => selectTab(other));
  expect(field().value).toContain("localhost:4174");
  act(() => selectTab(key));
  expect(field().value).toBe("localhost:4173/orders");
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(field().value).not.toContain("orders");
});

it("shows where the page is once it moved on, but not under the hands of who types", () => {
  const key = openTab({ url: "http://localhost:4173/" });
  render(<TabRow sizeLabel="" />);
  type("localhost:4173/orders");
  act(() => updateTab(key, { url: "http://localhost:4173/home" }));
  expect(field().value).toBe("localhost:4173/orders");
  fireEvent.blur(field());
  expect(field().value).toBe("localhost:4173/orders");
  act(() => updateTab(key, { url: "http://localhost:4173/menu" }));
  expect(field().value).toContain("menu");
  type("  ");
  fireEvent.blur(field());
  expect(field().value).toContain("menu");
});

it("marks a tab whose page sleeps, in its name and its tooltip", () => {
  const key = openTab({ url: "http://localhost:4174/" });
  updateTab(key, { title: "Orders", asleep: { view: 7 } });
  openTab({ url: "http://localhost:4173/" });
  render(<TabRow sizeLabel="" />);
  expect(screen.getByRole("tab", { name: "Orders · Sleeping" })).toHaveAttribute("title", "Orders · Sleeping");
  act(() => updateTab(key, { asleep: null }));
  expect(screen.getByRole("tab", { name: "Orders" })).toHaveAttribute("title", "Orders");
});

it("says quietly that a page was loaded again, and that typed text is not kept", () => {
  const key = openTab({ url: "http://localhost:4173/" });
  updateTab(key, {
    load: { phase: "ready", startedMs: 0, durationMs: 5, status: 200, failed: [], waiting: [], live: false },
    woke: true,
  });
  render(<TabRow sizeLabel="" />);
  expect(screen.getByRole("status")).toHaveTextContent("Loaded again");
  expect(screen.getByTitle(/Text typed in it is not kept/)).toBeInTheDocument();
  act(() => updateTab(key, { woke: false }));
  expect(screen.getByRole("status")).not.toHaveTextContent("Loaded again");
});

it("names the marks of its tabs and of the address, and leaves the tabs their names", () => {
  const failed = openTab({ url: "http://localhost:4174/" });
  updateTab(failed, { title: "Orders", error: "refused" });
  const used = openTab({ url: "http://localhost:4175/" });
  updateTab(used, { title: "Menu", agent: { taskId: "s1", title: "", doing: null, step: null } });
  openTab({ url: "https://orders.example.test/" });
  render(<TabRow sizeLabel="" />);
  expect(screen.getByRole("img", { name: "Secure connection" })).toBeInTheDocument();
  const orders = screen.getByRole("tab", { name: "Orders" });
  expect(within(orders).getByRole("img", { name: "The page didn't load" })).toBeInTheDocument();
  expect(orders).toHaveAccessibleDescription("Orders · The page didn't load");
  const menu = screen.getByRole("tab", { name: "Menu" });
  expect(within(menu).getByRole("img", { name: "Claude is using this tab" })).toBeInTheDocument();
  expect(menu).toHaveAccessibleDescription("Menu · Claude is using this tab");
});
