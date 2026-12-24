import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { FactoryAction, FactorySnapshot, OwnWork, TaskCard } from "@/platform/ipc";
import * as contributions from "@/workbench/contributions";
import { pickAgent, pickedAgent, useAgentPlace } from "@/workbench/contributions";
import { activatePlace } from "../place/source";
import { sampleClient } from "../sample/client";
import { at } from "../sample/people";
import { currentScene, setScene } from "../sample/scene";
import { ticketScenes } from "../sample/ticket";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { useActivity } from "./activityState";
import { forgetTickets } from "./jira";
import { forgetJiraHistory } from "./jiraHistory";
import { taskInput, ticketInput } from "./places";
import { TaskPage } from "./TaskPage";
import { handOver, stopFollowing } from "./ticket";
import { TicketTabPage } from "./TicketPage";

let notify: ReturnType<typeof vi.fn>;
let closeInput: ReturnType<typeof vi.fn>;
let leavePlace: () => void;
/** Presses Undo of what was said last. */
const undo = () =>
  act(async () => {
    const [last] = notify.mock.calls.at(-1) as [{ actions?: { label: string; run: () => void }[] }];
    last.actions!.find((a) => a.label === "Undo")!.run();
  });

beforeEach(() => {
  setNow(at("15:05"));
  vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  notify = vi.fn();
  closeInput = vi.fn(async () => {});
  vi.spyOn(contributions, "notifications").mockReturnValue({ notify } as never);
  const editors = { openInput: vi.fn(async () => {}), closeInput } as never;
  vi.spyOn(contributions, "editorService").mockReturnValue(editors);
  vi.spyOn(contributions, "maybeEditorService").mockReturnValue(editors);
  leavePlace = activatePlace();
  useAgentPlace.setState({ picked: null });
});
afterEach(() => {
  cleanup();
  leavePlace();
  vi.restoreAllMocks();
  setNow(null);
  setScene(null);
  forgetTickets();
  forgetJiraHistory();
  useActivity.setState(useActivity.getInitialState(), true);
  useFactory.setState(useFactory.getInitialState(), true);
});

/** The page of card `task`, which is for ticket `key`. */
const show = async (name: string, task: number, key: string) => {
  const scene = ticketScenes[name]!();
  setScene(scene);
  useFactory.setState({ factory: scene.factory });
  const view = render(<TaskPage input={taskInput({ task, view: "place" })} />);
  await screen.findByRole("region", { name: "Jira ticket" });
  await waitFor(() => expect(screen.queryByText("reading…")).toBeNull());
  return { ...view, scene, issue: scene.tickets![key]!.issue };
};
const header = () => within(screen.getByRole("heading", { level: 1 }).closest("header")!);
const card = (id: number) => currentScene()!.factory!.cards.find((c) => c.id === id);

it("is headed by the ticket's status in Jira, its name, its key and when it was read", async () => {
  const { issue } = await show("Ticket", 57, "CRT-820");
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(issue.summary);
  expect(header().getByText("To Do")).toBeVisible();
  expect(header().getByText("CRT-820")).toBeVisible();
  expect(header().getByRole("button", { name: /^read/ }).dataset.tooltip).toBe("Read Again from Jira");
  expect(header().getByRole("button", { name: "Open in Jira" })).toBeVisible();
  // Only what the team builds has views.
  expect(screen.queryByRole("navigation", { name: "Views of the task" })).toBeNull();
});

it("shows what Jira asks for, with nothing of it done", async () => {
  await show("Ticket", 57, "CRT-820");
  const criteria = within(screen.getByRole("region", { name: "Acceptance criteria" }));
  expect(criteria.getAllByRole("listitem")).toHaveLength(4);
  expect(screen.queryByText("Passed")).toBeNull();
});

it("becomes the task's page when the ticket is handed over: the same page, with other words", async () => {
  const { container } = await show("Ticket", 57, "CRT-820");
  const page = container.querySelector("[data-factory-task='57']");
  const chip = container.querySelector("[data-chip]");
  const ticket = screen.getByRole("region", { name: "Jira ticket" });
  expect(page).toHaveAttribute("data-ticket", "CRT-820");
  fireEvent.click(screen.getByRole("button", { name: "Hand to Team" }));
  await waitFor(() => expect(card(57)?.mirror).toBeNull());
  await waitFor(() => expect(header().getByText("Planned")).toBeVisible());
  expect(container.querySelector("[data-factory-task='57']")).toBe(page);
  expect(container.querySelector("[data-chip]")).toBe(chip);
  expect(screen.getByRole("region", { name: "Jira ticket" })).toBe(ticket);
  expect(page).not.toHaveAttribute("data-ticket");
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "CRT-820 is handed to the team." }));
});

describe("taking a hand-over back", () => {
  /** The sample's factory; `on` answers for it, or changes what it did. */
  const engine = (on: Partial<Record<FactoryAction["type"], () => void>>) => {
    const real = sampleClient.act;
    return vi.spyOn(sampleClient, "act").mockImplementation(async (action) => {
      if (action.type !== "takeFromTeam") {
        const receipt = await real(action);
        on[action.type]?.();
        return receipt;
      }
      on.takeFromTeam!();
      const { revision } = currentScene()!.factory!;
      return { revision, task: action.task, message: null, made: null, next: null, repeated: false };
    });
  };
  const hand = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Hand to Team" }));
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "CRT-820 is handed to the team." })),
    );
  };

  it("is Undo of the notice: the ticket is the person's again, and they are on the board, at its card", async () => {
    const { container } = await show("Ticket", 57, "CRT-820");
    const scene = currentScene()!;
    const before = { factory: scene.factory!, detail: scene.tasks![57]! };
    const asked = engine({
      takeFromTeam: () => {
        scene.factory = { ...before.factory, revision: scene.factory!.revision + 1 };
        scene.tasks![57] = before.detail;
      },
    });
    const page = container.querySelector("[data-factory-task='57']")!;
    await hand();
    expect(page).not.toHaveAttribute("data-ticket");
    expect(actions.executeAction).not.toHaveBeenCalledWith("factory.board.open", expect.anything());
    await undo();
    expect(asked).toHaveBeenLastCalledWith({ type: "takeFromTeam", task: 57 });
    await waitFor(() => expect(page).toHaveAttribute("data-ticket", "CRT-820"));
    expect(header().getByText("To Do")).toBeVisible();
    expect(screen.getByRole("button", { name: "Hand to Team" })).toBeEnabled();
    await waitFor(() => expect(actions.executeAction).toHaveBeenLastCalledWith("factory.board.open", { task: 57 }));
  });

  it("says why when the team has begun meanwhile, by the ticket's key, and leaves the task", async () => {
    const { container } = await show("Ticket", 57, "CRT-820");
    engine({
      takeFromTeam: () => {
        throw new Error("The team has begun #57. Use Set Aside to stop it.");
      },
    });
    await hand();
    pickAgent("lead");
    await undo();
    await waitFor(() =>
      expect(notify).toHaveBeenLastCalledWith(
        expect.objectContaining({ level: "error", body: "The team has begun CRT-820. Use Set Aside to stop it." }),
      ),
    );
    expect(container.querySelector("[data-factory-task='57']")).not.toHaveAttribute("data-ticket");
    expect(actions.executeAction).not.toHaveBeenCalledWith("factory.board.open", expect.anything());
    expect(pickedAgent()).toBe("lead");
  });

  it.each<[string, (c: TaskCard) => TaskCard]>([
    ["a Builder has it, though it has not started", (c) => ({ ...c, people: ["Builder-1"] })],
    ["it is being built", (c) => ({ ...c, state: "building" })],
  ])("is not offered when %s: work of the person's own with checks goes on at once", async (_when, begun) => {
    const scene = ticketScenes.Ticket!();
    const own: OwnWork = {
      kind: "branch",
      label: "card-deposits",
      branch: "card-deposits",
      commit: "7d20c4e",
      commits: 6,
      uncommitted: 0,
      lastMs: null,
      session: null,
      agent: null,
      pullRequest: null,
      url: null,
      threads: 0,
      author: null,
      asksReview: false,
    };
    const mine = { ...scene.factory!.cards.find((c) => c.id === 57)!, id: 70, mirror: null, external: null, own };
    scene.factory = { ...scene.factory!, cards: [...scene.factory!.cards, mine] };
    scene.tasks![70] = { ...scene.tasks![57]!, card: mine };
    setScene(scene);
    useFactory.setState({ factory: scene.factory });
    engine({
      handToTeam: () => {
        const now = currentScene()!;
        const { factory } = now;
        now.factory = { ...factory!, cards: factory!.cards.map((c) => (c.id === 70 ? begun(c) : c)) };
      },
    });
    await act(() => handOver(70));
    expect(notify.mock.lastCall![0].title).toMatch(/ is handed to the team\.$/);
    expect(notify.mock.lastCall![0].actions).toBeUndefined();
  });
});

it("is the team's own page for a ticket they work on, and never sends the person to it again", async () => {
  await show("TicketLinked", 52, "CRT-733");
  expect(screen.queryByText(/The team works on it as/)).toBeNull();
  expect(screen.queryByRole("button", { name: /^Open (#52|CRT-733)$/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Hand to Team" })).toBeNull();
  // Its key, not the worktree that is named after it.
  const [key] = header().getAllByRole("button", { name: "CRT-733" });
  expect(key!.dataset.tooltip).toBe("A Jira issue, linked automatically. Opens CRT-733 in Jira");
  expect(key).toBeEnabled();
});

it("keeps the page of a ticket the person stops following, and puts it back with Undo", async () => {
  const watch = vi.spyOn(sampleClient, "ticketWatch");
  const refresh = vi.spyOn(sampleClient, "refreshSources");
  const { issue } = await show("TicketFollow", 58, "CRT-806");
  fireEvent.click(screen.getByRole("button", { name: "Stop Following" }));
  await waitFor(() => expect(currentScene()!.factory!.setAside.some((c) => c.id === 58)).toBe(true));
  expect(watch).toHaveBeenCalledWith("CRT-806", false);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Stop Following" })).toBeNull());
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(issue.summary);
  await undo();
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(card(58)?.state).toBe("building");
});

it("keeps the keyboard on one button that stops following and follows again", async () => {
  await show("TicketFollow", 58, "CRT-806");
  const step = (name: string) => screen.findByRole("button", { name });
  const stop = await step("Stop Following");
  act(() => stop.focus());
  fireEvent.click(stop);
  const again = await step("Follow Again");
  expect(again).toHaveFocus();
  fireEvent.click(again);
  expect(await step("Stop Following")).toHaveFocus();
  expect(card(58)?.state).toBe("building");
  // Undo is in the notice, which goes: the keyboard comes back here.
  fireEvent.click(await step("Stop Following"));
  const left = await step("Follow Again");
  act(() => left.blur());
  await undo();
  expect(await step("Stop Following")).toHaveFocus();
});

it("has the key in its head, and not once more in the ticket under it", async () => {
  await show("Ticket", 57, "CRT-820");
  const ticket = within(screen.getByRole("region", { name: "Jira ticket" }));
  expect(header().getByRole("button", { name: "CRT-820" })).toBeVisible();
  expect(ticket.queryByRole("button", { name: "CRT-820" })).toBeNull();
});

it("has the key before the name, as the page of a task has", async () => {
  await show("Ticket", 57, "CRT-820");
  const key = header().getByRole("button", { name: "CRT-820" });
  const name = screen.getByRole("heading", { level: 1 });
  expect(key.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // It never has to go.
  expect(key).not.toHaveAttribute("data-folds");
});

it("says the day it was read once that is long ago", async () => {
  const dossier = { ...ticketScenes.Ticket!().tickets!["CRT-820"]!, readMs: at("14:58", -1), offline: null };
  vi.spyOn(sampleClient, "ticket").mockResolvedValue(dossier);
  await show("Ticket", 57, "CRT-820");
  expect(header().getByRole("button", { name: /^read/ })).toHaveTextContent(/^read yesterday$/);
});

it("puts a ticket that is followed again back where it was", async () => {
  await show("TicketFollow", 58, "CRT-806");
  await act(() => stopFollowing("CRT-806", 58));
  await undo();
  await waitFor(() => expect(card(58)?.state).toBe("building"));
});

it("offers a followed ticket to the team from its menu", async () => {
  await show("TicketFollow", 58, "CRT-806");
  fireEvent.click(screen.getByRole("button", { name: "More About This Ticket" }));
  const names = (await screen.findAllByRole("menuitem")).map((i) => i.textContent);
  expect(names).toEqual(["Hand to Team", "Open in Jira", "Copy Key", "Copy Name", "Read Again from Jira"]);
});

it("has what people wrote on its pull requests in the activity, and says each request once", async () => {
  const scene = ticketScenes.TicketFollow!();
  await show("TicketFollow", 58, "CRT-806");
  expect(scene.tickets).toBeDefined();
  expect(screen.queryByRole("region", { name: "Pull requests" })).toBeNull();
  expect(screen.getAllByRole("button", { name: "Pull request 8812" })).toHaveLength(1);
});

it("moves the ticket: the header and its card say so at once, and Undo moves it back", async () => {
  await show("Ticket", 57, "CRT-820");
  fireEvent.click(await screen.findByRole("button", { name: "Status: To Do" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "In Review" }));
  await waitFor(() => expect(header().getByText("In Review")).toBeVisible());
  await waitFor(() => expect(card(57)).toMatchObject({ state: "review", line: "In Review in Jira" }));
  await waitFor(() =>
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Moved CRT-820 to In Review." })),
  );
  await undo();
  await waitFor(() => expect(header().getByText("To Do")).toBeVisible());
  expect(card(57)!.state).toBe("planned");
});

it("shows what was read last while Jira can't be read, and reads again when asked", async () => {
  await show("TicketOffline", 57, "CRT-820");
  const trouble = await screen.findByRole("alert");
  expect(within(trouble).getByText("Jira can't be read right now.")).toBeVisible();
  expect(within(trouble).getByText(/Cards show what was read at 14:40\./)).toBeVisible();
  expect(header().getByRole("button", { name: "as read at 14:40" })).toBeVisible();
  expect(within(trouble).queryByRole("button", { name: "Sign In to Jira" })).toBeNull();
  currentScene()!.jiraDown = null;
  const again = within(trouble).getByRole("button", { name: "Try Again" });
  again.focus();
  fireEvent.click(again);
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(header().getByRole("button", { name: /^read/ })).toHaveFocus();
});

it("offers the sign-in when Jira asks for it", async () => {
  await show("Ticket", 57, "CRT-820");
  currentScene()!.jiraDown = "Jira asked to sign in. Check the token in Settings › Version Control › Jira.";
  fireEvent.click(header().getByRole("button", { name: /^read/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Sign In to Jira" }));
  expect(actions.executeAction).toHaveBeenCalledWith("file.settings", "vcs.jira");
});

it("says once that a ticket is no longer the person's, in its overview", async () => {
  await show("Ticket", 57, "CRT-820");
  const { details } = useFactory.getState();
  const detail = details.get(57)!;
  const gone = { ...detail, card: { ...detail.card, mirror: { ...detail.card.mirror!, gone: true } } };
  act(() => useFactory.setState({ details: new Map([[57, gone]]) }));
  expect(screen.getAllByText(/No longer yours in Jira/)).toHaveLength(1);
  const overview = within(screen.getByRole("region", { name: "Overview" }));
  expect(overview.getByText("No longer yours in Jira.")).toBeVisible();
  expect(header().getByRole("button", { name: "Open in Jira" })).toBeVisible();
});

it("reads the ticket once for all parts of the page", async () => {
  const read = vi.spyOn(sampleClient, "ticket");
  await show("TicketLinked", 52, "CRT-733");
  expect(read.mock.calls.filter(([key]) => key === "CRT-733")).toHaveLength(1);
});

describe("the tab of a ticket without a card", () => {
  const tab = async (over: (all: FactorySnapshot) => void = () => {}) => {
    const scene = ticketScenes.Ticket!();
    const { factory } = scene;
    const none = { ...factory!, cards: factory!.cards.filter((c) => c.id !== 57) };
    setScene({ ...scene, factory: none });
    useFactory.setState({ factory: none });
    over(factory!);
    render(<TicketTabPage input={ticketInput("CRT-820")} />);
    await screen.findByRole("heading", { level: 1, name: scene.tickets!["CRT-820"]!.issue.summary });
    return factory!;
  };

  it("shows the ticket for as long as there is none", async () => {
    await tab();
    expect(header().getByText("CRT-820")).toBeVisible();
    expect(screen.getByRole("region", { name: "Acceptance criteria" })).toBeVisible();
    expect(closeInput).not.toHaveBeenCalled();
    expect(useAgentPlace.getState().picked).toBeNull();
  });

  it("gives way to the page of its card once it gets one", async () => {
    const factory = await tab();
    act(() => useFactory.setState({ factory }));
    await waitFor(() => expect(closeInput).toHaveBeenCalledWith("factory.ticket:CRT-820"));
    expect(pickedAgent()).toBe("task:57");
  });

  it("gives way at once when it is restored and the team has the ticket by now", async () => {
    await tab((factory) => useFactory.setState({ factory }));
    await waitFor(() => expect(closeInput).toHaveBeenCalledTimes(1));
    expect(pickedAgent()).toBe("task:57");
  });
});
