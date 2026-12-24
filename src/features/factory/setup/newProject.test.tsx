import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerActions } from "@/platform/actions";
import { useDialogWindow } from "@/workbench/dialogWindow";
import { MessagesHost } from "@/workbench/messages";
import { PaneDialog } from "@/workbench/newProject/holders";
import { forgetPlace, setPlace, usePlace } from "@/workbench/newProject/place";
import { IpcError, type RemoteTarget } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { remoteRouting, useRemote } from "@/platform/remote";
import { fromIdea } from "../sample/setup";
import { FactoryPane, NewFactoryOverlay } from "./NewFactory";
import {
  beginNewProject,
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
const relay = vi.hoisted(() => ({ openInParent: vi.fn(), resumeInParent: vi.fn() }));
vi.mock("./openInParent", () => relay);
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
/** What opened New Project, and on what. */
const newProject = vi.fn<(arg: unknown) => void>();

const DIR = "/Users/noor/projects";
const IDEA = "A simple platformer in the style of the old ones";
const ROOT = `${DIR}/platformer-game`;

const fill = () => useNewProject.setState({ open: true, idea: IDEA, kind: "game", location: DIR });
const state = () => useNewProject.getState();
const show = vi.fn();
const close = vi.fn();
/** The form as New Project holds it, and the dialog that goes on once the project is open. */
const Window = ({ text }: { text?: string }) => (
  <>
    <Hosted text={text} />
    <NewFactoryOverlay />
    <MessagesHost />
  </>
);
function Hosted({ text }: { text?: string }) {
  const [open, setOpen] = useState(true);
  const shut = () => {
    close();
    setOpen(false);
  };
  return open ? (
    <PaneDialog onClose={shut} onShow={show} text={text}>
      <FactoryPane />
    </PaneDialog>
  ) : null;
}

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
  newProject.mockReset();
  relay.openInParent.mockReset();
  relay.resumeInParent.mockReset();
  forgetPlace();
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
      { id: "file.newProject", title: "New Project…", run: ({ arg }) => newProject(arg) },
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
    beginNewProject();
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
    beginNewProject();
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
    client.hosts.mockResolvedValueOnce([{ kind: "server", name: "forge" }] as never);
    render(<Window />);
    await act(async () => useNewProject.setState({ idea: IDEA, kind: "game" }));
    expect(screen.getByText(`An empty folder is made in build.example.test:${MADE}`)).toBeTruthy();
    expect(screen.queryByText("Runs on:")).toBeNull();
  });

  it("keeps a parent folder for each server", () => {
    chooseLocation("/srv/games");
    useRemote.setState({ session: null });
    useProject.setState({ project: null });
    beginNewProject();
    expect(state().location).not.toBe("/srv/games");
    connect("/srv/projects/orders");
    beginNewProject();
    expect(state().location).toBe("/srv/games");
  });
});

describe("the form", () => {
  const open = async (text?: string) => {
    render(<Window text={text} />);
    await act(async () => {});
    return screen.getByRole<HTMLTextAreaElement>("textbox", { name: "What do you want built?" });
  };
  const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
  const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
  const name = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Name:" });
  const location = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Location:" });

  beforeEach(() => {
    localStorage.setItem("openidea.factory.location", DIR);
    show.mockReset();
    close.mockReset();
  });

  it("begins with Continue, also when the host was asked for a setup without a project", async () => {
    client.setup.mockRejectedValue(new Error("no project is open in this window"));
    await loadSetup();
    const idea = await open();
    expect(document.activeElement).toBe(idea);
    expect(button("Continue").disabled).toBe(true);
    expect(screen.queryByText(/no project is open/)).toBeNull();
    type(idea, IDEA);
    expect(button("Continue").disabled).toBe(false);
  });

  it("names the folder while the person types, and numbers it", async () => {
    disk.add(`${DIR}/platformer`);
    const idea = await open();
    type(idea, "A simple platformer");
    expect(name().value).toBe("platformer");
    await waitFor(() => expect(name().value).toBe("platformer-2"));
    expect(screen.getByText(`An empty folder is made in ${DIR}/platformer-2`)).toBeTruthy();
    type(idea, "A chess trainer");
    expect(name().value).toBe("chess-trainer");
  });

  it("keeps a typed name, gives up a change on Escape and says when it is taken", async () => {
    disk.add(`${DIR}/orders`);
    const idea = await open();
    type(idea, IDEA);
    act(() => name().focus());
    type(name(), "nope");
    fireEvent.keyDown(name(), { key: "Escape" });
    expect(state()).toMatchObject({ open: true, name: null });
    expect(close).not.toHaveBeenCalled();
    type(name(), "orders");
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/orders is already there/));
    expect(name().getAttribute("aria-invalid")).toBe("true");
    type(idea, "Something else entirely about cats");
    expect(state().name).toBe("orders");
    // Left empty, it follows the sentence again.
    type(name(), "");
    fireEvent.blur(name());
    expect(state().name).toBeNull();
  });

  it("remembers the parent folder", async () => {
    choosePath.mockResolvedValue("/Volumes/work");
    await open();
    await act(async () => fireEvent.click(button("Browse…")));
    expect(location().value).toBe("/Volumes/work");
    act(closeNewProject);
    act(() => beginNewProject());
    expect(state().location).toBe("/Volumes/work");
  });

  it("shares name and location with the other kinds", async () => {
    setPlace({ location: "/Volumes/other", name: "fox" });
    await open();
    expect([name().value, location().value]).toEqual(["fox", "/Volumes/other"]);
    type(location(), "/Volumes/third");
    expect(usePlace.getState().location).toBe("/Volumes/third");
    act(() => setPlace({ name: "owl" }));
    expect(name().value).toBe("owl");
  });

  it("creates on Enter in the name, once", async () => {
    let done = () => {};
    host.scaffoldCreate.mockImplementation(() => new Promise((r) => (done = () => r(ok(ROOT)))));
    const idea = await open();
    type(idea, IDEA);
    fireEvent.keyDown(idea, { key: "Enter" });
    expect(state().busy).toBeNull();
    await act(async () => fireEvent.submit(name().form!));
    expect(button("Creating…").getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("Making the folder…")).toBeTruthy();
    await act(async () => fireEvent.click(button("Creating…")));
    await act(async () => fireEvent.submit(name().form!));
    expect(host.scaffoldCreate).toHaveBeenCalledTimes(1);
    await act(async () => done());
    await waitFor(() => expect(client.setupStart).toHaveBeenCalledTimes(1));
  });

  it("creates on the primary Enter in the text", async () => {
    const idea = await open();
    type(idea, IDEA);
    await act(async () => fireEvent.keyDown(idea, { key: "Enter", ctrlKey: true }));
    await waitFor(() => expect(client.setupStart).toHaveBeenCalledTimes(1));
  });

  it("gives way to a dialog of its own once the project is open, which says a reason written for a person", async () => {
    client.setupStart.mockRejectedValueOnce(new Error("This project already has a factory"));
    type(await open(), IDEA);
    await act(async () => fireEvent.click(button("Continue")));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "The project is open, but the Lead could not start: This project already has a factory. Try again.",
      ),
    );
    expect(close).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    // There is nothing left to choose about the folder.
    expect(screen.queryByRole("textbox", { name: "Name:" })).toBeNull();
    await act(async () => fireEvent.click(button("Try Again")));
    await waitFor(() => expect(client.setupStart).toHaveBeenCalledTimes(2));
  });

  it("shows what failed over a Try Again that goes on", async () => {
    host.factoryNewRepository.mockResolvedValueOnce(refused("internal", "git commit: fatal"));
    type(await open(), IDEA);
    await act(async () => fireEvent.click(button("Continue")));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/could not become a Git repository/));
    expect(screen.queryByText(/fatal/)).toBeNull();
    await act(async () => fireEvent.click(button("Try Again")));
    await waitFor(() => expect(client.setupStart).toHaveBeenCalledTimes(1));
    expect(host.scaffoldCreate).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["folder", host.scaffoldCreate],
    ["repository", host.factoryNewRepository],
    ["open", openMade],
  ] as const)("says that the %s step is at work, and offers Try Again when it did not work", async (step, call) => {
    let fail = () => {};
    call.mockImplementationOnce(() => new Promise((_, no) => (fail = () => no(new Error("broken")))) as never);
    type(await open(), IDEA);
    await act(async () => fireEvent.click(button("Continue")));
    await waitFor(() => expect(state().busy).toBe(step));
    const doing = {
      folder: "Making the folder…",
      repository: "Making the Git repository…",
      open: "Opening the project…",
    };
    expect(screen.getByText(doing[step])).toBeTruthy();
    await act(async () => fail());
    expect(screen.getByRole("alert").textContent).toMatch(/try again|choose another folder/i);
    await act(async () => fireEvent.click(button("Try Again")));
    await waitFor(() => expect(client.setupStart).toHaveBeenCalledTimes(1));
  });

  it("starts with the sentence typed elsewhere and follows it", async () => {
    const { rerender } = render(<Window text="A chess trainer" />);
    await act(async () => {});
    expect(state()).toMatchObject({ idea: "A chess trainer", hosted: true });
    rerender(<Window text="A chess trainer for children" />);
    await act(async () => {});
    expect(state().idea).toBe("A chess trainer for children");
  });

  it("goes to the remote kind for a server, and keeps the sentence", async () => {
    client.hosts.mockResolvedValueOnce([{ kind: "server", name: "forge" }] as never);
    type(await open(), IDEA);
    fireEvent.click(screen.getByRole("radio", { name: "forge" }));
    fireEvent.click(button("Connect…"));
    expect(show).toHaveBeenCalledExactlyOnceWith("remote.ssh");
    expect(keptWish()).toMatchObject({ idea: IDEA, root: null });
  });

  it("asks before Escape loses a sentence, and not when nothing was typed", async () => {
    const first = render(<Window />);
    await act(async () => {});
    fireEvent.keyDown(first.getByRole("textbox", { name: "What do you want built?" }), { key: "Escape" });
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    first.unmount();
    close.mockReset();
    act(() => useNewProject.setState(useNewProject.getInitialState(), true));
    const again = render(<Window />);
    await act(async () => {});
    const field = again.getByRole("textbox", { name: "What do you want built?" });
    type(field, IDEA);
    fireEvent.keyDown(field, { key: "Escape" });
    await act(async () => {});
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByText("Close New Project?")).toBeTruthy();
    await act(async () => fireEvent.click(button("Close")));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  });
});

describe("the questions", () => {
  const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
  const ask = async () => {
    client.setup.mockResolvedValue(fromIdea());
    useProject.setState({ project: at(ROOT) });
    await loadSetup();
    render(<NewFactoryOverlay />);
    await act(async () => showNewProject());
  };

  it("shows them again for the project of this window, instead of a new form", async () => {
    await ask();
    expect(newProject).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: /questions? from the Lead/ })).toBeTruthy();
    expect(screen.getByRole("region", { name: "What the factory will assume" })).toBeTruthy();
    expect(
      screen.getByText("Next is one review of the whole plan. Nothing is written until you accept it."),
    ).toBeTruthy();
    expect(button("Review and start").disabled).toBe(false);
  });

  it("goes back to the sentence, and asks the Lead again for another one", async () => {
    await ask();
    fireEvent.click(button("Back"));
    const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "What do you want built?" });
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe(fromIdea().idea);
    expect(button("Ask the Lead Again").disabled).toBe(true);
    fireEvent.change(field, { target: { value: "A racing game" } });
    await act(async () => fireEvent.click(button("Ask the Lead Again")));
    expect(client.setupStart.mock.calls[0]![0]).toMatchObject({ idea: "A racing game" });
    expect(button("Review and start")).toBeTruthy();
  });

  it("opens New Project on the factory for a new sentence", () => {
    showNewProject("A chess trainer");
    expect(newProject).toHaveBeenCalledExactlyOnceWith({ kind: "factory", text: "A chess trainer" });
  });
});

describe("in the New Project window", () => {
  beforeEach(() => useDialogWindow.setState({ parent: "main" }));
  afterEach(() => useDialogWindow.setState({ parent: null }));

  it("leaves the opening to the project window, with the sentence, and is done", async () => {
    relay.openInParent.mockResolvedValue(undefined);
    fill();
    await createProject();
    expect(openMade).not.toHaveBeenCalled();
    expect(relay.openInParent).toHaveBeenCalledExactlyOnceWith(
      "main",
      expect.objectContaining({ idea: IDEA, kind: "game", root: ROOT }),
    );
    expect(state()).toMatchObject({ open: false, busy: null });
  });

  it("shows what went wrong there, and tries only that again", async () => {
    relay.openInParent.mockRejectedValueOnce(new Error("watcher: too many open files"));
    relay.openInParent.mockResolvedValue(undefined);
    fill();
    await createProject();
    expect(state()).toMatchObject({ failed: "open", busy: null });
    await createProject();
    expect(host.scaffoldCreate).toHaveBeenCalledTimes(1);
    expect(relay.openInParent).toHaveBeenCalledTimes(2);
  });

  it("leaves the start to the project window that has the project open already", () => {
    const made = { location: DIR, name: "platformer-game", typed: false, target: null };
    useProject.setState({ project: at(ROOT) });
    localStorage.setItem("openidea.factory.wish", JSON.stringify({ idea: IDEA, kind: null, root: ROOT, made }));
    beginNewProject();
    expect(relay.resumeInParent).toHaveBeenCalledExactlyOnceWith("main", expect.objectContaining({ root: ROOT }));
    expect(state().open).toBe(false);
  });
});
