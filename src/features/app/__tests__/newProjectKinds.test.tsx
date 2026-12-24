/** New Project as one window over the contributed kinds and the templates, and what it is asked to open on. */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GeneratorInfo } from "@/bindings";
import { executeAction, registerActions } from "@/platform/actions";
import { registerProjectKind, requestedKind, useGenerators, useProjectKinds } from "@/workbench/contributions";
import { MessagesHost } from "@/workbench/messages";
import { PaneForm, PlaceFields, usePaneFrame, usePaneHost } from "@/workbench/newProject/Pane";
import { setPlace, usePlace } from "@/workbench/newProject/place";
import { NewProjectDialog, NewProjectOverlay } from "../NewProject";
import { leaveRequest, takeRequest } from "../newProjectRequest";
import { projectActions } from "../projectActions";

const mocks = vi.hoisted(() => ({ tauri: false, openWindow: vi.fn(), emitTo: vi.fn(async () => {}) }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({ label: "main", listen: async () => () => {} }),
}));
vi.mock("@tauri-apps/api/event", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/event")>()),
  emitTo: mocks.emitTo,
}));
vi.mock("@/platform/ipc", async (original) => {
  const actual = await original<typeof import("@/platform/ipc")>();
  const ok = async (data: unknown) => ({ status: "ok", data });
  return {
    ...actual,
    isTauri: () => mocks.tauri,
    commands: {
      ...actual.commands,
      scaffoldRequirements: () => ok([]),
      scaffoldFreeName: () => ok("untitled"),
      scaffoldTargetTaken: () => ok(false),
      windowOpenNewProject: mocks.openWindow,
      xcodeAppIcon: async () => null,
    },
  };
});

const template = (id: string, name: string): GeneratorInfo => ({
  id,
  name,
  group: name,
  icon: "folder",
  order: 0,
  description: `About ${name}.`,
  platforms: [],
  section: "",
  namePattern: null,
  git: true,
  fields: [],
  directory: null,
  dynamic: false,
});

let mounted: string[] = [];
let busy = false;
function kindOf(id: string) {
  return function Kind() {
    const { text, show } = usePaneHost();
    const place = usePlace();
    const [typed, setTyped] = useState("");
    useEffect(() => void mounted.push(id), []);
    usePaneFrame({
      buttons: [
        { label: "Cancel", role: "cancel" },
        { label: `Go ${id}`, role: "default", onClick: () => show("other") },
      ],
      note: `Note of ${id}`,
      unsaved: typed !== "",
      busy,
    });
    return (
      <PaneForm title={id}>
        <textarea
          data-autofocus
          aria-label={`Text of ${id}`}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <output>{text}</output>
        <PlaceFields
          name={place.name ?? "own"}
          typed={place.name !== null}
          onName={(name) => setPlace({ name })}
          location={place.location ?? "/own"}
          onLocation={(location) => setPlace({ location })}
        />
      </PaneForm>
    );
  };
}
const visible = (name: string) => screen.getByRole("heading", { name });
const chosen = () => screen.getAllByRole("option", { selected: true }).map((o) => o.textContent);

let offs: (() => void)[] = [];
beforeEach(() => {
  mounted = [];
  busy = false;
  mocks.tauri = false;
  mocks.openWindow.mockResolvedValue({ status: "ok", data: null });
  localStorage.clear();
  localStorage.setItem("openidea.newProject.location", "/work");
  useGenerators.setState({
    list: [template("empty", "Empty Project"), template("vite", "Vite")],
    error: null,
    preset: true,
  });
  offs = [
    registerProjectKind({
      id: "factory",
      group: "Software Factory",
      label: "Factory Project",
      icon: "hot-reload",
      order: 1,
      keywords: ["game"],
      component: kindOf("factory"),
    }),
    registerProjectKind({
      id: "repository.url",
      group: "Repository",
      label: "Repository URL",
      icon: "branch",
      order: 2,
      component: kindOf("repository.url"),
    }),
    registerProjectKind({
      id: "other",
      group: "Remote",
      label: "Other",
      icon: "remote",
      order: 3,
      component: kindOf("other"),
    }),
    registerProjectKind({
      id: "absent",
      group: "Remote",
      label: "Absent",
      icon: "remote",
      order: 4,
      offered: () => false,
      component: kindOf("absent"),
    }),
    registerActions(projectActions().filter((a) => a.id === "file.newProject")),
  ];
});
afterEach(() => {
  offs.forEach((off) => off());
  useGenerators.setState({ list: [], error: null, preset: false });
  mocks.openWindow.mockReset();
  mocks.emitTo.mockClear();
});

describe("New Project", () => {
  it("lists the kinds before the templates and begins with the factory, its text field focused", () => {
    render(<NewProjectDialog onClose={() => {}} />);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Factory Project",
      "Repository URL",
      "Other",
      "Empty Project",
      "Vite",
    ]);
    expect(chosen()).toEqual(["Factory Project"]);
    expect(screen.getByText("Note of factory")).toBeInTheDocument();
    expect(screen.getByLabelText("Text of factory")).toHaveFocus();
  });

  it("begins with the empty project where no factory is there", () => {
    offs[0]!();
    render(<NewProjectDialog onClose={() => {}} />);
    expect(chosen()).toEqual(["Empty Project"]);
    expect(screen.getByLabelText("Name:")).toHaveFocus();
  });

  it("finds a kind by its words", () => {
    render(<NewProjectDialog onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Search generators"), { target: { value: "game" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Factory Project"]);
    fireEvent.change(screen.getByLabelText("Search generators"), { target: { value: "zzz" } });
    expect(screen.getByText("Nothing matches the search")).toBeInTheDocument();
  });

  it("keeps name, location and what was typed when another kind is looked at", async () => {
    render(<NewProjectDialog onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Text of factory"), { target: { value: "A chess trainer" } });
    fireEvent.change(screen.getByLabelText("Name:"), { target: { value: "chess" } });
    fireEvent.change(screen.getByLabelText("Location:"), { target: { value: "/games" } });
    fireEvent.click(screen.getByRole("option", { name: "Vite" }));
    expect(visible("Vite")).toBeInTheDocument();
    const path = await screen.findByText("Project will be created in: /games/chess");
    expect(path).toBeVisible();
    fireEvent.click(screen.getByRole("option", { name: "Factory Project" }));
    expect(screen.getByLabelText("Text of factory")).toHaveValue("A chess trainer");
    expect(mounted).toEqual(["factory"]);
  });

  it("forgets them when it is closed", () => {
    const { unmount } = render(<NewProjectDialog onClose={() => {}} />);
    act(() => setPlace({ name: "chess", location: "/games" }));
    unmount();
    expect(usePlace.getState()).toMatchObject({ name: null, location: null });
  });

  it("goes through the list with the arrow keys, from the search too", () => {
    render(<NewProjectDialog onClose={() => {}} />);
    const search = screen.getByLabelText("Search generators");
    fireEvent.keyDown(search, { key: "ArrowDown" });
    const first = screen.getByRole("option", { name: "Factory Project" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(chosen()).toEqual(["Repository URL"]);
    expect(screen.getByRole("option", { name: "Repository URL" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(chosen()).toEqual(["Vite"]);
    // One stop for Tab.
    expect(screen.getAllByRole("option").filter((o) => o.tabIndex === 0)).toHaveLength(1);
  });

  it("lets nothing else be chosen while work is under way", () => {
    busy = true;
    render(<NewProjectDialog onClose={() => {}} />);
    fireEvent.click(screen.getByRole("option", { name: "Vite" }));
    expect(chosen()).toEqual(["Factory Project"]);
    expect(screen.getByRole("option", { name: "Vite" })).toBeDisabled();
  });

  it("asks on Escape when something typed in any kind would be lost, and closes on Cancel", async () => {
    const close = vi.fn();
    render(
      <>
        <NewProjectDialog onClose={close} />
        <MessagesHost />
      </>,
    );
    fireEvent.change(screen.getByLabelText("Text of factory"), { target: { value: "A chess trainer" } });
    fireEvent.click(screen.getByRole("option", { name: "Other" }));
    fireEvent.keyDown(screen.getByLabelText("Text of other"), { key: "Escape" });
    expect(await screen.findByText("What you entered here is not kept.")).toBeInTheDocument();
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Cancel" }).at(-1)!);
    await waitFor(() => expect(screen.queryByText("What you entered here is not kept.")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(close).toHaveBeenCalledOnce();
  });

  it("closes on Escape at once when nothing was typed", async () => {
    const close = vi.fn();
    render(<NewProjectDialog onClose={close} />);
    fireEvent.keyDown(screen.getByLabelText("Text of factory"), { key: "Escape" });
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
  });

  it("goes to another kind when a form asks for it", () => {
    render(<NewProjectDialog onClose={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Go factory" }));
    expect(chosen()).toEqual(["Other"]);
  });

  it("offers a module only the templates", () => {
    render(<NewProjectDialog moduleRoot="/work/orders" location="/work/orders" onClose={() => {}} />);
    expect(screen.getByRole("dialog", { name: "New Module" })).toBeInTheDocument();
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Empty Project", "Vite"]);
  });
});

describe("file.newProject", () => {
  const ask = (arg?: unknown) => act(async () => void (await executeAction("file.newProject", arg)));

  it("opens on a template, on a kind, and on what a typed text is", async () => {
    render(<NewProjectOverlay />);
    await ask({ generator: "vite" });
    expect(chosen()).toEqual(["Vite"]);
    await ask({ text: "https://example.test/orders/api.git" });
    expect(chosen()).toEqual(["Repository URL"]);
    expect(screen.getByText("https://example.test/orders/api.git")).toBeVisible();
    expect(screen.getByLabelText("Text of repository.url")).toHaveFocus();
    await ask({ text: "A page that lists open orders" });
    expect(chosen()).toEqual(["Factory Project"]);
    expect(screen.getByText("A page that lists open orders")).toBeVisible();
    await ask({ kind: "other" });
    expect(chosen()).toEqual(["Other"]);
    // Without an argument it only comes to the front.
    await ask();
    expect(chosen()).toEqual(["Other"]);
  });

  it("carries the request to the window of its own, to a new one and to one that is open", async () => {
    mocks.tauri = true;
    await ask({ generator: "vite", text: "  " });
    expect(mocks.openWindow).toHaveBeenCalledOnce();
    expect(mocks.emitTo).toHaveBeenCalledWith("new-project-main", "openidea://new-project/request", {
      generator: "vite",
    });
    expect(takeRequest("main")).toEqual({ generator: "vite" });
    expect(takeRequest("main")).toBeNull();
  });

  it("keeps the requests of two project windows apart", () => {
    leaveRequest("main", { kind: "other" });
    expect(takeRequest("project-2")).toBeNull();
    expect(takeRequest("main")).toEqual({ kind: "other" });
  });

  it("tells an address from a sentence", () => {
    const { kinds } = useProjectKinds.getState();
    const of = (text: string) => requestedKind({ text }, kinds);
    expect(of("git@example.test:orders/api.git")).toBe("repository.url");
    expect(of("ssh://git@example.test/orders")).toBe("repository.url");
    expect(of("A shop: with orders")).toBe("factory");
    expect(requestedKind({ generator: "vite" }, kinds)).toBeNull();
    expect(requestedKind({ kind: "gone" }, kinds)).toBeNull();
  });
});
