import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { FactorySnapshot, TaskDetail } from "@/platform/ipc";
import * as contributions from "@/workbench/contributions";
import { wrongRepositoryScenes } from "../../sample/scenes/wrongRepository";
import { setNow } from "../../shared/format";
import { useFactory } from "../../store";
import { WrongRepository } from "./WrongRepository";

const host = vi.hoisted(() => ({ act: vi.fn(), snapshot: vi.fn(), task: vi.fn() }));
vi.mock("../../client", () => ({ factoryClient: () => host }));

const RECEIPT = { revision: 2, task: null, message: null, made: null, next: null, repeated: false };
let notify: ReturnType<typeof vi.fn>;

beforeEach(() => {
  host.act.mockResolvedValue(RECEIPT);
  host.snapshot.mockImplementation(async () => useFactory.getState().factory);
  notify = vi.fn();
  vi.spyOn(contributions, "notifications").mockReturnValue({ notify } as never);
  vi.spyOn(actions, "executeAction").mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  setNow(null);
  useFactory.setState(useFactory.getInitialState(), true);
});

type Change = { factory?: Partial<FactorySnapshot>; detail?: Partial<TaskDetail> };

function show(scene = "ReposWrong", { factory, detail }: Change = {}) {
  const made = wrongRepositoryScenes[scene]!();
  useFactory.setState({ factory: { ...made.factory!, ...factory } });
  render(<WrongRepository page={{ kind: "task", detail: { ...made.tasks![59]!, ...detail } }} />);
}

const region = () => screen.getByRole("region", { name: "In the wrong repository" });
const button = (name: string) => screen.getByRole("button", { name });
const sent = () => host.act.mock.calls.map(([action]) => action as Record<string, unknown>);

it("says why, what shows it, and what is written so far", () => {
  show();
  expect(screen.getByRole("heading", { name: "This belongs in payments" })).toBeVisible();
  expect(region()).toHaveTextContent("where the deposit is taken off twice");
  expect(region()).toHaveTextContent("src/Payments/Charges/ChargeTotal.cs:28 payments: takes the deposit off");
  expect(region()).toHaveTextContent(
    "Written in orders so far: 2 files, +18 −3. Kept until the work in payments has landed.",
  );
});

it("does not take a folder nobody could count for an empty one", () => {
  show("ReposWrongUncounted");
  expect(region()).toHaveTextContent("What was written in orders is kept.");
  expect(region()).not.toHaveTextContent("0 files");
});

it("opens what is written", () => {
  show();
  fireEvent.click(button("Look at what was written in orders"));
  expect(actions.executeAction).toHaveBeenCalledWith("factory.task.changes", { task: 59 });
});

it.each([
  ["Move It to payments", { type: "moveTask", task: 59, repository: "payments" }, true],
  ["It Needs Both", { type: "needsBoth", task: 59, repository: "payments" }, true],
  ["Stay in orders", { type: "stayHere", task: 59 }, false],
])("%s", async (name, action, undoes) => {
  show();
  fireEvent.click(button(name));
  await waitFor(() => expect(notify).toHaveBeenCalledOnce());
  expect(sent()).toEqual([action]);
  const undo = notify.mock.calls[0]![0].actions?.[0];
  expect(!!undo).toBe(undoes);
  if (!undo) return;
  await act(async () => undo.run());
  expect(sent()[1]).toEqual({ type: "moveTask", task: 59, repository: "home" });
});

it("sends one answer, however often it is pressed, and says nothing when it is refused", async () => {
  let fail = (_: unknown) => {};
  host.act.mockReturnValue(new Promise((_, no) => (fail = no)));
  show();
  fireEvent.click(button("Move It to payments"));
  fireEvent.click(button("Stay in orders"));
  expect(sent()).toHaveLength(1);
  await act(async () => fail(new Error("It changed")));
  expect(notify.mock.calls.every(([n]) => n.level === "error")).toBe(true);
  expect(region()).toBeVisible();
});

it("can't be answered while the computer is not connected", () => {
  const { host: of } = wrongRepositoryScenes.ReposWrong!().factory!;
  show("ReposWrong", { factory: { host: { ...of, connected: false } } });
  expect(button("Move It to payments")).toBeDisabled();
});

it("says in one line that it was moved, and nothing in a task nobody moved", () => {
  const made = wrongRepositoryScenes.ReposWrong!();
  const detail = made.tasks![59]!;
  const [asked] = detail.decisions;
  const moved = { ...asked!, state: "answered" as const, answer: "move", answeredMs: asked!.askedMs + 300_000 };
  const card = { ...detail.card, repository: "payments", state: "building" as const };
  show("ReposWrong", { factory: { decisions: [] }, detail: { card, decisions: [moved] } });
  expect(screen.getByText(/by you, 14:31/)).toHaveTextContent("Moved to payments by you, 14:31.");
  cleanup();
  show("ReposWrong", { factory: { decisions: [] }, detail: { decisions: [] } });
  expect(document.body).toHaveTextContent(/^$/);
});
