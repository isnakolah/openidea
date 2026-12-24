import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerActions } from "@/platform/actions";
import { IpcError, type RemoteTarget } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { remoteRouting, useRemote } from "@/platform/remote";
import { fromIdea } from "../sample/setup";
import { NewFactoryOverlay } from "./NewFactory";
import {
  chooseLocation,
  closeNewProject,
  continueWish,
  createProject,
  keptWish,
  showNewProject,
  useNewProject,
} from "./newProject";
import { loadSetup, useSetup } from "./store";

const host = vi.hoisted(() => ({
  scaffoldTargetTaken: vi.fn(),
  scaffoldCreate: vi.fn(),
  factoryNewRepository: vi.fn(),
  logFrontend: vi.fn(async () => {}),
}));
const client = vi.hoisted(() => ({
  setup: vi.fn(),
  setupStart: vi.fn(),
  kinds: vi.fn(async () => [{ id: "game", title: "Game" }]),
  hosts: vi.fn(async () => []),
}));
const choosePath = vi.hoisted(() => vi.fn());
vi.mock("../client", () => ({ factoryClient: () => client }));
vi.mock("@/platform/choosePath", async (real) => ({ ...(await real<object>()), choosePath }));
vi.mock("@tauri-apps/api/core", async (real) => ({ ...(await real<object>()), Channel: class {} }));
vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  return { ...real, isTauri: () => true, commands: { ...real.commands, ...host } };
});

const ok = (data: unknown) => ({ status: "ok", data });
const refused = (kind: string, message: string) => ({ status: "error", error: { kind, message } });
const at = (root: string) => ({ root }) as ReturnType<typeof useProject.getState>["project"];

/** The folders with something in them, by path. */
let disk: Set<string>;
const openMade = vi.fn<(path: string, target: unknown) => Promise<void>>();
let offs: (() => void)[] = [];

const DIR = "/Users/noor/projects";
const IDEA = "A simple platformer in the style of the old ones";
const ROOT = `${DIR}/platformer-game`;

const fill = () => useNewProject.setState({ open: true, idea: IDEA, kind: "game", location: DIR });
const state = () => useNewProject.getState();

beforeEach(() => {
  localStorage.clear();
  disk = new Set();
  for (const f of [...Object.values(host), client.setup, client.setupStart, openMade, choosePath]) f.mockReset();
  host.logFrontend.mockResolvedValue(undefined);
  host.scaffoldTargetTaken.mockImplementation(async (dir: string, name: string) => ok(disk.has(`${dir}/${name}`)));
  host.scaffoldCreate.mockImplementation(async (r: { location: string; name: string }) =>
    ok(`${r.location}/${r.name}`),
  );
  host.factoryNewRepository.mockImplementation(async (root: string) => {
    disk.add(root);
    return ok(null);
  });
  openMade.mockImplementation(async (root) => useProject.setState({ project: at(root) }));
  client.setupStart.mockResolvedValue(fromIdea());
  useNewProject.setState(useNewProject.getInitialState(), true);
  useSetup.setState(useSetup.getInitialState(), true);
  useProject.setState({ project: null, settings: null });
  useRemote.setState({ session: null, lost: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
  offs = [
    registerActions([
      {
        id: "file.openMadeProject",
        title: "Open",
        hidden: true,
        run: ({ arg }) => openMade((arg as { path: string }).path, (arg as { target: unknown }).target),
      },
    ]),
    // As the feature does it.
    useProject.subscribe((s, before) => {
      if (s.project && s.project.root !== before.project?.root) void continueWish();
    }),
  ];
});
afterEach(() => {
  offs.forEach((off) => off());
  vi.restoreAllMocks();
});

describe("creating the project", () => {
  it("goes from the folder to the Lead in a window without a project", async () => {
    fill();
    await createProject();
    expect(host.scaffoldCreate.mock.calls[0]![0]).toMatchObject({ location: DIR, name: "platformer-game", git: false });
    expect(host.factoryNewRepository).toHaveBeenCalledExactlyOnceWith(ROOT);
    expect(openMade).toHaveBeenCalledExactlyOnceWith(ROOT, null);
    expect(client.setupStart).toHaveBeenCalledExactlyOnceWith({ idea: IDEA, kind: "game", sources: null, host: null });
    const order = [host.scaffoldCreate, host.factoryNewRepository, openMade, client.setupStart];
    const turns = order.map((f) => f.mock.invocationCallOrder[0]!);
    expect(turns).toEqual(turns.toSorted((a, b) => a - b));
    expect(state()).toMatchObject({ open: true, busy: null, failed: null, problem: null });
    expect(keptWish()).toBeNull();
  });

  it("leaves the sentence to the new window when the project opens in one", async () => {
    useProject.setState({ project: at("/dev/orders") });
    openMade.mockResolvedValue(undefined);
    fill();
    await createProject();
    expect(client.setupStart).not.toHaveBeenCalled();
    expect(state().open).toBe(false);
    expect(keptWish()).toMatchObject({ idea: IDEA, kind: "game", root: ROOT });
  });

  it("refuses a typed name whose folder is there and not empty", async () => {
    disk.add(`${DIR}/fox`);
    fill();
    useNewProject.setState({ name: "fox" });
    await createProject();
    expect(state()).toMatchObject({ busy: null, failed: null, made: null, problem: { field: "name" } });
    expect(host.scaffoldCreate).not.toHaveBeenCalled();
  });

  it("numbers a name of its own when the folder is there", async () => {
    disk.add(ROOT).add(`${ROOT}-2`);
    fill();
    await createProject();
    expect(openMade).toHaveBeenCalledWith(`${ROOT}-3`, null);
  });

  it("says where nothing can be written, and tries again elsewhere", async () => {
    host.scaffoldCreate.mockResolvedValueOnce(refused("permissionDenied", "Permission denied (os error 13)"));
    fill();
    await createProject();
    expect(state().problem).toEqual({
      text: `OpenIDEA may not write in ${DIR}. Choose another folder.`,
      field: "location",
    });
    useNewProject.setState({ location: "/Volumes/work" });
    await createProject();
    expect(openMade).toHaveBeenCalledWith("/Volumes/work/platformer-game", null);
  });

  it("goes on after Git was installed", async () => {
    host.factoryNewRepository.mockResolvedValueOnce(
      refused("unavailable", "git executable not found; install git and make sure it is on PATH"),
    );
    fill();
    await createProject();
    expect(state()).toMatchObject({ open: true, busy: null, failed: "repository", made: { root: ROOT } });
    expect(state().problem!.text).toBe(
      "The folder platformer-game is made, but Git is not installed. Install Git, then try again.",
    );
    // Another sentence doesn't make another folder.
    useNewProject.setState({ idea: "A racing game" });
    await createProject();
    expect(openMade).toHaveBeenCalledExactlyOnceWith(ROOT, null);
    expect(client.setupStart.mock.calls[0]![0]).toMatchObject({ idea: "A racing game" });
  });

  it("opens what is made already, without making it again", async () => {
    openMade.mockRejectedValueOnce(new Error("watcher: too many open files"));
    fill();
    await createProject();
    expect(state()).toMatchObject({ failed: "open", busy: null });
    expect(state().problem!.text).toBe("The folder platformer-game is made, but it could not be opened. Try again.");
    await createProject();
    expect(host.scaffoldCreate).toHaveBeenCalledTimes(1);
    expect(openMade).toHaveBeenCalledTimes(2);
    expect(client.setupStart).toHaveBeenCalledTimes(1);
  });

  it("stays when the person does not choose a window", async () => {
    useProject.setState({ project: at("/dev/orders") });
    openMade.mockRejectedValueOnce(new IpcError({ kind: "cancelled", message: "Project opening cancelled" }));
    fill();
    await createProject();
    expect(state().problem!.text).toMatch(/is not open yet/);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("asks the Lead again in the open project", async () => {
    client.setupStart.mockRejectedValueOnce(new Error("io: broken pipe"));
    fill();
    await createProject();
    expect(state()).toMatchObject({ open: true, failed: "start", busy: null });
    expect(state().problem!.text).toBe("The project is open, but the Lead could not start. Try again.");
    await createProject();
    expect(host.scaffoldCreate).toHaveBeenCalledTimes(1);
    expect(openMade).toHaveBeenCalledTimes(1);
    expect(state()).toMatchObject({ failed: null, problem: null, busy: null });
    expect(keptWish()).toBeNull();
  });

  it("does not open a project after Cancel, and goes on with its folder the next time", async () => {
    host.factoryNewRepository.mockImplementationOnce(async (root: string) => {
      closeNewProject();
      disk.add(root);
      return ok(null);
    });
    fill();
    await createProject();
    expect(openMade).not.toHaveBeenCalled();
    showNewProject();
    expect(state()).toMatchObject({ idea: IDEA, location: DIR, name: null });
    await createProject();
    expect(host.scaffoldCreate).toHaveBeenCalledTimes(1);
    expect(openMade).toHaveBeenCalledWith(ROOT, null);
  });
});

describe("in a window on a server", () => {
  const target = { kind: "ssh", config: "build" } as const;
  const HERE = "/srv/projects";
  const MADE = `${HERE}/platformer-game`;
  const connect = (root: string, on: RemoteTarget = target) =>
    useRemote.setState({
      session: { target: on, root, host: "build.example.test", os: "linux", commands: [] },
      lost: null,
    });
  /** What connecting to the folder does: the session first, then the project. */
  const arrive = (root: string) => {
    connect(root);
    useProject.setState({ project: at(root) });
  };
  const begin = () => {
    showNewProject();
    useNewProject.setState({ idea: IDEA, kind: "game" });
  };
  beforeEach(() => arrive(`${HERE}/orders`));

  it("runs every step there", () => {
    const served = new Set([
      "scaffold_target_taken",
      "scaffold_create",
      "factory_new_repository",
      "factory_setup_start",
    ]);
    for (const command of served) expect(remoteRouting(command, {}, served)).toBe("remote");
  });

  it("takes the four steps beside the open project, and the Lead starts by itself in this window", async () => {
    openMade.mockImplementation(async (root) => arrive(root));
    begin();
    expect(state().location).toBe(HERE);
    await createProject();
    expect(host.scaffoldCreate.mock.calls[0]![0]).toMatchObject({ location: HERE, name: "platformer-game" });
    expect(host.factoryNewRepository).toHaveBeenCalledExactlyOnceWith(MADE);
    expect(openMade).toHaveBeenCalledExactlyOnceWith(MADE, target);
    expect(client.setupStart).toHaveBeenCalledExactlyOnceWith({ idea: IDEA, kind: "game", sources: null, host: null });
    expect(keptWish()).toBeNull();
  });

  it("starts by itself in the window or tab that opens for it, and not for the same path elsewhere", async () => {
    openMade.mockResolvedValue(undefined);
    begin();
    await createProject();
    expect(state().open).toBe(false);
    expect(client.setupStart).not.toHaveBeenCalled();
    // This computer has a folder of that path too.
    useRemote.setState({ session: null });
    await act(async () => useProject.setState({ project: at(MADE) }));
    expect(client.setupStart).not.toHaveBeenCalled();
    await act(async () => useProject.setState({ project: null }));
    await act(async () => arrive(MADE));
    expect(client.setupStart).toHaveBeenCalledExactlyOnceWith({ idea: IDEA, kind: "game", sources: null, host: null });
    expect(keptWish()).toBeNull();
  });

  it("opens the folder on its server again when that cost the window the connection", async () => {
    openMade.mockImplementationOnce(async () => {
      useRemote.setState({ session: null });
      throw new Error("ssh: broken pipe");
    });
    begin();
    await createProject();
    expect(state()).toMatchObject({ failed: "open", busy: null });
    openMade.mockImplementation(async (root) => arrive(root));
    await createProject();
    expect(host.scaffoldCreate).toHaveBeenCalledTimes(1);
    expect(host.factoryNewRepository).toHaveBeenCalledTimes(1);
    expect(openMade).toHaveBeenLastCalledWith(MADE, target);
    expect(client.setupStart).toHaveBeenCalledTimes(1);
    expect(state()).toMatchObject({ busy: null, failed: null });
  });

  it("leaves the repository to the start from a window whose project is not trusted", async () => {
    host.factoryNewRepository.mockResolvedValueOnce(
      refused("unavailable", "Project is in Restricted Mode. Trust the project to enable execution."),
    );
    begin();
    await createProject();
    expect(openMade).toHaveBeenCalledTimes(1);
    expect(state()).toMatchObject({ failed: null, problem: null });
  });

  it("leaves the repository to the start on a server from before the command, and says when it is out of reach", async () => {
    host.factoryNewRepository.mockResolvedValueOnce(
      refused("protocol", "command factory_new_repository is not available remotely"),
    );
    openMade.mockImplementationOnce(async () => {
      useRemote.setState({ lost: "build.example.test" });
      throw new Error("closed");
    });
    begin();
    await createProject();
    expect(state().problem!.text).toBe(
      "The folder platformer-game is made, but the connection to build.example.test was lost. Try again when it is back.",
    );
  });

  it("makes nothing in a dev container, which holds one project", async () => {
    connect("/workspaces/orders", { kind: "devContainer", folder: "/dev/orders", config: "" });
    begin();
    await createProject();
    expect(state().problem!.text).toMatch(/holds one project/);
    expect(host.scaffoldCreate).not.toHaveBeenCalled();
  });

  it("shows the server in the path and asks for no other machine", async () => {
    client.hosts.mockResolvedValueOnce([{ kind: "server", name: "atlas" }] as never);
    begin();
    render(<NewFactoryOverlay />);
    await act(async () => {});
    expect(document.querySelector(`[data-tooltip="build.example.test:${MADE}"]`)).not.toBeNull();
    expect(screen.queryByText("Where should it run?")).toBeNull();
  });

  it("keeps a parent folder for each server", () => {
    chooseLocation("/srv/games");
    useRemote.setState({ session: null });
    useProject.setState({ project: null });
    showNewProject();
    expect(state().location).not.toBe("/srv/games");
    connect("/srv/projects/orders");
    showNewProject();
    expect(state().location).toBe("/srv/games");
  });
});

describe("the dialog", () => {
  const show = async () => {
    await act(async () => showNewProject());
    render(<NewFactoryOverlay />);
    await act(async () => {});
    return screen.getByRole<HTMLTextAreaElement>("textbox", { name: "What do you want built?" });
  };
  const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
  const whole = () => document.querySelector("[data-tooltip^='/']")?.getAttribute("data-tooltip");
  const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });

  beforeEach(() => localStorage.setItem("openidea.factory.location", DIR));

  it("begins with Create, also when the host was asked for a setup without a project", async () => {
    client.setup.mockRejectedValue(new Error("no project is open in this window"));
    await loadSetup();
    const idea = await show();
    expect(document.activeElement).toBe(idea);
    expect(button("Create").disabled).toBe(true);
    expect(screen.queryByText(/no project is open/)).toBeNull();
    type(idea, IDEA);
    expect(button("Create").disabled).toBe(false);
  });

  it("names the folder while the person types, and numbers it", async () => {
    disk.add(`${DIR}/platformer`);
    const idea = await show();
    type(idea, "A simple platformer");
    expect(whole()).toBe(`${DIR}/platformer`);
    await waitFor(() => expect(whole()).toBe(`${DIR}/platformer-2`));
    type(idea, "A chess trainer");
    expect(whole()).toBe(`${DIR}/chess-trainer`);
  });

  it("keeps a typed name, gives up a change on Escape and says when it is taken", async () => {
    disk.add(`${DIR}/orders`);
    const idea = await show();
    type(idea, IDEA);
    fireEvent.click(button("Rename"));
    const name = screen.getByRole("textbox", { name: "Folder name" });
    expect(document.activeElement).toBe(name);
    type(name, "nope");
    fireEvent.keyDown(name, { key: "Escape" });
    expect(state()).toMatchObject({ open: true, name: null });
    expect(document.activeElement).toBe(button("Rename"));
    fireEvent.click(button("Rename"));
    type(screen.getByRole("textbox", { name: "Folder name" }), "orders");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/orders is already there/));
    type(idea, "Something else entirely about cats");
    expect(state().name).toBe("orders");
  });

  it("remembers the parent folder", async () => {
    choosePath.mockResolvedValue("/Volumes/work");
    await show();
    await act(async () => fireEvent.click(button("Choose Folder…")));
    expect(whole()).toMatch(/^\/Volumes\/work\//);
    act(closeNewProject);
    act(showNewProject);
    expect(state().location).toBe("/Volumes/work");
  });

  it("creates on Enter in the name, once", async () => {
    let done = () => {};
    host.scaffoldCreate.mockImplementation(() => new Promise((r) => (done = () => r(ok(ROOT)))));
    const idea = await show();
    type(idea, IDEA);
    fireEvent.keyDown(idea, { key: "Enter" });
    expect(state().busy).toBeNull();
    fireEvent.click(button("Rename"));
    await act(async () => fireEvent.keyDown(screen.getByRole("textbox", { name: "Folder name" }), { key: "Enter" }));
    expect(button("Creating…").getAttribute("aria-busy")).toBe("true");
    await act(async () => fireEvent.click(button("Creating…")));
    expect(host.scaffoldCreate).toHaveBeenCalledTimes(1);
    await act(async () => done());
    await waitFor(() => expect(client.setupStart).toHaveBeenCalledTimes(1));
  });

  it("creates on the primary Enter in the text", async () => {
    const idea = await show();
    type(idea, IDEA);
    await act(async () => fireEvent.keyDown(idea, { key: "Enter", ctrlKey: true }));
    await waitFor(() => expect(client.setupStart).toHaveBeenCalledTimes(1));
  });

  it("says a reason that was written for a person", async () => {
    client.setupStart.mockRejectedValueOnce(new Error("This project already has a factory"));
    type(await show(), IDEA);
    await act(async () => fireEvent.click(button("Create")));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "The project is open, but the Lead could not start: This project already has a factory. Try again.",
      ),
    );
    // There is nothing left to choose about the folder.
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
  });

  it("shows what failed over a Try Again that goes on", async () => {
    host.factoryNewRepository.mockResolvedValueOnce(refused("internal", "git commit: fatal"));
    type(await show(), IDEA);
    await act(async () => fireEvent.click(button("Create")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/could not become a Git repository/));
    expect(screen.queryByText(/fatal/)).toBeNull();
    await act(async () => fireEvent.click(button("Try Again")));
    await waitFor(() => expect(client.setupStart).toHaveBeenCalledTimes(1));
    expect(host.scaffoldCreate).toHaveBeenCalledTimes(2);
  });
});
