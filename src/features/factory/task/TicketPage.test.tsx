import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { sampleClient } from "../sample/client";
import { at } from "../sample/people";
import { currentScene, setScene } from "../sample/scene";
import { ticketScenes } from "../sample/ticket";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { TICKET_KIND } from "./ticket";
import { TicketTabPage } from "./TicketPage";

beforeEach(() => {
  setNow(at("15:05"));
  vi.spyOn(actions, "executeAction").mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setScene(null);
  useFactory.setState(useFactory.getInitialState(), true);
});

const show = async (name: string, key: string) => {
  const scene = ticketScenes[name]!();
  setScene(scene);
  useFactory.setState({ factory: scene.factory });
  render(<TicketTabPage input={{ kind: TICKET_KIND, key: `${TICKET_KIND}:${key}`, data: { key } }} />);
  await screen.findByRole("heading", { level: 1, name: scene.tickets![key]!.issue.summary });
  await screen.findByRole("heading", { name: "Acceptance criteria" });
};
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Comment in Jira/ });

it("offers a ticket of the person's to the team, and keeps every criterion open", async () => {
  await show("Ticket", "CRT-820");
  expect(screen.getByText("Yours in Jira, not started")).toBeVisible();
  expect(screen.getByText(/Its 4 criteria become the task's checks\./)).toBeVisible();
  expect(screen.getByRole("button", { name: "Hand to Team" })).toBeEnabled();
  expect(screen.queryByText("Passed")).toBeNull();
  expect(screen.getByText("no flow covers it")).toBeVisible();
  expect(screen.getByText("Sprint 31")).toBeVisible();
});

it("hands the ticket over and goes to its task", async () => {
  await show("Ticket", "CRT-820");
  fireEvent.click(screen.getByRole("button", { name: "Hand to Team" }));
  await waitFor(() => expect(currentScene()!.factory!.cards.find((c) => c.id === 57)?.mirror).toBeNull());
  expect(await screen.findByText("The team works on it as #57")).toBeVisible();
});

it("says which task works on it, what it waits for and which criteria hold", async () => {
  await show("TicketLinked", "CRT-733");
  expect(screen.getByText("The team works on it as #52")).toBeVisible();
  expect(screen.getByText("It waits for you: Add opensAt to the refusal?")).toBeVisible();
  expect(await screen.findByText("checked by #52")).toBeVisible();
  expect(screen.getAllByText("Passed")).toHaveLength(2);
  expect(screen.getByText("from Jira. Pull request comments are in #52")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Hand to Team" })).toBeNull();
});

it("leaves someone else's ticket to them", async () => {
  await show("TicketFollow", "CRT-806");
  expect(screen.getByText("Ida Holm works on it. You follow it")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Hand to Team" })).toBeNull();
  const watch = vi.spyOn(sampleClient, "ticketWatch");
  fireEvent.click(screen.getByRole("button", { name: "Stop Following" }));
  await waitFor(() => expect(currentScene()!.factory!.setAside.some((c) => c.id === 58)).toBe(true));
  expect(watch).toHaveBeenCalledWith("CRT-806", false);
});

it("posts a comment as the person, and clears the box", async () => {
  await show("Ticket", "CRT-820");
  fireEvent.change(box(), { target: { value: "I'll ask support." } });
  fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
  await waitFor(() => expect(box().value).toBe(""));
  expect(currentScene()!.tickets!["CRT-820"]!.comments.at(-1)?.markdown).toBe("I'll ask support.");
});

it("shows the Lead's draft, which only the person posts", async () => {
  const post = vi.spyOn(sampleClient, "ticketComment");
  await show("Ticket", "CRT-820");
  fireEvent.click(screen.getByRole("button", { name: "Lead Drafts It" }));
  await waitFor(() => expect(box().value).toMatch(/^Summary so far/));
  expect(post).not.toHaveBeenCalled();
  fireEvent.change(box(), { target: { value: `${box().value} Thanks.` } });
  fireEvent.click(screen.getByRole("button", { name: "Comment in Jira" }));
  await waitFor(() => expect(post).toHaveBeenCalledWith("CRT-820", expect.stringMatching(/four criteria\. Thanks\.$/)));
  await waitFor(() => expect(box().value).toBe(""));
});

it("asks the Lead instead of posting when @Lead is written", async () => {
  const post = vi.spyOn(sampleClient, "ticketComment");
  const act = vi.spyOn(sampleClient, "act");
  await show("Ticket", "CRT-820");
  fireEvent.change(box(), { target: { value: "@Lead sum it up" } });
  fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
  await waitFor(() =>
    expect(act).toHaveBeenCalledWith({ type: "askAboutTicket", ticket: "CRT-820", ask: "draft", note: "sum it up" }),
  );
  expect(post).not.toHaveBeenCalled();
});

it("keeps what the person wrote when Jira does not take the comment", async () => {
  await show("Ticket", "CRT-820");
  vi.spyOn(sampleClient, "ticketComment").mockRejectedValue(new Error("Jira answered 403"));
  fireEvent.change(box(), { target: { value: "Mine" } });
  fireEvent.click(screen.getByRole("button", { name: "Comment in Jira" }));
  expect(await screen.findByText("Jira answered 403")).toBeVisible();
  expect(box().value).toBe("Mine");
});

it("moves the ticket the way Jira allows", async () => {
  await show("Ticket", "CRT-820");
  fireEvent.click(screen.getByRole("button", { name: "Status: To Do" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "In Review" }));
  expect(await screen.findByRole("button", { name: "Status: In Review" })).toBeVisible();
});

it("shows what was read last while Jira can't be read, and reads again when asked", async () => {
  await show("TicketOffline", "CRT-820");
  const trouble = screen.getByRole("alert");
  expect(within(trouble).getByText("Jira can't be read right now.")).toBeVisible();
  expect(within(trouble).getByText(/This page shows what was read at/)).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: /^Status:/ })).toBeNull();
  fireEvent.click(within(trouble).getByRole("button", { name: "Sign In to Jira" }));
  expect(actions.executeAction).toHaveBeenCalledWith("file.settings", "vcs.jira");
  currentScene()!.jiraDown = null;
  fireEvent.click(within(trouble).getByRole("button", { name: "Try Again" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(box()).toBeVisible();
});
