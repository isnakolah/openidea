import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { commands } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { registerToolWindow } from "../contributions";
import { installToolWindowActions } from "./actions";
import { resetToolWindowLayout, showToolWindow } from "./store";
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
