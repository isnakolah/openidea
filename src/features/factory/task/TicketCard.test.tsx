import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CardUpdate, JiraDossier, TaskCard, TicketNotes } from "@/platform/ipc";
import { keepSeen, useLooked } from "../board/updates";
import { sampleClient } from "../sample/client";
import { at } from "../sample/people";
import { setScene } from "../sample/scene";
import { ticketScenes } from "../sample/ticket";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { forgetTickets } from "./jira";
import type { PageOf } from "./pageOf";
import { TicketCard } from "./TicketCard";

const world = vi.hoisted(() => ({ url: vi.fn() }));
vi.mock("@/platform/openUrl", () => ({ openExternalUrl: world.url }));

const scene = () => ticketScenes.TicketLinked!();
const update: CardUpdate = {
  source: "Jira",
  kind: "moved",
  who: "Ida Holm",
  text: "Moved from To Do to In Progress",
  atMs: at("15:01"),
};

beforeEach(() => setNow(at("15:07")));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  world.url.mockClear();
  forgetTickets();
  setNow(null);
  setScene(null);
  useLooked.setState({ task: null, update: null });
  useFactory.setState(useFactory.getInitialState(), true);
});

const region = () => within(screen.getByRole("region", { name: "Jira ticket" }));
const toggle = (name: string) => region().getByRole("button", { name });

/** The card on the page of the team's task for CRT-733. */
async function onTask(now = scene()) {
  setScene(now);
  // The scene has a time of its own.
  setNow(at("15:07"));
  useFactory.setState({ factory: now.factory });
  const page: PageOf = { kind: "task", detail: now.tasks![52]! };
  render(<TicketCard page={page} />);
  await waitFor(() => expect(region().getByText(now.tickets!["CRT-733"]!.issue.summary)).toBeInTheDocument());
}
/** The card on the page of a ticket alone. */
async function alone(key: string, over: Partial<JiraDossier> = {}) {
  const now = scene();
  const dossier = { ...now.tickets![key]!, ...over };
  setScene(now);
  vi.spyOn(sampleClient, "ticket").mockResolvedValue(dossier);
  useFactory.setState({ factory: now.factory });
  const card = now.factory!.cards.find((c) => c.mirror?.key === key) ?? null;
  render(<TicketCard page={{ kind: "ticket", key, card, dossier }} />);
  await act(async () => {});
}

it("shows the first two lines of a ticket the team works on, and all of it when asked", async () => {
  await onTask();
  const start = screen.getByRole("region", { name: "Jira ticket" }).querySelector("p")!;
  expect(start.style.getPropertyValue("-webkit-line-clamp")).toBe("2");
  const button = toggle("Read the Whole Ticket");
  expect(button).toHaveAttribute("aria-expanded", "false");
  expect(region().queryByRole("region", { name: "What it touches" })).toBeNull();
  // The whole row opens it, not only its button.
  fireEvent.click(start);
  expect(toggle("Fold the Ticket")).toHaveAttribute("aria-expanded", "true");
  expect(region().getByRole("region", { name: "What it touches" })).toBeInTheDocument();
  fireEvent.click(toggle("Fold the Ticket"));
  expect(toggle("Read the Whole Ticket")).toHaveAttribute("aria-expanded", "false");
});

it("has its key only where the head of the page has none: at a pull request under review", async () => {
  await onTask();
  expect(region().queryByRole("button", { name: "CRT-733" })).toBeNull();
  cleanup();
  const now = scene();
  const detail = now.tasks![52]!;
  const review = { pullRequest: 8655 } as TaskCard["review"];
  await onTask({ ...now, tasks: { 52: { ...detail, card: { ...detail.card, review } } } });
  // It leads to Jira and leaves the card as it is.
  fireEvent.click(region().getByRole("button", { name: "CRT-733" }));
  expect(world.url).toHaveBeenCalledWith(scene().tickets!["CRT-733"]!.issue.url);
  expect(toggle("Read the Whole Ticket")).toBeInTheDocument();
});

it("is open where the person is still to read it: not started, or only followed", async () => {
  await alone("CRT-820");
  expect(toggle("Fold the Ticket")).toBeInTheDocument();
  cleanup();
  await alone("CRT-806");
  expect(toggle("Fold the Ticket")).toBeInTheDocument();
});

const PAGE = {
  url: "https://pages.example.test/late",
  title: "Closing time, agreed",
  kind: "confluence",
  relation: null,
};

it("leaves its pages and what it touches to the details of a ticket alone, which list them", async () => {
  await alone("CRT-820", { webLinks: [PAGE] });
  expect(region().queryByRole("region", { name: "What it touches" })).toBeNull();
  expect(region().queryByRole("region", { name: "Pages" })).toBeNull();
});

it("offers to look in the code while nobody did, and says while the Lead looks", async () => {
  const receipt = { revision: 1, task: null, message: null, made: null, next: null, repeated: false };
  const asked = vi.spyOn(sampleClient, "act").mockResolvedValue(receipt);
  vi.spyOn(sampleClient, "snapshot").mockImplementation(async () => useFactory.getState().factory ?? null);
  await alone("CRT-820");
  const notes = (change: Partial<TicketNotes>) =>
    act(() =>
      useFactory.setState((s) => ({
        factory: {
          ...s.factory!,
          tickets: s.factory!.tickets!.map((n) => (n.key === "CRT-820" ? { ...n, ...change } : n)),
        },
      })),
    );
  notes({ touches: null, lookingMs: null });
  const touches = within(region().getByRole("region", { name: "What it touches" }));
  fireEvent.click(touches.getByRole("button", { name: "Ask the Lead" }));
  await waitFor(() => expect(asked).toHaveBeenCalled());
  expect(asked.mock.lastCall![0]).toEqual({ type: "askAboutTicket", ticket: "CRT-820", ask: "touches", note: "" });
  notes({ lookingMs: at("15:07") });
  expect(touches.getByText("The Lead is looking for it in the code.")).toBeInTheDocument();
  expect(touches.queryByRole("button")).toBeNull();
});

it("lists the pages of a task's ticket, which its details have no room for", async () => {
  const now = scene();
  now.tickets!["CRT-733"] = { ...now.tickets!["CRT-733"]!, webLinks: [PAGE] };
  await onTask(now);
  fireEvent.click(toggle("Read the Whole Ticket"));
  expect(region().getByRole("region", { name: "Pages" })).toHaveTextContent("Closing time, agreedConfluence");
});

it("lists the files that no text names", async () => {
  const { tickets } = scene();
  const { attachments } = tickets!["CRT-820"]!;
  await alone("CRT-820", { comments: [] });
  const files = within(region().getByRole("region", { name: "Attachments" }));
  for (const { filename } of attachments) expect(files.getByRole("button", { name: filename })).toBeInTheDocument();
  fireEvent.click(files.getByRole("button", { name: attachments[0]!.filename }));
  expect(world.url).toHaveBeenCalledWith(attachments[0]!.url);
});

it("says that Jira has no description, instead of nothing", async () => {
  const { issue } = scene().tickets!["CRT-820"]!;
  await alone("CRT-820", { issue: { ...issue, description: null, sections: [] } });
  expect(region().getByText("It has no description in Jira.")).toBeInTheDocument();
});

it("keeps a description with code in it one text", async () => {
  const { issue } = scene().tickets!["CRT-820"]!;
  const description = "Refuse an order after `closesAt` of the restaurant.";
  await alone("CRT-820", { issue: { ...issue, description, acceptance: [], sections: [] } });
  expect(region().getByText("closesAt").parentElement!.textContent).toBe(description.replaceAll("`", ""));
});

it("says what changed in Jira since the person looked, and no longer once they did", async () => {
  const stop = keepSeen();
  vi.spyOn(sampleClient, "act").mockResolvedValue(undefined as never);
  await onTask();
  const mark = () => region().queryByText(/^(?:Last c|C)hanged/);
  const board = (change: CardUpdate | null) =>
    act(() =>
      useFactory.setState((s) => ({
        factory: { ...s.factory!, cards: s.factory!.cards.map((c) => (c.id === 52 ? { ...c, update: change } : c)) },
      })),
    );
  expect(mark()).toBeNull();
  board(update);
  expect(mark()).toHaveTextContent("Changed 6 min ago");
  expect(mark()!.dataset.tooltip).toBe("Ida Holm: Moved from To Do to In Progress");
  // After half a day the day says more than the hours.
  board({ ...update, atMs: at("10:00", -1) });
  expect(mark()).toHaveTextContent(/^Last changed yesterday$/);
  board(update);
  // Opening the page is looking: the board forgets it, and this page still says it.
  act(() => useFactory.setState({ openTask: 52 }));
  board(null);
  expect(mark()).toBeInTheDocument();
  act(() => useFactory.setState({ openTask: null }));
  expect(mark()).toBeNull();
  act(() => useFactory.setState({ openTask: 52 }));
  expect(mark()).toBeNull();
  stop();
});

it("does not take a change elsewhere for one in Jira", async () => {
  await onTask();
  act(() =>
    useFactory.setState((s) => ({
      factory: {
        ...s.factory!,
        cards: s.factory!.cards.map((c) => (c.id === 52 ? { ...c, update: { ...update, source: "Azure DevOps" } } : c)),
      },
    })),
  );
  expect(region().queryByText(/^(?:Last c|C)hanged/)).toBeNull();
});

it("names people and files in the folded lines as in the whole ticket", async () => {
  const { issue } = scene().tickets!["CRT-820"]!;
  const url = "https://jira.example.test/secure/attachment/9/slip.pdf";
  const slip = { id: "9", filename: "slip.pdf", mimeType: null, size: 900, url, created: null, author: null };
  await alone("CRT-820", {
    issue: {
      ...issue,
      description: `Ask @noor.bakr, who made ![](slip.pdf).`,
      reporter: { ...issue.reporter!, name: "noor.bakr", displayName: "Noor Bakr" },
    },
    attachments: [slip],
  });
  const text = () => screen.getByRole("region", { name: "Jira ticket" }).textContent;
  fireEvent.click(region().getByRole("button", { name: /slip\.pdf/ }));
  expect(world.url).toHaveBeenCalledWith(url);
  expect(text()).toContain("Noor Bakr");
  fireEvent.click(toggle("Fold the Ticket"));
  // Two lines have the name of a file and no button in them.
  expect(text()).toContain("Ask @Noor Bakr, who made slip.pdf.");
  expect(region().queryByRole("button", { name: /slip\.pdf/ })).toBeNull();
});
