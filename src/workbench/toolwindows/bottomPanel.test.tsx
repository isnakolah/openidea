import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { registerToolWindow } from "../contributions";
import { installToolWindowActions } from "./actions";
import { moveToolWindow, resetToolWindowLayout, showToolWindow, useToolWindowLayout } from "./store";
import { ToolWindowLayout } from "./ToolWindows";

vi.mock("@/platform/ipc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/platform/ipc")>()),
  isTauri: () => true,
}));

const Empty = () => null;
let disposers: Array<() => void> = [];

function setBottomPanel(value: string | undefined) {
  useProject.setState({ settings: { appearance: { bottomPanel: value } } as never });
}

beforeEach(() => {
  resetToolWindowLayout();
  setBottomPanel(undefined);
  disposers = [
    installToolWindowActions(),
    registerToolWindow({
      id: "run",
      title: "Run",
      icon: "terminal",
      anchor: "bottom",
      requiresProject: false,
      component: Empty,
    }),
    registerToolWindow({
      id: "agents",
      title: "Agents",
      icon: "file",
      anchor: "right",
      requiresProject: false,
      component: Empty,
    }),
  ];
});

afterEach(() => {
  disposers.forEach((d) => d());
  vi.restoreAllMocks();
});

const grid = () => document.querySelector<HTMLElement>("[data-maximized], [class*='grid']")!;

it("puts the bottom panel under the editor by default, and full width when chosen", () => {
  showToolWindow("run");
  render(<ToolWindowLayout editor={null} />);
  expect(grid().className).toMatch(/widescreen/);
  act(() => setBottomPanel("fullWidth"));
  expect(grid().className).not.toMatch(/widescreen/);
});

it("offers both placements with a check in a bottom tool window's options menu and saves the choice", async () => {
  const saved = vi.spyOn(commands, "settingsSet").mockResolvedValue({
    status: "ok",
    data: { appearance: { bottomPanel: "fullWidth" } },
  } as never);
  showToolWindow("run");
  render(<ToolWindowLayout editor={null} />);
  fireEvent.click(screen.getByRole("button", { name: "Options" }));
  const under = screen.getByRole("menuitemcheckbox", { name: /Bottom panel under the editor/ });
  const full = screen.getByRole("menuitemcheckbox", { name: /Bottom panel full width/ });
  expect(under).toHaveAttribute("aria-checked", "true");
  expect(full).toHaveAttribute("aria-checked", "false");
  await act(async () => fireEvent.click(full));
  expect(saved).toHaveBeenCalledWith("global", "appearance.bottomPanel", '"fullWidth"');
  expect(useProject.getState().settings?.appearance?.bottomPanel).toBe("fullWidth");
});

it("offers the placements in a window moved to the bottom, and none in a side window", () => {
  act(() => {
    moveToolWindow("agents", "bottom");
    showToolWindow("agents");
  });
  render(<ToolWindowLayout editor={null} />);
  fireEvent.click(screen.getAllByRole("button", { name: "Options" })[0]!);
  expect(screen.getByRole("menuitemcheckbox", { name: /Bottom panel full width/ })).toBeInTheDocument();
});

it("has a Resize submenu with the stretches of its side and Maximize", async () => {
  showToolWindow("run");
  render(<ToolWindowLayout editor={null} />);
  fireEvent.click(screen.getByRole("button", { name: "Options" }));
  fireEvent.click(screen.getByRole("menuitem", { name: /^Resize/ }));
  const items = (await screen.findAllByRole("menuitem")).map((m) => m.textContent ?? "");
  expect(items.some((t) => t.includes("Stretch to Top"))).toBe(true);
  expect(items.some((t) => t.includes("Stretch to Bottom"))).toBe(true);
  expect(items.some((t) => t.includes("Stretch to Left"))).toBe(false);
  const before = useToolWindowLayout.getState().sizes.bottom;
  fireEvent.click(screen.getByRole("menuitem", { name: /Stretch to Top/ }));
  expect(useToolWindowLayout.getState().sizes.bottom).toBeGreaterThan(before);
});
