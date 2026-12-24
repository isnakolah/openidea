import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import * as clipboard from "@/platform/clipboard";
import { useProject } from "@/platform/project";
import type { FactorySnapshot, TaskDetail, TaskOverview } from "@/platform/ipc";
import * as contributions from "@/workbench/contributions";
import { lateOrders, lateOrdersFailed, opensAt, orders } from "../sample/activity";
import { currentScene, setScene } from "../sample/current";
import { at } from "../sample/people";
import { card } from "../sample/table";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { OverviewText } from "./OverviewText";
import { closeOverviewForm } from "./overviewState";
import { registerTaskSubView } from "./taskViews";

const world = vi.hoisted(() => ({ opened: vi.fn(async () => {}) }));
vi.mock("./taskViews", async (load) => ({ ...(await load<object>()), openTaskSubView: world.opened }));

const onAnswer = vi.fn();
const FIRST = "Orders after closing are refused, at the closing minute too.";
const ASKS = "Ida Holm asks for the next opening time in the refusal.";
const REWORDED = "Reworded. The facts are the same, and the old wording is one click away.";

const written = (over: Partial<TaskOverview> = {}): TaskOverview => ({
  lines: [
    { mark: "passed", text: FIRST },
    { mark: "passed", text: "The refusal says why." },
    { mark: "you", text: ASKS },
  ],
  tone: null,
  reworded: false,
  atMs: at("15:03"),
  asked: [],
  pending: false,
  canUndo: false,
  ...over,
});

function Page() {
  const detail = useFactory((s) => s.details.get(52));
  return detail ? <OverviewText page={{ kind: "task", detail }} onAnswer={onAnswer} /> : null;
}

const show = (detail: TaskDetail, over: Partial<FactorySnapshot> = {}) => {
  const factory = orders([detail], over);
  setScene({ factory, tasks: { 52: detail } });
  useFactory.setState({ factory, details: new Map([[52, detail]]) });
  return render(<Page />);
};

const chat = () => screen.getByRole("button", { name: "Ask the Lead about the overview" });
const field = () => screen.getByRole<HTMLInputElement>("textbox", { name: /^Ask the Lead about the overview/ });
const log = () => screen.getByRole("log", { name: "What was said about the overview" });
const menu = () => {
  fireEvent.click(screen.getByRole("button", { name: "Reword the overview, and more" }));
  return within(screen.getByRole("menu"));
};
const lines = () => screen.getAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => {
  setNow(at("15:07"));
  vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  vi.spyOn(contributions, "notifications").mockReturnValue({ notify: vi.fn() } as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  onAnswer.mockClear();
  world.opened.mockClear();
  closeOverviewForm(52);
  setScene(null);
  setNow(null);
  useFactory.setState(useFactory.getInitialState(), true);
  useProject.setState(useProject.getInitialState(), true);
});

it("shows the goal and the Lead's lines, and leads from the last one to the question", () => {
  show({ ...lateOrders(), overview: written() });
  expect(screen.getByText(/^An order placed when the shop is closed is refused/)).toBeVisible();
  expect(lines()).toEqual([FIRST, "The refusal says why.", `${ASKS} Answer`]);
  expect(screen.getAllByRole("img", { name: "Passed" })).toHaveLength(2);
  expect(screen.getByRole("img", { name: "Waits for you" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Answer" }));
  expect(onAnswer).toHaveBeenCalledWith(opensAt.id);
});

it("draws the ring for a line that waits and for one without a mark", () => {
  const plain = [
    { mark: "none" as const, text: FIRST },
    { mark: "waits" as const, text: "The build runs." },
  ];
  show({ ...lateOrders(), decisions: [], overview: written({ lines: plain }) });
  const marks = screen.getAllByRole("listitem").map((li) => li.querySelector("svg")?.outerHTML);
  expect(marks[0]).toBeTruthy();
  expect(marks[0]).toBe(marks[1]);
});

it("says it from the record while the Lead's words are of an earlier state", () => {
  show({ ...lateOrders(), overview: null });
  expect(lines()[0]).toBe("All 3 criteria pass.");
  expect(lines().at(-1)).toMatch(/^It waits for you: .* Answer$/);
  expect(screen.queryByRole("log")).toBeNull();
});

it("opens the flow that failed at its step", () => {
  const gone = registerTaskSubView({ id: "flows", render: () => null });
  show(lateOrdersFailed());
  fireEvent.click(screen.getByRole("button", { name: "Open the Flow" }));
  expect(world.opened).toHaveBeenCalledWith(52, "flows", { path: "http/flows/place-an-order.http", step: 3 });
  gone();
});

it("asks for other words, says that the Lead writes, and takes the new words back", async () => {
  show({ ...lateOrders(), overview: written() });
  fireEvent.click(menu().getByRole("menuitemcheckbox", { name: "Shorter" }));
  expect(await within(await screen.findByRole("log")).findByText("is writing")).toBeVisible();
  // The old words stay until the new ones are there.
  expect(lines()).toHaveLength(3);

  expect(await screen.findByText(REWORDED)).toBeVisible();
  expect(lines()).toEqual([FIRST, `${ASKS} Answer`]);
  expect(menu().getByRole("menuitemcheckbox", { name: "Shorter" })).toBeChecked();
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

  fireEvent.click(within(log()).getByRole("button", { name: "Undo" }));
  expect(await within(log()).findByText("The old wording is back.")).toBeVisible();
  expect(lines()).toHaveLength(3);
  expect(within(log()).queryByRole("button", { name: "Undo" })).toBeNull();
  expect(chat()).toHaveFocus();
});

it("puts the Lead's first wording back, which is offered only after a rewording", async () => {
  show({ ...lateOrders(), overview: written() });
  expect(menu().queryByRole("menuitem", { name: "Put the Lead's First Wording Back" })).toBeNull();
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "Shorter" }));
  await screen.findByText(REWORDED);
  fireEvent.click(menu().getByRole("menuitem", { name: "Put the Lead's First Wording Back" }));
  await waitFor(() => expect(lines()).toHaveLength(3));
  expect(currentScene()!.tasks![52]!.overview!.reworded).toBe(false);
});

it("sends a question with the send key, keeps the words until then, and gives the keyboard back", async () => {
  show({ ...lateOrders(), overview: written() });
  expect(chat()).toHaveAttribute("aria-pressed", "false");
  fireEvent.click(chat());
  expect(chat()).toHaveAttribute("aria-pressed", "true");
  expect(field()).toHaveFocus();
  expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();

  fireEvent.change(field(), { target: { value: "Why is it still in review?" } });
  fireEvent.keyDown(field(), { key: "Enter" });
  expect(await within(await screen.findByRole("log")).findByText("Why is it still in review?")).toBeVisible();
  await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
  expect(chat()).toHaveFocus();
  await waitFor(() => expect(within(log()).queryByText("is writing")).toBeNull());
});

it("sends with the other key when the person chose it", () => {
  useProject.setState({ settings: { agents: { sendWith: "modEnter" } } } as never);
  show({ ...lateOrders(), overview: written() });
  fireEvent.click(chat());
  fireEvent.change(field(), { target: { value: "Plainer, this goes to the business" } });
  fireEvent.keyDown(field(), { key: "Enter" });
  expect(currentScene()!.tasks![52]!.overview!.pending).toBe(false);
  expect(field()).toHaveValue("Plainer, this goes to the business");
});

it("closes with Escape, gives the keyboard back and keeps what was written", () => {
  show({ ...lateOrders(), overview: written() });
  fireEvent.click(chat());
  fireEvent.change(field(), { target: { value: "Half a thought" } });
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(chat()).toHaveFocus();
  fireEvent.click(chat());
  expect(field()).toHaveValue("Half a thought");
});

it("shows the last four messages and leads to the earlier ones", () => {
  const detail = lateOrders();
  const about = { label: "", task: 52, ticket: null, file: null, quote: null, place: "overview" } as never;
  const messages = [1, 2, 3, 4, 5].map((n) => ({
    ...detail.messages[0]!,
    id: `said-${n}`,
    author: "You",
    text: `Wish ${n}`,
    deliveries: [],
    about,
  }));
  show({ ...detail, messages, overview: written() });
  expect(within(log()).queryByText("Wish 1")).toBeNull();
  expect(within(log()).getByText("Wish 2")).toBeVisible();
  fireEvent.click(within(log()).getByRole("button", { name: "Earlier, in Activity" }));
  expect(actions.executeAction).toHaveBeenCalledWith("factory.task.showMessage", { message: "said-1", task: 52 });
});

it("says why nothing can be asked without a Lead, and still copies", async () => {
  const copied = vi.spyOn(clipboard, "writeClipboardText").mockResolvedValue();
  show({ ...lateOrders(), overview: written({ reworded: true }) }, { members: [] });
  fireEvent.click(chat());
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(chat()).toHaveAttribute("aria-disabled", "true");
  const items = menu();
  expect(items.getByText("The team has no Lead who could reword it.")).toBeVisible();
  for (const name of ["Shorter", "Plainer Words", "More Detail"])
    expect(items.getByRole("menuitemcheckbox", { name })).toHaveAttribute("aria-disabled", "true");
  await act(async () => void fireEvent.click(items.getByRole("menuitem", { name: "Copy" })));
  expect(copied).toHaveBeenCalledWith(expect.stringContaining(`${FIRST}\nThe refusal says why.\n${ASKS}`));
});

it("copies the goal as it is read: without the names of the members, with the ticket for the number", async () => {
  const copied = vi.spyOn(clipboard, "writeClipboardText").mockResolvedValue(undefined as never);
  show({ ...lateOrders(), goal: "Tester-1 found #52 open.", overview: written() });
  const items = menu();
  await act(async () => void fireEvent.click(items.getByRole("menuitem", { name: "Copy" })));
  expect(copied).toHaveBeenCalledWith(expect.stringMatching(/^The team found CRT-733 open\.\n/));
});

it("offers a ticket to the team, or to stop following it, and has nothing to reword", () => {
  const mirror = {
    kind: "assigned" as const,
    key: "CRT-820",
    status: "To Do",
    category: "new",
    issueType: "Story",
    assignee: null,
    updated: null,
    pullRequests: [],
  };
  const page = (over: object) => (
    <OverviewText
      page={{ kind: "ticket", key: "CRT-820", card: card(57, { mirror: { ...mirror, ...over } }), dossier: null }}
      onAnswer={onAnswer}
    />
  );
  useFactory.setState({ factory: orders([]) });
  const { rerender } = render(page({}));
  expect(screen.getByText(/^Yours in Jira, not started\. The team leaves it alone/)).toBeVisible();
  expect(screen.getByRole("button", { name: "Hand to Team" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Reword the overview, and more" })).toBeNull();
  rerender(page({ kind: "following", assignee: "Ida Holm" }));
  expect(screen.getByText("Ida Holm works on it. You follow it, and the team does not touch it.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Stop Following" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Hand to Team" })).toBeNull();
});
