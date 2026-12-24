import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { JiraDossier, JiraIssue, TaskDetail } from "@/platform/ipc";
import { lateOrders, lateOrdersFailed, orders } from "../sample/activity";
import { at } from "../sample/people";
import { card } from "../sample/table";
import { proof } from "../sample/task-parts";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { CheckList } from "./CheckList";
import { registerTaskSubView, type TaskSubView } from "./taskViews";

const world = vi.hoisted(() => ({ opened: vi.fn(async () => {}), issue: null as JiraIssue | null }));
vi.mock("./taskViews", async (load) => ({ ...(await load<object>()), openTaskSubView: world.opened }));
vi.mock("./jira", async (load) => ({ ...(await load<object>()), useKnownTicket: () => world.issue }));

const CRITERIA = ["An order after closing is refused.", "An order at closing time exactly is refused"];
const asks = (acceptance: string[]) => ({ key: "CRT-733", acceptance }) as JiraIssue;

let views: (() => void)[] = [];
beforeEach(() => {
  setNow(at("15:07"));
  vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  views = (["changes", "checks", "flows"] satisfies TaskSubView[]).map((id) =>
    registerTaskSubView({ id, render: () => null }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  world.opened.mockClear();
  world.issue = null;
  for (const gone of views) gone();
  setNow(null);
  useFactory.setState(useFactory.getInitialState(), true);
});

const show = (detail: TaskDetail) => {
  useFactory.setState({ factory: orders([detail]) });
  return render(<CheckList page={{ kind: "task", detail }} />);
};
const region = (name = "Acceptance criteria") => within(screen.getByRole("region", { name }));
const row = (name: RegExp) => screen.getByRole("button", { name });

it("counts what passes, and opens a row to what each agent did", () => {
  show(lateOrders());
  expect(region().getByRole("heading", { level: 2, name: "Acceptance criteria" })).toBeVisible();
  expect(region().getByText("3 of 3 pass")).toBeVisible();
  const first = row(/An order after closing is refused/);
  expect(first).toHaveAttribute("aria-expanded", "false");
  expect(first).toHaveAttribute("data-tooltip", "Show what each agent did");

  fireEvent.click(first);
  expect(first).toHaveAttribute("aria-expanded", "true");
  const built = row(/Built in try B/);
  expect(built).toHaveAttribute("data-tooltip", "Opens Changes");
  fireEvent.click(built);
  expect(world.opened).toHaveBeenCalledWith(52, "changes", { letter: "B", against: null });
  expect(row(/Tested, it passes/)).toHaveAttribute("data-tooltip", "Opens Checks");
});

it("has the failed one open with what came and what should have, until it is closed", () => {
  show(lateOrdersFailed());
  expect(region().getByText("1 of 3 pass, 1 failed")).toBeVisible();
  const failed = row(/An order at closing time exactly/);
  expect(failed).toHaveAttribute("aria-expanded", "true");
  const result = row(/Got 201, expected 409\. Sent back to the Builder/);
  expect(result).toHaveAttribute("data-tooltip", "Opens the flow");
  // Nothing but the result, as nothing else was recorded.
  expect(failed.closest("li")!.querySelectorAll("li")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Show what each agent did" })).toBeNull();
  fireEvent.click(result);
  expect(world.opened).toHaveBeenCalledWith(52, "flows", {
    check: "check-2",
    path: "http/flows/place-an-order.http",
    step: 3,
  });
  // One that was not tried has nothing to open.
  const pending = row(/Open shops still accept orders/);
  expect(pending).toHaveAttribute("aria-disabled", "true");
  expect(pending).not.toHaveAttribute("aria-expanded");

  fireEvent.click(failed);
  expect(failed).toHaveAttribute("aria-expanded", "false");
});

it("shows what was expected beside what the Tester wrote", () => {
  const detail = lateOrdersFailed();
  const said = { note: "The guest sees an empty page", expected: "The guest is told so" };
  show({ ...detail, checks: detail.checks.map((c, i) => (i === 1 ? { ...c, ...said } : c)) });
  expect(screen.getByText("The guest sees an empty page")).toBeVisible();
  expect(screen.getByText("Expected: The guest is told so")).toBeVisible();
  const failed = row(/An order at closing time exactly/).closest("li")!;
  expect([...failed.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
    expect.stringContaining("The guest sees an empty page"),
    "Expected: The guest is told so",
  ]);
});

it("keeps what was recorded on the way to a failure behind a line that is closed at first", () => {
  const detail = lateOrdersFailed();
  const shot = proof("shot", "screenshot", "The page");
  const checks = detail.checks.map((c, i) => (i === 1 ? { ...c, proof: [shot] } : c));
  show({ ...detail, checks });
  expect(screen.queryByText("Built in try A")).toBeNull();
  const before = screen.getByRole("button", { name: "Show what each agent did" });
  expect(before).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(before);
  expect(before).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("Built in try A")).toBeVisible();
  fireEvent.click(document.querySelector('[data-tooltip="Opens the proof"]')!);
  expect(actions.executeAction).toHaveBeenCalledWith("factory.task.proof", { proof: shot });
});

it("names a criterion of the Lead's only when each one of the ticket has its check", () => {
  world.issue = asks(CRITERIA);
  show(lateOrders());
  expect(screen.getAllByText("added by the Lead")).toHaveLength(1);
  expect(row(/Open shops still accept orders/)).toHaveTextContent("added by the Lead");
  cleanup();

  // Another wording of the second one: the Lead may mean the same.
  world.issue = asks([CRITERIA[0]!, "At closing time nothing is accepted"]);
  show(lateOrders());
  expect(screen.queryByText("added by the Lead")).toBeNull();
  cleanup();

  world.issue = null;
  show(lateOrders());
  expect(screen.queryByText("added by the Lead")).toBeNull();
});

it("says what works once it is done, the whole suite last", () => {
  const detail = lateOrders();
  const landing = { version: 8, candidate: "B", suitePassed: 214, suiteTotal: 214 } as TaskDetail["landing"];
  show({ ...detail, card: { ...detail.card, state: "done", version: 8 }, landing });
  const done = region("What works now");
  expect(done.getByRole("heading", { level: 2, name: "What works now" })).toBeVisible();
  expect(done.getByText("3 of 3 pass")).toBeVisible();
  expect(screen.getByRole("region").lastElementChild).toHaveTextContent(
    "Tried again with everything else: 214 of 214 passed",
  );
});

it("names what could not be checked after the merge, and why", () => {
  const detail = lateOrders();
  const unchecked = [{ what: "Three coins: #3 c1", why: "There is no picture to compare with yet." }];
  const landing = { version: 8, candidate: "B", suitePassed: null, suiteTotal: null, unchecked } as never;
  show({ ...detail, card: { ...detail.card, state: "done", version: 8 }, landing });
  const line = region("What works now").getByText(/^Not checked after the merge: Three coins: #3 c1/);
  expect(line).toHaveTextContent("There is no picture to compare with yet.");
});

it("is nothing without criteria", () => {
  const { container } = show({ ...lateOrders(), checks: [] });
  expect(container).toBeEmptyDOMElement();
});

it("lists what a ticket asks for, which becomes the checks of the task only when it is the person's", () => {
  const dossier = { issue: asks(CRITERIA) } as JiraDossier;
  const page = (kind: "assigned" | "following") => {
    const mirror = { kind, key: "CRT-733", status: "To Do" } as never;
    return <CheckList page={{ kind: "ticket", key: "CRT-733", card: card(57, { mirror }), dossier }} />;
  };
  const { rerender } = render(page("assigned"));
  expect(region().getAllByRole("img", { name: "Not started" })).toHaveLength(2);
  expect(region().getByText("They become the task's checks")).toBeVisible();
  expect(region().queryByRole("button")).toBeNull();
  rerender(page("following"));
  expect(screen.queryByText("They become the task's checks")).toBeNull();
});
