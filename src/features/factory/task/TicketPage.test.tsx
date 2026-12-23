import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import * as contributions from "@/workbench/contributions";
import { sampleClient } from "../sample/client";
import { at } from "../sample/people";
import { currentScene, setScene } from "../sample/scene";
import { ticketScenes } from "../sample/ticket";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { TICKET_KIND, stopFollowing } from "./ticket";
import { TicketTabPage } from "./TicketPage";

let notify: ReturnType<typeof vi.fn>;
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
  vi.spyOn(contributions, "notifications").mockReturnValue({ notify } as never);
  vi.spyOn(contributions, "editorService").mockReturnValue({ openInput: vi.fn(async () => {}) } as never);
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
  expect(screen.getByText(/posts to CRT-820 as you$/)).toBeVisible();
  fireEvent.keyDown(box(), { key: "Enter" });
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

it("keeps the Lead's draft when its button is pressed again, and a key pressed too often posts nothing", async () => {
  const post = vi.spyOn(sampleClient, "ticketComment");
  await show("Ticket", "CRT-820");
  const draft = screen.getByRole("button", { name: "Lead Drafts It" });
  draft.focus();
  fireEvent.click(draft);
  expect(box()).toHaveFocus();
  await waitFor(() => expect(box().value).toMatch(/^Summary so far/));
  fireEvent.keyDown(box(), { key: "Enter" });
  fireEvent.click(draft);
  await waitFor(() => expect(box().value).toMatch(/^Summary so far/));
  expect(post).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Discard" })).toBeNull();
});

it("takes the Lead's draft in place of the person's words, and puts those back", async () => {
  await show("Ticket", "CRT-820");
  fireEvent.change(box(), { target: { value: "My own words" } });
  fireEvent.click(screen.getByRole("button", { name: "Lead Drafts It" }));
  fireEvent.click(await screen.findByRole("button", { name: "Use the Lead's Draft" }));
  expect(box()).toHaveFocus();
  expect(box().value).toMatch(/^Summary so far/);
  fireEvent.click(screen.getByRole("button", { name: "Put My Words Back" }));
  expect(box()).toHaveFocus();
  expect(box().value).toBe("My own words");
});

it("answers the team's question about a comment at the comment", async () => {
  await show("TicketLinked", "CRT-733");
  const comment = await screen.findByRole("article", { name: "Comment by Ida Holm" });
  expect(await within(comment).findByText("Waits for you")).toBeVisible();
  fireEvent.click(within(comment).getByRole("button", { name: "Add It" }));
  await waitFor(() => expect(within(comment).queryByRole("button", { name: "Add It" })).toBeNull());
  expect(currentScene()!.factory!.decisions.some((d) => d.id === "d52")).toBe(false);
});

it("offers the sign-in when Jira asks for it", async () => {
  await show("Ticket", "CRT-820");
  currentScene()!.jiraDown = "Jira asked to sign in. Check the token in Settings › Version Control › Jira.";
  fireEvent.click(screen.getByRole("button", { name: /^read/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Sign In to Jira" }));
  expect(actions.executeAction).toHaveBeenCalledWith("file.settings", "vcs.jira");
});

it("asks the Lead instead of posting when @Lead is written", async () => {
  const post = vi.spyOn(sampleClient, "ticketComment");
  const asked = vi.spyOn(sampleClient, "act");
  await show("Ticket", "CRT-820");
  fireEvent.change(box(), { target: { value: "@Lead sum it up" } });
  fireEvent.keyDown(box(), { key: "Enter", metaKey: true });
  await waitFor(() =>
    expect(asked).toHaveBeenCalledWith({ type: "askAboutTicket", ticket: "CRT-820", ask: "draft", note: "sum it up" }),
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

it("moves the ticket: the header, the banner and its card say so at once, and Undo moves it back", async () => {
  await show("Ticket", "CRT-820");
  const card = () => currentScene()!.factory!.cards.find((c) => c.id === 57)!;
  fireEvent.click(screen.getByRole("button", { name: "Status: To Do" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "In Review" }));
  expect(await screen.findByRole("button", { name: "Status: In Review" })).toBeVisible();
  expect(within(screen.getByRole("heading", { level: 1 }).parentElement!).getByText("In Review")).toBeVisible();
  expect(screen.getByText("Yours in Jira, in progress")).toBeVisible();
  expect(card()).toMatchObject({ state: "review", line: "In Review in Jira" });
  await waitFor(() => expect(notify).toHaveBeenCalled());
  await undo();
  expect(await screen.findByRole("button", { name: "Status: To Do" })).toBeVisible();
  expect(screen.getByText("Yours in Jira, not started")).toBeVisible();
  expect(card().state).toBe("planned");
});

it("puts a ticket that is followed again back where it was", async () => {
  await show("TicketFollow", "CRT-806");
  const refresh = vi.spyOn(sampleClient, "refreshSources");
  await act(() => stopFollowing("CRT-806", 58));
  await undo();
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(currentScene()!.factory!.cards.find((c) => c.id === 58)?.state).toBe("building");
});

it("shows what was read last while Jira can't be read, and reads again when asked", async () => {
  await show("TicketOffline", "CRT-820");
  const trouble = screen.getByRole("alert");
  expect(within(trouble).getByText("Jira can't be read right now.")).toBeVisible();
  expect(within(trouble).getByText(/Cards show what was read at 14:40\./)).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: /^Status:/ })).toBeNull();
  expect(within(trouble).queryByRole("button", { name: "Sign In to Jira" })).toBeNull();
  currentScene()!.jiraDown = null;
  fireEvent.click(within(trouble).getByRole("button", { name: "Try Again" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(box()).toBeVisible();
});

it("lists the work others did on it with its reason, and each opens", async () => {
  await show("TicketFollow", "CRT-806");
  const details = within(screen.getByRole("complementary", { name: "Details" }));
  expect(details.getByText("Conversation · Claude Code · its worktree is named after it")).toBeVisible();
  expect(details.getByText("3 commits · Ida Holm · the message names it")).toBeVisible();
  const opens = (name: string) => {
    fireEvent.click(details.getByRole("button", { name }));
    return vi.mocked(actions.executeAction).mock.calls.at(-1);
  };
  expect(opens("Fill the reason of older refunds")).toEqual(["agents.openTask", "refund-report"]);
  expect(opens("feature/CRT-806-refund-report")).toEqual(["vcs.showLog", { branch: "feature/CRT-806-refund-report" }]);
  expect(opens("[CRT-806] List the refunds of a month")).toEqual(["vcs.showCommit", "7d20c4e"]);
  // Its pull request has its own place on the page.
  expect(details.queryByRole("button", { name: /^8812/ })).toBeNull();
  expect(screen.getByRole("button", { name: "8812 [CRT-806] Refund report for shops" })).toBeVisible();
});

it("offers no way to link or unlink by hand", async () => {
  await show("TicketLinked", "CRT-733");
  fireEvent.click(screen.getByRole("button", { name: "More About This Ticket" }));
  expect(await screen.findByRole("menuitem", { name: "Copy Key" })).toBeVisible();
  expect(screen.queryByRole("menuitem", { name: /link/i })).toBeNull();
  expect(screen.queryByRole("button", { name: /^(Un)?link/i })).toBeNull();
});
