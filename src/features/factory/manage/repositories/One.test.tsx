import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { provideNotificationService, type NotificationService } from "@/workbench/contributions";
import { InputDialogsHost } from "@/workbench/inputDialogs";
import { ContextMenuHost } from "@/ui";
import { sampleClient } from "../../sample/client";
import { currentScene, setScene, type Scene } from "../../sample/current";
import { REFUNDS, type WithKnowledge } from "../../sample/network";
import { REFUND } from "../../sample/repos";
import { reposOneScenes } from "../../sample/scenes/reposOne";
import { reposPageScenes } from "../../sample/scenes/reposPage";
import { useFactory } from "../../store";
import { FactoryView } from "../FactoryView";
import { useSection } from "../state";
import { LearnedInTask } from "./Learned";
import { useKnownNetwork } from "./model";
import { registerRepositories } from "./Repositories";

vi.mock("@/editor/lineTokens", () => ({ previewColors: async () => null }));

const asked = vi.spyOn(sampleClient, "act");
const notify = vi.fn<NotificationService["notify"]>();

function use(scene: Scene): void {
  setScene(scene);
  useFactory.setState({ factory: scene.factory });
}

async function show(name: string, part: string): Promise<void> {
  use(reposOneScenes[name]!());
  useSection.setState({ section: "repos", part });
  render(
    <>
      <FactoryView />
      <ContextMenuHost />
      <InputDialogsHost />
    </>,
  );
  await screen.findByRole("navigation", { name: "Where you are" });
}

const last = (): unknown => asked.mock.lastCall?.[0];
const part = () => useSection.getState().part;
const region = (name: string) => screen.getByRole("region", { name });
const line = (pane: HTMLElement, n: number) => pane.querySelector(`[data-line="${n}"]`);

async function answer(text: string, button: string): Promise<void> {
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: text } });
  fireEvent.click(within(dialog).getByRole("button", { name: button }));
}

beforeEach(() => {
  registerRepositories();
  provideNotificationService({ notify });
  useKnownNetwork.setState({ network: null, error: null, of: null });
});
afterEach(() => {
  cleanup();
  useFactory.setState({ factory: null });
  useSection.setState(useSection.getInitialState(), true);
  asked.mockClear();
  notify.mockClear();
});

describe("one repository", () => {
  it("says who uses it and what it uses, and leads there", async () => {
    await show("ReposOne", "payments");
    const usedBy = within(screen.getByRole("group", { name: "Used by" }));
    expect(usedBy.getAllByRole("button").map((b) => b.dataset.node)).toEqual(["home", "loyalty"]);
    expect(usedBy.getByRole("button", { name: /orders/ })).toHaveTextContent("3 things");
    expect(usedBy.getByRole("button", { name: /loyalty/ })).toHaveTextContent("not read");
    const uses = within(screen.getByRole("group", { name: "Uses" }));
    expect(uses.getByRole("button", { name: /infra-config/ })).toHaveTextContent("2 things");
    fireEvent.click(uses.getByRole("button", { name: /shared-contracts/ }));
    expect(part()).toBe("shared-contracts");
    expect(await screen.findByRole("heading", { level: 1, name: "shared-contracts" })).toBeVisible();
  });

  it("has a row for each thing that is used, which opens its evidence, and one that nobody uses", async () => {
    await show("ReposOne", "payments");
    const provides = within(region("Provides"));
    expect(provides.getByText("GET /deposits/{id}").closest("li")).toHaveTextContent("nobody here");
    expect(provides.getByText("GET /deposits/{id}").closest("button")).toBeNull();
    fireEvent.click(provides.getByText("POST /refunds"));
    expect(part()).toBe(`connection:${REFUNDS}`);
  });

  it("takes the person's word for its owner", async () => {
    await show("ReposOne", "payments");
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Change Its Owner…" }));
    await answer("Sam Okoro", "Save");
    await waitFor(() =>
      expect(last()).toEqual({
        type: "correctRepository",
        repository: "payments",
        what: null,
        owner: { name: "Sam Okoro", person: true },
      }),
    );
    await waitFor(() => expect(screen.getByText("Owner").closest("div")).toHaveTextContent("Sam Okoro"));
  });

  it("says how its owner is known", async () => {
    const [scene, why] = [reposOneScenes.ReposOne!(), "Noor Bakr merged most of it in the last year."];
    const { network } = scene as WithKnowledge;
    const repositories = network!.repositories.map((r) => (r.owner ? { ...r, owner: { ...r.owner, why } } : r));
    const told = { ...scene, network: { ...network!, repositories } } as Scene;
    use(told);
    useSection.setState({ section: "repos", part: "payments" });
    render(<FactoryView />);
    const owner = (await screen.findByText("Owner")).closest("div");
    expect(owner).toHaveAttribute("data-tooltip", why);
  });

  it("offers to read one of which only the name is known", async () => {
    await show("ReposOneFar", "loyalty");
    fireEvent.click(screen.getByRole("button", { name: "Read It" }));
    await waitFor(() => expect(last()).toEqual({ type: "readRepositories", ids: ["loyalty"], anew: false }));
  });

  it("goes back to the list, also from one that is gone", async () => {
    await show("ReposOne", "nothing-like-it");
    expect(screen.getByText("This repository is not in the list any more.")).toBeVisible();
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Where you are" })).getByRole("button", { name: "Repositories" }),
    );
    expect(part()).toBeNull();
  });
});

describe("what the team learned", () => {
  it("takes a line of the person's", async () => {
    await show("ReposOne", "payments");
    fireEvent.click(within(region("Good to know")).getByRole("button", { name: "Add What You Know" }));
    await answer("Refunds run at night", "Add");
    expect(await within(region("Good to know")).findByText("Refunds run at night")).toBeVisible();
    expect(last()).toEqual({ type: "addKnowledge", repository: "payments", text: "Refunds run at night" });
  });

  it("takes a line out, and puts it back", async () => {
    await show("ReposOne", "payments");
    const known = within(region("Good to know"));
    fireEvent.click(known.getByRole("button", { name: /^Take it out: Ask Noor Bakr/ }));
    await waitFor(() => expect(known.queryByText(/Ask Noor Bakr/)).toBeNull());
    expect(last()).toEqual({ type: "takeOutKnowledge", repository: "payments", line: "ask-noor" });
    await waitFor(() => expect(known.getByRole("button", { name: "Add What You Know" })).toHaveFocus());
    await act(async () => void notify.mock.calls[0]![0].actions![0]!.run());
    expect(await known.findByText(/Ask Noor Bakr/)).toBeVisible();
  });

  it("stands on the page of the task that learned it, until it is taken back", async () => {
    use(reposOneScenes.ReposLearned!());
    render(<LearnedInTask task={REFUND} />);
    const kept = await screen.findByRole("list", { name: "What was learned" });
    expect(kept).toHaveTextContent("Kept for payments: A deposit given back has no receipt");
    fireEvent.click(within(kept).getByRole("button", { name: /^Undo: / }));
    await waitFor(() => expect(screen.queryByRole("list", { name: "What was learned" })).toBeNull());
    expect(last()).toEqual({ type: "takeOutKnowledge", repository: "payments", line: "no-receipt" });
  });

  it("asks for nothing and shows nothing where home is alone", () => {
    const read = vi.spyOn(sampleClient, "network");
    use(reposPageScenes.ReposAlone!());
    const { container } = render(<LearnedInTask task={REFUND} />);
    expect(container).toBeEmptyDOMElement();
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });
});

describe("the evidence", () => {
  it("shows the line at both ends under the number an editor gives it", async () => {
    await show("ReposEvidence", `connection:${REFUNDS}`);
    const calls = await screen.findByRole("group", { name: "Code in orders" });
    expect(line(calls, 31)).toHaveTextContent('http.PostAsJsonAsync("refunds"');
    expect(region("Calls it: orders")).toHaveTextContent("PaymentsClient.cs:31");
    expect(line(region("Answers it: payments"), 18)).toHaveTextContent("[HttpPost]");
    expect(within(region("How they were matched")).getAllByRole("listitem")).toHaveLength(2);
  });

  it("says that a line has moved, and that one is gone", async () => {
    await show("ReposEvidenceMoved", `connection:${REFUNDS}`);
    expect(await screen.findByText("The line has moved since it was read.")).toBeVisible();
    expect(line(region("Calls it: orders"), 35)).toHaveTextContent('http.PostAsJsonAsync("refunds"');
    const gone = region("Answers it: payments");
    expect(gone).toHaveTextContent("The line is gone since it was read. Read it again.");
    expect(gone.querySelector("[data-line]")).toBeNull();
  });

  it("says when only one end was read", async () => {
    await show("ReposEvidenceHalf", "connection:notify>home:event:orderrefused");
    expect(await screen.findByText("No line was found here.")).toBeVisible();
    expect(screen.getByRole("img", { name: "Read at one end only" })).toBeVisible();
  });

  it("leads to access where the account has none", async () => {
    await show("ReposEvidenceNoAccess", "connection:home>customer-data:endpoint:get-customers-id");
    const pane = region("Answers it: customer-data");
    fireEvent.click(await within(pane).findByRole("button", { name: "Access…" }));
    expect(await screen.findByRole("menuitem", { name: "Ask Its Owner…" })).toBeVisible();
  });

  it("goes on with a connection whose other end was corrected, under its new name", async () => {
    await show("ReposEvidence", `connection:${REFUNDS}`);
    await screen.findByRole("group", { name: "Code in orders" });
    const before = useKnownNetwork.getState().network!;
    const network = {
      ...before,
      connections: before.connections.map((c) => (c.id === REFUNDS ? { ...c, id: "renamed", to: "notify" } : c)),
    };
    (currentScene() as WithKnowledge).network = network;
    act(() => useKnownNetwork.setState({ network }));
    expect(part()).toBe("connection:renamed");
    expect(region("Answers it: notify")).toBeVisible();
  });

  it("says when it is not there any more", async () => {
    await show("ReposEvidence", "connection:nothing");
    expect(screen.getByText("This connection is not there any more.")).toBeVisible();
  });
});
