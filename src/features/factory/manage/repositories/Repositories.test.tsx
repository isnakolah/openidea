import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContextMenuHost } from "@/ui";
import { InputDialogsHost } from "@/workbench/inputDialogs";
import { BoardNotes } from "../../board/Notes";
import { RepositoriesNotice } from "../../board/RepositoriesNotice";
import { sampleClient } from "../../sample/client";
import { setScene, type Scene } from "../../sample/current";
import { reposPageScenes } from "../../sample/scenes/reposPage";
import { useFactory } from "../../store";
import { FactoryView } from "../FactoryView";
import { useSection } from "../state";
import { addMenu } from "./ask";
import { useKnownNetwork } from "./model";
import { registerRepositories } from "./Repositories";

const asked = vi.spyOn(sampleClient, "act");

async function show(name: string): Promise<Scene> {
  const scene = reposPageScenes[name]!();
  setScene(scene);
  useFactory.setState({ factory: scene.factory });
  useSection.setState({ section: "repos", part: null });
  render(
    <>
      <FactoryView />
      <ContextMenuHost />
      <InputDialogsHost />
    </>,
  );
  await screen.findByRole("heading", { level: 1, name: "Repositories" });
  await waitFor(() => expect(screen.queryByLabelText("Reading the repositories…")).toBeNull());
  return scene;
}

const row = (id: string) => document.querySelector<HTMLElement>(`[data-repository-row="${id}"]`)!;
const last = (): unknown => asked.mock.lastCall?.[0];

beforeEach(() => {
  registerRepositories();
  useKnownNetwork.setState({ network: null, error: null, of: null });
});
afterEach(() => {
  cleanup();
  useFactory.setState({ factory: null });
  useSection.setState(useSection.getInitialState(), true);
  asked.mockClear();
});

describe("home alone", () => {
  it("is one line, with nothing to tick, to search or to settle", async () => {
    await show("ReposAlone");
    expect(screen.getByText(/stands alone\. Nothing in it leads to another repository\./)).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Find" })).toBeNull();
    expect(screen.queryByText("No owner found")).toBeNull();
  });
});

describe("the first time", () => {
  it("reads what is ticked, and never what may not be read", async () => {
    await show("ReposFirst");
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(6);
    expect(screen.getByRole("checkbox", { name: "customer-data" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Read 5 Repositories" })).toBeEnabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "notify" }));
    fireEvent.click(screen.getByRole("button", { name: "Read 4 Repositories" }));
    await waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    expect(last()).toEqual({
      type: "readRepositories",
      ids: ["payments", "infra-config", "shared-contracts", "kitchen-screen"],
      anew: false,
    });
    expect(await screen.findByRole("progressbar")).toBeVisible();
  });

  it("can't start with nothing ticked", async () => {
    await show("ReposFirst");
    for (const box of screen.getAllByRole("checkbox")) if (!box.hasAttribute("disabled")) fireEvent.click(box);
    expect(screen.getByRole("button", { name: /^Read 0/ })).toBeDisabled();
  });
});

describe("while it reads", () => {
  it("stops and goes on", async () => {
    await show("ReposReading");
    expect(screen.getByText("3 of 7, $1.10 so far, about 6 min to go")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Stopped. 3 of 7 are read and can be used")).toBeVisible();
    expect(last()).toEqual({ type: "stopReading" });
    fireEvent.click(screen.getByRole("button", { name: "Go On" }));
    await waitFor(() => expect(last()).toEqual({ type: "goOnReading" }));
  });
});

describe("the list", () => {
  it("opens a repository, and has its menu by the keyboard", async () => {
    await show("ReposList");
    const more = within(row("payments")).getByRole("button", { name: "More for payments" });
    more.focus();
    fireEvent.click(more);
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: /Not Connected With orders/ })).toBeVisible();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    fireEvent.click(within(row("payments")).getByRole("button", { name: "payments" }));
    expect(useSection.getState()).toMatchObject({ section: "repos", part: "payments" });
  });

  it("has no way out for home, and only the way in where nothing may be read", async () => {
    await show("ReposList");
    fireEvent.click(within(row("home")).getByRole("button", { name: "More for orders" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).queryByRole("menuitem", { name: /Not Connected/ })).toBeNull();
    expect(within(row("customer-data")).getByRole("button", { name: "Access to customer-data" })).toBeVisible();
    expect(within(row("customer-data")).queryByRole("button", { name: /^More/ })).toBeNull();
  });

  it("takes the person's word for what nobody was found for", async () => {
    await show("ReposList");
    fireEvent.click(screen.getByRole("button", { name: "Whose is guest-mail?" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "notify" }));
    await waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
    expect(last()).toMatchObject({ type: "correctConnection", answer: { type: "is", repository: "notify" } });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Whose is guest-mail?" })).toBeNull());
  });

  it("finds an address, and closes with Escape back to its button", async () => {
    await show("ReposList");
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    const field = screen.getByLabelText("Find a repository, an address or an event");
    fireEvent.change(field, { target: { value: "refunds" } });
    fireEvent.click(await screen.findByRole("button", { name: /POST \/refunds/ }));
    expect(useSection.getState().part).toBe("connection:home>payments:endpoint:post-refunds");
    act(() => useSection.setState({ part: null }));
    fireEvent.click(await screen.findByRole("button", { name: "Find" }));
    const again = screen.getByLabelText("Find a repository, an address or an event");
    fireEvent.change(again, { target: { value: "nothing like it" } });
    expect(screen.getByText("Nothing is called that. The Architect can look closer.")).toBeVisible();
    fireEvent.keyDown(again, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Find" })).toHaveFocus();
  });
});

describe("adding one by its name", () => {
  async function pick(name: string): Promise<void> {
    act(() => addMenu(screen.getByRole("heading", { level: 1, name: "Repositories" }), true));
    fireEvent.click(await screen.findByRole("menuitem", { name: "By Its Name…" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: name } });
    fireEvent.click(await within(dialog).findByText(name, { exact: true }, { timeout: 3_000 }));
  }
  const types = () => asked.mock.calls.map(([action]) => (action as { type: string }).type);

  it("takes one the factory knows by its id, and adds nothing", async () => {
    await show("ReposList");
    await pick("payments");
    await waitFor(() => expect(last()).toEqual({ type: "readRepositories", ids: ["payments"], anew: false }));
    expect(types()).toEqual(["readRepositories"]);
  });

  it("adds one it does not know, and reads it", async () => {
    await show("ReposList");
    await pick("table-plans");
    await waitFor(() => expect(last()).toEqual({ type: "readRepositories", ids: ["table-plans"], anew: false }));
    expect(types()).toEqual(["addRepository", "readRepositories"]);
  });

  it("puts one that was left out back in the list before it is read", async () => {
    await show("ReposList");
    const { network } = useKnownNetwork.getState();
    const repositories = network!.repositories.map((r) =>
      r.id === "payments" ? { ...r, state: "leftOut" as const } : r,
    );
    act(() => useKnownNetwork.setState({ network: { ...network!, repositories } }));
    await pick("payments");
    await waitFor(() => expect(types()).toEqual(["takeIn", "readRepositories"]));
  });
});

describe("what changed", () => {
  const change = (id: string) => document.querySelector<HTMLElement>(`[data-change="${id}"]`);

  it("settles whose word stands, and takes back what joined by itself", async () => {
    await show("ReposChanged");
    fireEvent.click(within(change("owner")!).getByRole("button", { name: "Keep Mine" }));
    await waitFor(() => expect(change("owner")).toBeNull());
    expect(last()).toEqual({ type: "undoKnowledge", change: "owner", keep: "mine" });
    expect(within(change("refused")!).queryByRole("button")).toBeNull();
    fireEvent.click(within(change("contracts")!).getByRole("button", { name: "Undo this change" }));
    await waitFor(() => expect(row("shared-contracts")).toBeNull());
  });

  it("goes when it was seen, except what waits for an answer", async () => {
    await show("ReposChanged");
    fireEvent.click(screen.getByRole("button", { name: "Seen" }));
    await waitFor(() => expect(change("refused")).toBeNull());
    expect(change("owner")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Seen" })).toBeNull();
  });
});

describe("the notice of a factory from before", () => {
  it("is said once, and only where the host asks for it", async () => {
    const scene = reposPageScenes.ReposUpgrade!();
    setScene(scene);
      useFactory.setState({ factory: scene.factory });
    const Shown = () => {
      const factory = useFactory((s) => s.factory);
      return factory && <RepositoriesNotice factory={factory} />;
    };
    render(<Shown />);
    expect(screen.getByRole("status")).toHaveTextContent("The factory can work in more than one repository.");
    fireEvent.click(screen.getByRole("button", { name: "Not Now" }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("stands above the board, but not while the connection is lost", () => {
    const { factory } = reposPageScenes.ReposUpgrade!();
    const { rerender } = render(<BoardNotes factory={factory!} />);
    expect(screen.getByText(/more than one repository/)).toBeVisible();
    rerender(<BoardNotes factory={{ ...factory!, host: { ...factory!.host, connected: false } }} />);
    expect(screen.queryByText(/more than one repository/)).toBeNull();
  });

  it("is not there without it", () => {
    const { factory } = reposPageScenes.ReposAlone!();
    render(<BoardNotes factory={factory!} />);
    expect(screen.queryByText(/more than one repository/)).toBeNull();
  });
});
