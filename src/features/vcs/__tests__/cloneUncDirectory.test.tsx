import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const desktop = vi.hoisted(() => vi.fn());
const open = vi.hoisted(() => vi.fn());

vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return {
    ...real,
    isTauri: () => false,
    callDesktop: desktop,
    nextRequestId: () => 4242,
    commands: { ...real.commands, recentProjects: async () => [] },
  };
});

vi.mock("@/platform/dialog", () => ({ open }));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  Channel: class {
    onmessage: ((line: string) => void) | null = null;
  },
}));

import { forgetPlace } from "@/workbench/newProject/place";
import { RepositoryForm } from "./repositoryForm";

beforeEach(() => {
  forgetPlace();
  localStorage.setItem("openidea.vcs.cloneParent", "/work");
  desktop.mockResolvedValue(undefined);
});

afterEach(() => {
  localStorage.clear();
  desktop.mockReset();
  open.mockReset();
});

describe("the location of a clone", () => {
  it("clones into a WSL share the Windows picker returns", async () => {
    open.mockResolvedValueOnce("\\\\wsl.localhost\\Ubuntu\\opt\\apps\\code");
    render(<RepositoryForm text="https://example.org/team/repo.git" />);

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Browse…" })));

    const location = screen.getByLabelText("Location:");
    await waitFor(() => expect(location).toHaveValue("//wsl.localhost/Ubuntu/opt/apps/code"));
    expect(screen.getByText("Cloned into //wsl.localhost/Ubuntu/opt/apps/code/repo")).toBeInTheDocument();
    expect(screen.queryByText(/absolute path/)).not.toBeInTheDocument();

    const cloneButton = screen.getByRole("button", { name: "Clone" });
    expect(cloneButton).toBeEnabled();
    await act(async () => fireEvent.click(cloneButton));

    expect(desktop).toHaveBeenCalledExactlyOnceWith(
      "vcs_clone",
      expect.objectContaining({ dest: "//wsl.localhost/Ubuntu/opt/apps/code/repo" }),
    );
  });
});
