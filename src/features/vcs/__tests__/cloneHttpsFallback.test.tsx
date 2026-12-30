import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const desktop = vi.hoisted(() => vi.fn());

vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return {
    ...real,
    isTauri: () => false,
    callDesktop: desktop,
    nextRequestId: () => 4242,
    commands: { ...real.commands, recentProjects: async () => [], scaffoldTargetTaken: taken },
  };
});

const emitTo = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@tauri-apps/api/event", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/event")>()),
  emitTo,
}));
const closeWindow = vi.hoisted(() => vi.fn());
vi.mock("@/workbench/dialogWindow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/workbench/dialogWindow")>()),
  closeDialogWindow: closeWindow,
}));
const taken = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  Channel: class {
    onmessage: ((line: string) => void) | null = null;
  },
}));

import { useEffect } from "react";
import { useRemote } from "@/platform/remote";
import type { CloneSourceContribution } from "@/workbench/contributions";
import { useDialogWindow } from "@/workbench/dialogWindow";
import { PaneDialog } from "@/workbench/newProject/holders";
import { forgetPlace, setPlace } from "@/workbench/newProject/place";
import { RepositoryPane } from "../clone";
import { CLONED } from "../cloneHandoff";
import { RepositoryForm } from "./repositoryForm";

beforeEach(() => {
  forgetPlace();
  // The New Project window of project window `main`.
  useDialogWindow.setState({ parent: "main" });
  taken.mockResolvedValue({ status: "ok", data: false });
  localStorage.setItem("openidea.vcs.cloneParent", "/work");
});

afterEach(() => {
  localStorage.clear();
  desktop.mockReset();
  emitTo.mockClear();
  closeWindow.mockClear();
  useDialogWindow.setState({ parent: null });
});

describe("Repository URL", () => {
  it("Enter clones a valid URL once and hands its suggested directory to the project window", async () => {
    const user = userEvent.setup();
    let finish!: () => void;
    desktop.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    render(<RepositoryForm />);

    const input = screen.getByLabelText("URL:");
    await user.click(input);
    await user.keyboard("{Enter}");
    await user.paste("not a url");
    await user.keyboard("{Enter}");
    expect(desktop).not.toHaveBeenCalled();

    const url = "https://example.org/team/repo.git";
    await user.clear(input);
    await user.paste(url);
    await user.keyboard("{Enter}{Enter}");
    expect(desktop).toHaveBeenCalledExactlyOnceWith("vcs_clone", expect.objectContaining({ url, dest: "/work/repo" }));
    expect(input).toBeDisabled();
    expect(emitTo).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(emitTo).toHaveBeenCalledExactlyOnceWith("main", CLONED, { dir: "/work/repo" });
    expect(closeWindow).toHaveBeenCalledOnce();
  });

  it("keeps the name and the location chosen for another kind, and refuses a folder that is taken", async () => {
    setPlace({ location: "/elsewhere", name: "mine" });
    taken.mockResolvedValue({ status: "ok", data: true });
    render(<RepositoryForm text="https://example.org/team/repo.git" />);
    expect(screen.getByLabelText("Name:")).toHaveValue("mine");
    expect(screen.getByLabelText("Location:")).toHaveValue("/elsewhere");
    expect(await screen.findByText("A folder with this name already exists and is not empty")).toBeInTheDocument();
    expect(taken).toHaveBeenCalledWith("/elsewhere", "mine");
    expect(screen.getByRole("button", { name: "Clone" })).toBeDisabled();
  });

  it("shows Stop while it clones, which cancels it, and what git said afterwards", async () => {
    let fail!: (e: Error) => void;
    desktop.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    render(<RepositoryForm text="https://example.org/team/repo.git" />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Clone" })).toBeEnabled());
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Clone" })));
    expect(screen.getByRole("progressbar", { name: "Clone progress" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(desktop).toHaveBeenLastCalledWith("cancel_request", { id: 4242 });
    await act(async () => fail(new Error("fatal: early EOF")));
    expect(screen.getByText("fatal: early EOF")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clone" })).toBeEnabled();
  });
});

it.each([
  { retry: false, remote: false },
  { retry: true, remote: false },
  { retry: false, remote: true },
])(
  "uses the GitHub pane's account only for local HTTPS clones (retry=$retry, remote=$remote)",
  async ({ retry, remote }) => {
    const url = "https://github.com/org/private.git";
    if (remote) useRemote.setState({ session: { commands: ["gh_account_repos"] } as never });
    const github: CloneSourceContribution = {
      id: "github",
      label: "GitHub",
      icon: "github",
      component: function Account({ onAccountChange, onUrl }) {
        useEffect(() => onAccountChange?.("collaborator"), [onAccountChange]);
        return (
          <button type="button" onClick={() => onUrl(retry ? "git@github.com:org/private.git" : url)}>
            Pick
          </button>
        );
      },
    };
    const click = async (name: string) => {
      await act(async () => fireEvent.click(screen.getByRole("button", { name })));
    };
    try {
      if (retry) desktop.mockRejectedValueOnce(new Error("git@github.com: Permission denied (publickey)."));
      desktop.mockRejectedValueOnce(new Error("cancelled")).mockRejectedValueOnce(new Error("cancelled"));
      const { unmount } = render(
        <PaneDialog onClose={() => {}} onShow={() => {}}>
          <RepositoryPane kind={github} />
        </PaneDialog>,
      );
      await click("Pick");
      await click("Clone");
      if (retry) {
        expect(desktop).toHaveBeenLastCalledWith("vcs_clone", expect.objectContaining({ githubLogin: null }));
        await click("Clone with HTTPS");
      }
      expect(desktop).toHaveBeenLastCalledWith(
        "vcs_clone",
        expect.objectContaining({ url, githubLogin: remote ? null : "collaborator" }),
      );
      unmount();
      render(<RepositoryForm text={url} />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Clone" })).toBeEnabled());
      await click("Clone");
      expect(desktop).toHaveBeenLastCalledWith("vcs_clone", expect.objectContaining({ url, githubLogin: null }));
    } finally {
      useRemote.setState({ session: null });
    }
  },
);

describe("the HTTPS fallback", () => {
  it("offers Clone with HTTPS on SSH access errors, retries over HTTPS, and hides when URL changes", async () => {
    desktop
      .mockRejectedValueOnce(new Error("ERROR: Repository not found.\nfatal: Could not read from remote repository."))
      .mockResolvedValueOnce(undefined);

    render(<RepositoryForm text="git@github.com:12345/private-repo.git" />);

    const cloneButton = screen.getByRole("button", { name: "Clone" });
    await waitFor(() => expect(cloneButton).toBeEnabled());
    await act(async () => fireEvent.click(cloneButton));

    expect(desktop).toHaveBeenNthCalledWith(
      1,
      "vcs_clone",
      expect.objectContaining({
        url: "git@github.com:12345/private-repo.git",
        dest: "/work/private-repo",
      }),
    );

    const retryButton = await screen.findByRole("button", { name: "Clone with HTTPS" });
    expect(retryButton).toBeInTheDocument();

    // Changing the URL hides the stale HTTPS fallback button.
    const urlInput = screen.getByLabelText("URL:");
    fireEvent.change(urlInput, { target: { value: "git@github.com:12345/other.git" } });
    expect(screen.queryByRole("button", { name: "Clone with HTTPS" })).not.toBeInTheDocument();

    // Restoring the failed URL shows the button again and clicking retries with HTTPS.
    fireEvent.change(urlInput, { target: { value: "git@github.com:12345/private-repo.git" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Clone with HTTPS" })));

    expect(desktop).toHaveBeenNthCalledWith(
      2,
      "vcs_clone",
      expect.objectContaining({
        url: "https://github.com/12345/private-repo.git",
        dest: "/work/private-repo",
      }),
    );
    expect(emitTo).toHaveBeenCalledWith("main", CLONED, { dir: "/work/private-repo" });
    expect(screen.queryByRole("button", { name: "Clone with HTTPS" })).not.toBeInTheDocument();
  });

  it("does not offer Clone with HTTPS for non-SSH errors", async () => {
    desktop.mockRejectedValueOnce(new Error("fatal: destination path '/work/repo' already exists"));

    render(<RepositoryForm text="git@github.com:org/repo.git" />);
    const cloneButton = screen.getByRole("button", { name: "Clone" });
    await waitFor(() => expect(cloneButton).toBeEnabled());
    await act(async () => fireEvent.click(cloneButton));

    expect(await screen.findByText(/already exists/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clone with HTTPS" })).not.toBeInTheDocument();
  });

  it("does not offer Clone with HTTPS for self-hosted SSH URLs", async () => {
    desktop.mockRejectedValueOnce(new Error("git@git.example.com: Permission denied (publickey)."));

    render(<RepositoryForm text="git@git.example.com:org/repo.git" />);
    const cloneButton = screen.getByRole("button", { name: "Clone" });
    await waitFor(() => expect(cloneButton).toBeEnabled());
    await act(async () => fireEvent.click(cloneButton));

    expect(await screen.findByText(/Permission denied/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clone with HTTPS" })).not.toBeInTheDocument();
  });
});
