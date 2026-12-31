import { registerProjectKind } from "@/workbench/contributions";
import { PaneForm, usePaneFrame, usePaneHost } from "@/workbench/newProject/Pane";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { RecentProject, RemoteTarget, Settings } from "@/platform/ipc";

const settingsSet = vi.fn();
const removeRecentProject = vi.fn();
const openProject = vi.fn();
let recent: RecentProject[] = [];

vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return {
    ...real,
    isTauri: () => true,
    commands: {
      ...real.commands,
      recentProjects: async () => recent,
      appInfo: async () => ({ version: "1.2.3" }),
      removeRecentProject: (path: string) => removeRecentProject(path),
      windowOpenProject: async () => ({ status: "ok", data: { kind: "current" } }),
      settingsSet: (...a: unknown[]) => settingsSet(...a),
    },
  };
});
vi.mock("@/platform/project", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/project")>();
  return { ...real, openProject: (path: string) => openProject(path) };
});
vi.mock("@tauri-apps/api/path", () => ({ homeDir: async () => "/Users/me" }));
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: vi.fn() }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({ onDragDropEvent: async () => () => {} }),
}));

import { setLocale } from "@/platform/i18n";
import { registerActions } from "@/platform/actions";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { usePlatform } from "@/platform/platformInfo";
import { useProject } from "@/platform/project";
import { remoteLocation, useRemote } from "@/platform/remote";
import { ContextMenuHost, hideContextMenu, resolveMenuItems } from "@/ui";
import { registerSettingsPage } from "@/workbench/contributions";
import { MessagesHost } from "@/workbench/messages";
import { projectInitials } from "@/workbench/projectColor";
import { customizeView } from "./CustomizePage";
import { forgetFronts } from "./front";
import { recentMenu } from "./projectMenu";
import { RecentList } from "./RecentList";
import { useRecent } from "./recent";
import { WelcomeTools } from "./WelcomeTools";
import { useWelcome } from "./welcomeStore";
import { WelcomeView } from "./WelcomeView";

const FIELD = "Find a project, paste a URL, or say what to build";

const p = (name: string, path: string, branch: string | null = null): RecentProject => ({
  name,
  path,
  branch,
  openedAtMs: null,
});

async function renderWelcome() {
  const view = render(
    <>
      <WelcomeTools />
      <WelcomeView />
      <ContextMenuHost />
      <MessagesHost />
    </>,
  );
  await act(async () => {});
  return view;
}

const selectedName = () =>
  screen
    .getAllByRole("option")
    .find((o) => o.getAttribute("aria-selected") === "true")
    ?.querySelector('[class*="name"]')?.textContent;

beforeEach(() => {
  recent = [
    p("acme-api", "/Users/me/repo/acme-api", "dev"),
    p("delta", "/Users/me/repo/delta"),
    p("py-demo", "/tmp/py-demo"),
  ];
  settingsSet.mockReset().mockImplementation(async () => ({ status: "ok", data: { appearance: {} } as Settings }));
  removeRecentProject.mockReset().mockResolvedValue({ status: "ok", data: null });
  openProject.mockReset().mockResolvedValue({});
  forgetFronts();
  useWelcome.setState({ page: "projects" });
  useRecent.setState({ projects: [], loaded: false, home: null, version: null, opening: null });
  useProject.setState({ project: null, settings: { appearance: { theme: "light" } } as Settings, opening: false });
});

afterEach(() => {
  localStorage.clear();
});

describe("Welcome › Projects", () => {
  it("shows the projects with their badges, and the first one's place and branch beside them", async () => {
    await renderWelcome();
    const rows = screen.getAllByRole("option");
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText(projectInitials("acme-api"))).toBeTruthy();
    const front = within(screen.getByRole("region", { name: "Details" }));
    expect(front.getByRole("heading", { name: "acme-api" })).toBeTruthy();
    expect(front.getByText("~/repo/acme-api")).toBeTruthy();
    expect(front.getByText("dev")).toBeTruthy();
    expect(front.getByRole("button", { name: "Open" })).toBeTruthy();
  });

  it("creates or opens a workspace from More Actions", async () => {
    const create = vi.fn();
    const dispose = registerActions([
      { id: "workspace.create", title: "New Workspace…", run: create },
      { id: "workspace.open", title: "Open Workspace…", run: () => {} },
    ]);
    try {
      await renderWelcome();
      fireEvent.click(screen.getByRole("button", { name: "More Actions" }));
      expect(screen.getByRole("menuitem", { name: "Open Workspace…" })).toBeTruthy();
      fireEvent.click(screen.getByRole("menuitem", { name: "New Workspace…" }));
      await act(async () => {});
      expect(create).toHaveBeenCalled();
    } finally {
      dispose();
    }
  });

  it("shows a project whose folder is gone as unavailable", async () => {
    recent = [
      p("acme-api", "/Users/me/repo/acme-api", "dev"),
      { ...p("gone", "/Users/me/worktrees/gone"), missing: true },
    ];
    await renderWelcome();
    const [live, gone] = screen.getAllByRole("option");
    expect(live!.title).toBe("/Users/me/repo/acme-api");
    expect(gone!.title).toBe("/Users/me/worktrees/gone (unavailable)");
    expect(within(gone!).getByText("gone").className).toMatch(/unavailable/);
  });

  it("moves with arrows, filters by typing, opens with Enter and removes with Delete", async () => {
    await renderWelcome();
    const search = screen.getByLabelText(FIELD) as HTMLInputElement;
    expect(selectedName()).toBe("acme-api");
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(selectedName()).toBe("delta");
    fireEvent.keyDown(search, { key: "Enter" });
    await act(async () => {});
    expect(openProject).toHaveBeenCalledWith("/Users/me/repo/delta");

    fireEvent.keyDown(search, { key: "Delete" });
    const ask = screen.getByRole("dialog", { name: "Remove Recent Project" });
    expect(removeRecentProject).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Remove" }));
    await act(async () => {});
    expect(removeRecentProject).toHaveBeenCalledWith("/Users/me/repo/delta");
    expect(screen.getAllByRole("option")).toHaveLength(2);

    fireEvent.change(search, { target: { value: "py" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(selectedName()).toBe("py-demo");
  });

  it("leaves Delete to the search text while the caret has text after it", async () => {
    await renderWelcome();
    const search = screen.getByLabelText(FIELD) as HTMLInputElement;
    fireEvent.change(search, { target: { value: "acme" } });
    search.setSelectionRange(1, 1);
    fireEvent.keyDown(search, { key: "Delete" });
    expect(screen.queryByRole("dialog", { name: "Remove Recent Project" })).toBeNull();
    search.setSelectionRange(4, 4);
    fireEvent.keyDown(search, { key: "Delete" });
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Remove Recent Project" })).getByRole("button", { name: "Cancel" }),
    );
    await act(async () => {});
  });

  it("highlights with a click and opens with a double click", async () => {
    await renderWelcome();
    fireEvent.click(screen.getAllByRole("option")[1]!);
    await act(async () => {});
    expect(openProject).not.toHaveBeenCalled();
    expect(
      within(screen.getByRole("region", { name: "Details" })).getByRole("heading", { name: "delta" }),
    ).toBeTruthy();
    fireEvent.doubleClick(screen.getAllByRole("option")[1]!);
    await act(async () => {});
    expect(openProject).toHaveBeenCalledWith("/Users/me/repo/delta");
  });

  it("offers Open in New Window in the row menu when the action exists", async () => {
    const dispose = registerActions([{ id: "file.openInNewWindow", title: "Open in New Window", run: () => {} }]);
    await renderWelcome();
    fireEvent.contextMenu(screen.getAllByRole("option")[0]!);
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Open in New Window")).toBeTruthy();
    expect(within(menu).getByText("Remove from Recent Projects…")).toBeTruthy();
    act(() => hideContextMenu());
    dispose();
  });

  it("opens in a new window with Shift or Ctrl, in this one with Alt, over 'Open project in'", async () => {
    const chosen: unknown[] = [];
    const dispose = registerActions([
      { id: "file.openRecentProject", title: "Open Recent Project", run: (c) => void chosen.push(c.arg) },
    ]);
    await renderWelcome();
    const acme = { path: "/Users/me/repo/acme-api" };
    const row = () => screen.getAllByRole("option")[0]!;
    const search = screen.getByLabelText(FIELD);
    for (const mod of [{ shiftKey: true }, { ctrlKey: true }]) {
      fireEvent.click(row(), mod);
      // oxlint-disable-next-line no-await-in-loop -- each modifier's result is asserted before the next one is exercised
      await act(async () => {});
      expect(chosen.at(-1)).toEqual({ ...acme, window: "new" });
      fireEvent.keyDown(search, { key: "Enter", ...mod });
      // oxlint-disable-next-line no-await-in-loop -- the Enter result is asserted before the next modifier is exercised
      await act(async () => {});
      expect(chosen.at(-1)).toEqual({ ...acme, window: "new" });
    }
    fireEvent.click(row(), { altKey: true });
    await act(async () => {});
    expect(chosen.at(-1)).toEqual({ ...acme, window: "same" });
    fireEvent.keyDown(search, { key: "Enter", altKey: true });
    await act(async () => {});
    expect(chosen.at(-1)).toEqual({ ...acme, window: "same" });
    expect(openProject).not.toHaveBeenCalled();
    dispose();
  });

  it("gives File › Open Recent the same modifier keys", async () => {
    const chosen: unknown[] = [];
    const dispose = registerActions([
      { id: "file.openRecentProject", title: "Open Recent Project", run: (c) => void chosen.push(c.arg) },
    ]);
    useRecent.setState({ projects: recent, loaded: true });
    const view = render(<RecentList />);
    const delta = { path: "/Users/me/repo/delta" };
    const row = screen.getAllByRole("option")[1]!;
    // As with a real click, the press selects the row and the release opens it.
    fireEvent.mouseDown(row);
    fireEvent.click(row, { ctrlKey: true });
    await act(async () => {});
    expect(chosen.at(-1)).toEqual({ ...delta, window: "new" });
    fireEvent.keyDown(screen.getByLabelText("Search recent projects"), { key: "Enter", altKey: true });
    await act(async () => {});
    expect(chosen.at(-1)).toEqual({ ...delta, window: "same" });
    view.unmount();
    dispose();
  });

  // Regression: the welcome menus are shared by the projects page and the two
  // recent-project popups, and used to hardcode "Show in Finder" on every OS.
  it("names the platform's file manager for the reveal action", () => {
    const previous = usePlatform.getState().os;
    const revealLabel = () => {
      const items = recentMenu(p("acme-api", "/Users/me/repo/acme-api"));
      return (items.find((i) => "id" in i && i.id === "reveal") as { label?: string } | undefined)?.label;
    };
    try {
      usePlatform.setState({ os: "windows" });
      expect(revealLabel()).toBe("Show in Explorer");
      usePlatform.setState({ os: "linux" });
      expect(revealLabel()).toBe("Show in Files");
      usePlatform.setState({ os: "macos" });
      expect(revealLabel()).toBe("Show in Finder");
    } finally {
      usePlatform.setState({ os: previous });
    }
  });

  it.each<{ entry: string; target: RemoteTarget | null; shown: boolean }>([
    { entry: "a local project", target: null, shown: true },
    { entry: "an SSH project", target: { kind: "ssh", config: "box" }, shown: false },
    {
      entry: "a dev-container project",
      target: { kind: "devContainer", folder: "/Users/me/app", config: "" },
      shown: false,
    },
  ])("offers the file manager for $entry only when this desktop has its folder", ({ target, shown }) => {
    const path = target ? remoteLocation(target, "/home/me/app") : "/Users/me/app";
    const items = resolveMenuItems(recentMenu(p("app", path)));
    expect(items.some((i) => i.key === "reveal")).toBe(shown);
  });

  it("changes any recent project's colour, and a local one's icon", async () => {
    const { useTabColorPicker } = await import("@/workbench/TabColorPicker");
    const local = resolveMenuItems(recentMenu(p("app", "/Users/me/app")));
    expect(local.map((i) => i.key)).toEqual(expect.arrayContaining(["color", "icon"]));
    // Nothing to reset until the project shows an icon set here.
    expect(local.some((i) => i.key === "resetIcon")).toBe(false);
    local.find((i) => i.key === "color")!.run!();
    expect(useTabColorPicker.getState().target).toMatchObject({ root: "/Users/me/app", name: "app" });
    useTabColorPicker.setState({ target: null });
    const remote = resolveMenuItems(recentMenu(p("app", remoteLocation({ kind: "ssh", config: "box" }, "/srv/app"))));
    expect(remote.map((i) => i.key)).toContain("color");
    expect(remote.map((i) => i.key)).not.toContain("icon");
  });

  it("reveals a local recent project from an SSH window's project switcher", async () => {
    useRemote.setState({
      session: { target: { kind: "ssh", config: "box" }, root: "/srv/app", host: "box", os: "linux", commands: [] },
    });
    try {
      resolveMenuItems(recentMenu(p("app", "/Users/me/app"))).find((i) => i.key === "reveal")!.run!();
      await act(async () => {});
      expect(revealItemInDir).toHaveBeenCalledExactlyOnceWith("/Users/me/app");
    } finally {
      useRemote.setState({ session: null });
    }
  });

  it("gives the list the whole window on the first day, and New Project opens on what to build", async () => {
    recent = [];
    const asked: unknown[] = [];
    const dispose = registerActions([
      { id: "file.newProject", title: "New Project…", run: (c) => void asked.push(c.arg) },
    ]);
    try {
      await renderWelcome();
      expect(screen.getByText(/Projects you open show up here/)).toBeTruthy();
      expect(screen.getByLabelText(FIELD)).toHaveFocus();
      expect(screen.queryByRole("region", { name: "Details" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "New Project" }));
      expect(asked).toEqual([{ kind: "factory" }]);
    } finally {
      act(() => dispose());
    }
  });

  it("clones a typed address, with what will happen beside the list", async () => {
    const urls: unknown[] = [];
    const dispose = registerActions([
      { id: "vcs.clone", title: "Clone Repository", run: (c) => void urls.push(c.arg) },
    ]);
    try {
      await renderWelcome();
      const field = screen.getByLabelText(FIELD);
      fireEvent.change(field, { target: { value: "https://example.test/orders/api.git" } });
      expect(screen.getAllByRole("option")).toHaveLength(1);
      expect(
        within(screen.getByRole("region", { name: "Details" })).getByRole("heading", { name: "Clone Repository" }),
      ).toBeTruthy();
      fireEvent.keyDown(field, { key: "Enter" });
      fireEvent.click(
        within(screen.getByRole("region", { name: "Details" })).getByRole("button", { name: "Continue" }),
      );
      expect(urls).toEqual(["https://example.test/orders/api.git", "https://example.test/orders/api.git"]);
      fireEvent.keyDown(field, { key: "Escape" });
      expect(screen.getAllByRole("option")).toHaveLength(3);
    } finally {
      act(() => dispose());
    }
  });

  it("shows the clone form beside the list; a sentence goes on in New Project", async () => {
    const went = vi.fn();
    function Form() {
      const { text, heading } = usePaneHost();
      usePaneFrame({
        note: "Next",
        buttons: [
          { label: "Go", role: "default", onClick: () => went(text) },
          { label: "Cancel", role: "cancel" },
        ],
      });
      return <PaneForm title="Own title">{`${heading?.title}: ${text}`}</PaneForm>;
    }
    const run = vi.fn();
    const disposers = [
      registerActions(["vcs.clone", "factory.setup.new"].map((id) => ({ id, title: id, run: (c) => run(id, c.arg) }))),
      ...["factory", "repository.url"].map((id, order) =>
        registerProjectKind({ id, group: "", label: id, icon: "branch", order, component: Form }),
      ),
    ];
    try {
      await renderWelcome();
      const field = screen.getByLabelText(FIELD);
      const details = within(screen.getByRole("region", { name: "Details" }));
      fireEvent.change(field, { target: { value: "https://example.test/orders/api.git" } });
      expect(details.getByText("Clone Repository: https://example.test/orders/api.git")).toBeTruthy();
      expect(details.getByRole("heading", { name: "Clone Repository" })).toBeTruthy();
      // There is nothing to cancel on a page.
      expect(details.queryByRole("button", { name: "Cancel" })).toBeNull();
      fireEvent.keyDown(field, { key: "Enter" });
      expect(went).toHaveBeenCalledExactlyOnceWith("https://example.test/orders/api.git");
      fireEvent.change(field, { target: { value: "A page that lists open orders" } });
      // Not built here: what to build is said in New Project.
      expect(details.queryByText(/Own title|New Factory Project: /)).toBeNull();
      expect(details.getByRole("heading", { name: "New Factory Project" })).toBeTruthy();
      fireEvent.keyDown(field, { key: "Enter" });
      expect(run).toHaveBeenCalledExactlyOnceWith("factory.setup.new", { idea: "A page that lists open orders" });
      expect(went).toHaveBeenCalledOnce();
    } finally {
      act(() => disposers.forEach((off) => off()));
    }
  });

  it("gives the list the whole window when it is narrow, where a click opens", async () => {
    const wide = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      ...wide(query),
      matches: query.includes("max-width"),
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as typeof window.matchMedia;
    try {
      await renderWelcome();
      expect(screen.queryByRole("region", { name: "Details" })).toBeNull();
      expect(within(screen.getAllByRole("option")[0]!).getByText("~/repo/acme-api")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Customize" }));
      expect(screen.queryByRole("listbox")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      fireEvent.click(screen.getAllByRole("option")[1]!);
      await act(async () => {});
      expect(openProject).toHaveBeenCalledWith("/Users/me/repo/delta");
    } finally {
      window.matchMedia = wide;
    }
  });

  it("shows local and remote projects in one MRU list, ignoring old collapsed hosts", async () => {
    recent = [
      { name: "gocommon", path: "/Users/me/git/gocommon", branch: "main", openedAtMs: 70 },
      { name: "openidea_all", path: "/Users/me/git/openidea_all", branch: null, openedAtMs: 40 },
    ];
    localStorage.setItem(
      "openidea.remote.recent",
      JSON.stringify([
        {
          target: { kind: "ssh", config: "devbox" },
          path: "/home/coder/git/openidea_all",
          name: "openidea_all",
          host: "dev@devbox:22",
          openedAtMs: 100,
        },
        {
          target: { kind: "ssh", config: "devbox" },
          path: "/home/coder/git/gocommon",
          name: "gocommon",
          host: "dev@devbox:22",
          openedAtMs: 50,
        },
        {
          target: { kind: "wsl", distro: "Ubuntu" },
          path: "/home/me/git/openidea_all",
          name: "openidea_all",
          host: "Ubuntu",
          openedAtMs: 30,
        },
      ]),
    );
    // Previously collapsed hosts must not hide any projects in the flat list.
    localStorage.setItem("openidea.recent.collapsedHosts", JSON.stringify(["local", "ssh:dev@devbox:22"]));
    await renderWelcome();
    const options = () => screen.getAllByRole("option");
    expect(options().map((o) => o.textContent)).toEqual([
      expect.stringContaining("openidea_allSSHdev@devbox:22:/home/coder/git/openidea_all"),
      expect.stringContaining("gocommon~/git/gocommon"),
      expect.stringContaining("gocommonSSHdev@devbox:22:/home/coder/git/gocommon"),
      expect.stringContaining("openidea_all~/git/openidea_all"),
      expect.stringContaining("openidea_allWSLUbuntu:/home/me/git/openidea_all"),
    ]);
    expect(options().map((o) => !!o.querySelector("[data-remote-badge]"))).toEqual([true, false, true, false, false]);
    expect(options().every((o) => !o.hasAttribute("aria-expanded"))).toBe(true);

    const search = screen.getByLabelText(FIELD);
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(options()[1]!.getAttribute("aria-selected")).toBe("true");
    fireEvent.change(search, { target: { value: "devbox" } });
    expect(options()).toHaveLength(2);
    expect(options()[0]!.textContent).toContain("dev@devbox:22:/home/coder/git/openidea_all");
    fireEvent.change(search, { target: { value: "" } });
    expect(options()).toHaveLength(5);
  });

  it("excludes only the active remote location in RecentProjectsPopup, not a local folder at the same path", async () => {
    const { RecentProjectsPopup, showRecentProjectsPopup, useRecentPopup } = await import("./RecentProjectsPopup");
    recent = [{ name: "openidea_all", path: "/Users/me/git/openidea_all", branch: null, openedAtMs: 50 }];
    const target: RemoteTarget = { kind: "ssh", config: "mbp" };
    localStorage.setItem(
      "openidea.remote.recent",
      JSON.stringify([
        {
          target,
          path: "/Users/me/git/openidea_all",
          name: "openidea_all",
          host: "mbp.local",
          openedAtMs: 100,
        },
        {
          target,
          path: "/Users/me/git/gocommon",
          name: "gocommon",
          host: "mbp.local",
          openedAtMs: 80,
        },
      ]),
    );
    useProject.setState({
      project: { root: "/Users/me/git/openidea_all", name: "openidea_all", trusted: true, isGit: false, settings: {} },
    });
    useRemote.setState({
      session: { target, root: "/Users/me/git/openidea_all", host: "mbp.local", os: "macos", commands: [] },
    });
    try {
      render(<RecentProjectsPopup />);
      act(() => showRecentProjectsPopup());
      await act(async () => {});
      const list = screen.getByRole("listbox", { name: "Recent projects" });
      const texts = within(list)
        .getAllByRole("option")
        .map((o) => o.textContent);
      expect(texts).toEqual([
        expect.stringContaining("gocommonSSHmbp.local:/Users/me/git/gocommon"),
        expect.stringContaining("openidea_all~/git/openidea_all"),
      ]);
    } finally {
      useRecentPopup.setState({ open: false });
      useRemote.setState({ session: null });
    }
  });

  it("differentiates SSH and P2P entries for the same project with transport tags and avatar kinds", async () => {
    recent = [];
    localStorage.setItem(
      "openidea.remote.recent",
      JSON.stringify([
        {
          target: { kind: "ssh", config: "workstation" },
          path: "/home/dev/git/openidea_all",
          name: "openidea_all",
          host: "dev@dev-workstation.local",
          openedAtMs: 200,
        },
        {
          target: { kind: "iroh", host: "abcd1234" },
          path: "/home/dev/git/openidea_all",
          name: "openidea_all",
          host: "dev-workstation",
          openedAtMs: 100,
        },
      ]),
    );
    await renderWelcome();
    const options = screen.getAllByRole("option");
    expect(options).toHaveLength(2);
    expect(options[0]!.querySelector('[data-remote-badge][data-remote-kind="ssh"]')).not.toBeNull();
    expect(within(options[0]!).getByText("SSH")).toBeTruthy();
    expect(options[1]!.querySelector('[data-remote-badge][data-remote-kind="iroh"]')).not.toBeNull();
    expect(within(options[1]!).getByText("P2P")).toBeTruthy();

    const search = screen.getByLabelText(FIELD);
    fireEvent.change(search, { target: { value: "p2p" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(within(screen.getAllByRole("option")[0]!).getByText("P2P")).toBeTruthy();
  });
});

describe("Welcome › navigation", () => {
  it("lists Plugins only when the plugins settings page is contributed, and embeds it", async () => {
    await renderWelcome();
    expect(screen.queryByRole("button", { name: "Plugins" })).toBeNull();
    const dispose = registerSettingsPage({ id: "plugins", title: "Plugins", component: () => <div>plugin page</div> });
    await act(async () => {});
    fireEvent.click(screen.getByRole("button", { name: "Plugins" }));
    expect(screen.getByText("plugin page")).toBeTruthy();
    act(() => dispose());
    expect(screen.queryByText("plugin page")).toBeNull();
    expect(screen.getByRole("heading", { name: "acme-api" })).toBeTruthy();
  });

  it("goes back to the projects with the page's button, Close, typing or moving in the list", async () => {
    await renderWelcome();
    const tool = screen.getByRole("button", { name: "Customize" });
    const field = screen.getByLabelText(FIELD);
    const shown = () => screen.queryByRole("heading", { name: "Customize" }) !== null;
    fireEvent.click(tool);
    expect(shown()).toBe(true);
    expect(tool).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(tool);
    expect(shown()).toBe(false);
    fireEvent.click(tool);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(shown()).toBe(false);
    expect(field).toHaveFocus();
    fireEvent.click(tool);
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(shown()).toBe(false);
    fireEvent.click(tool);
    fireEvent.change(field, { target: { value: "py" } });
    expect(shown()).toBe(false);
  });

  it("names its tools and pages in the chosen language", async () => {
    try {
      await renderWelcome();
      await act(() => setLocale("zh"));
      fireEvent.click(screen.getByRole("button", { name: "自定义" }));
      expect(screen.getByRole("heading", { name: "自定义" })).toBeVisible();
    } finally {
      await act(() => setLocale("en"));
    }
  });

  it("Customize writes the global settings keys", async () => {
    await renderWelcome();
    fireEvent.click(screen.getByRole("button", { name: "Customize" }));
    fireEvent.click(screen.getByRole("radio", { name: "Purple" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Sync with OS" }));
    await act(async () => {});
    expect(settingsSet).toHaveBeenCalledWith("global", "appearance.accent", '"#955ae0"');
    expect(settingsSet).toHaveBeenCalledWith("global", "appearance.syncWithOs", "true");
  });
});

describe("helpers", () => {
  it("derives the Customize view from partial settings", () => {
    expect(customizeView(null)).toMatchObject({
      theme: "light",
      syncWithOs: false,
      fontSize: 13,
      keymap: "intellij-macos",
    });
    expect(
      customizeView({
        appearance: { theme: "system", useCustomFont: true, uiFontSize: 15 },
        keymap: "vscode-macos",
      } as Settings),
    ).toMatchObject({ theme: "light", syncWithOs: true, fontSize: 15, keymap: "vscode-macos" });
    expect(customizeView({ appearance: { uiFontSize: 15 } } as Settings).fontSize).toBe(13);
  });
});
