import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { ProjectInfo } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { workScenes } from "../sample/board";
import { sampleClient } from "../sample/client";
import { currentScene, setScene } from "../sample/scene";
import { at } from "../sample/people";
import { leadChange, tableForTwo } from "../sample/table";
import { ChangeRows, movedIn } from "../shared/ui";
import { useFactory } from "../store";
import { changeOf, usePlanDraft } from "./PlanForm";
import { PlanEditor } from "./Plan";
import { usePlanView } from "./planView";

const factory = tableForTwo();
const field = (name: RegExp) => screen.getByLabelText<HTMLTextAreaElement>(name);

beforeEach(() => {
  setScene({ factory });
  useFactory.setState({ factory });
  usePlanDraft.setState({}, true);
  usePlanView.setState({ view: "plan" });
});
afterEach(() => {
  cleanup();
  setScene(null);
  useProject.setState({ project: null });
  vi.restoreAllMocks();
});

it("lists the team's own tasks, not the tickets and reviews the board shows beside them", () => {
  const { factory: orders } = workScenes.Main!();
  useFactory.setState({ factory: orders });
  render(<PlanEditor />);
  expect(screen.getByText("Waiting list")).toBeTruthy();
  for (const other of ["Refund report for shops", "Show allergens on the menu"])
    expect(screen.queryByText(other)).toBeNull();
});

it("offers to make the project a factory, by the name the command has", () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  useProject.setState({ project: { name: "orders" } as ProjectInfo });
  useFactory.setState({ factory: null });
  render(<PlanEditor />);
  fireEvent.click(screen.getByRole("button", { name: "Make orders a Factory" }));
  expect(run).toHaveBeenCalledWith("factory.setup.enable");
});

it("calls a task by its Jira key, in its row, its buttons and what it waits for", () => {
  useFactory.setState({ factory: workScenes.Main!().factory });
  render(<PlanEditor />);
  const row = within(screen.getByText("Email confirmation").closest("li")!);
  expect(row.getByRole("button", { name: /^CRT-719\s?Email confirmation$/ })).toBeTruthy();
  expect(row.getByText("After CRT-733")).toBeTruthy();
  for (const name of ["Move CRT-719 Up", "Move CRT-719 Down", "Edit CRT-719"])
    expect(row.getByRole("button", { name })).toBeTruthy();
  expect(document.body.textContent).toContain("#49");
  expect(document.body.textContent).not.toContain("#CRT");
});

it("leads from the earlier look-backs to the newest one, in Health", async () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(undefined as never);
  useFactory.setState({ factory: workScenes.Main!().factory });
  render(<PlanEditor />);
  fireEvent.click(screen.getByRole("button", { name: "Retrospective" }));
  expect(await screen.findByText(/^The newest one is in Health\./)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open Health" }));
  expect(run).toHaveBeenCalledWith("factory.manage.retro");
});

it("sends only what was changed, by the revision that was read", async () => {
  const act = vi.spyOn(sampleClient, "act");
  render(<PlanEditor />);
  fireEvent.click(screen.getByRole("button", { name: "Edit the Plan" }));
  fireEvent.change(field(/^What you will be able to do/), { target: { value: "Booking\n\n Deposit \nGift cards" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
  const sent = act.mock.calls[0]![0];
  expect(sent).toMatchObject({ type: "setPlan", revision: factory.plan.revision });
  expect(sent).toMatchObject({ change: { inScope: ["Booking", "Deposit", "Gift cards"], outcome: null, text: null } });
  expect(currentScene()!.factory!.plan.revision).toBe(factory.plan.revision + 1);
});

it("keeps what was typed when the plan changed meanwhile, and shows the newer one", async () => {
  render(<PlanEditor />);
  fireEvent.click(screen.getByRole("button", { name: "Edit the Plan" }));
  fireEvent.change(field(/^Outcome/), { target: { value: "Mine" } });
  const newer = { ...factory, plan: { ...factory.plan, revision: 9, outcome: "Theirs", riskiest: "New risk" } };
  currentScene()!.factory = newer;
  // The window has not heard of it yet: the factory refuses, and the newer plan comes in.
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(field(/^Outcome/).value).toBe("Mine");
  expect(screen.getByText("Theirs")).toBeTruthy();
  expect(field(/^Riskiest/).value).toBe("New risk");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save" }).disabled).toBe(true);

  fireEvent.click(screen.getByRole("button", { name: "Keep Mine and Go On" }));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(currentScene()!.factory!.plan).toMatchObject({ outcome: "Mine", riskiest: "New risk" }));
});

it("shows what keeps a line from holding, and lets the person leave it", async () => {
  const defect = {
    id: "d1",
    line: "Deposit",
    what: "The amount is cut off on a small phone.",
    expected: null,
    task: 42,
    by: "Tester-1",
    atMs: 1,
    state: "open" as const,
    fix: null,
    note: null,
  };
  const extra = { ...defect, id: "d2", line: null, what: "The logo is not a link." };
  const now = { ...factory, plan: { ...factory.plan, defects: [defect, extra] } };
  setScene({ factory: now });
  useFactory.setState({ factory: now });
  const act = vi.spyOn(sampleClient, "act");
  render(<PlanEditor />);
  expect(screen.getByText(/The amount is cut off/).closest("li")!.textContent).toContain("Deposit");
  expect(screen.getByText("The logo is not a link.")).toBeTruthy();
  // An extra holds nothing up, so there is nothing to leave.
  fireEvent.click(screen.getByRole("button", { name: "Leave It As It Is" }));
  await waitFor(() => expect(act).toHaveBeenCalledWith({ type: "waiveDefect", defect: "d1", note: null }));
});

it("does not send a field typed back to what it was", () => {
  const change = changeOf(factory.plan, { outcome: `${factory.plan.outcome} `, later: factory.plan.later.join("\n") });
  expect(Object.values(change).every((v) => v === null)).toBe(true);
});

it("draws each changed line, and an order as what moved", () => {
  expect(movedIn({ before: "#47, #52, #53", after: "#47, #53, #52" })).toEqual([
    ["#53", "#47"],
    ["#52", "#53"],
  ]);
  const { container } = render(
    <ChangeRows
      change={{ before: "Staff view · Large\nPriority: High", after: "Staff view · Medium\nPriority: High" }}
    />,
  );
  expect(container.querySelectorAll("del")).toHaveLength(1);
  expect(container.querySelectorAll("ins")).toHaveLength(1);
  expect(container.textContent).not.toContain("Priority");
});

it("has what the Lead changed as a quiet line in the row of its task, taken back with an icon", async () => {
  const base = tableForTwo();
  const { id } = base.cards.find((c) => c.state === "planned")!;
  const changes = [
    leadChange("c1", at("09:20"), `Changed #${id}: goal`, "The shops asked for it.", {
      task: id,
      before: "Old",
      after: "New",
    }),
    leadChange("c2", at("09:10"), "Raised the memory limit", "Two builds run at once now, and both need room.", {
      task: null,
    }),
    leadChange("c0", at("08:00"), "An older one", "", { task: null, undone: true }),
  ];
  const shown = { ...base, plan: { ...base.plan, changes } };
  setScene({ factory: shown });
  useFactory.setState({ factory: shown });
  const send = vi.spyOn(sampleClient, "act");
  render(<PlanEditor />);
  const lines = () => [...document.querySelectorAll<HTMLElement>("[data-decided]")];
  expect(lines()).toHaveLength(2);
  const [own, general] = lines();
  // The row it stands in says which task it is.
  expect(own!.closest("li")).toHaveTextContent(`#${id}`);
  expect(own).not.toHaveTextContent(`#${id}`);
  expect(general).toHaveTextContent("Raised the memory limit");
  const undo = within(own!).getByRole("button", { name: /^Undo: / });
  expect(undo).toHaveAttribute("data-tooltip", "Undo");
  expect(undo).toHaveTextContent("");
  fireEvent.click(undo);
  await waitFor(() => expect(send).toHaveBeenLastCalledWith({ type: "undoChange", change: "c1" }));
  const undone = {
    ...shown,
    plan: { ...shown.plan, changes: changes.map((c) => ({ ...c, undone: c.undone || c.id === "c1" })) },
  };
  useFactory.setState({ factory: undone });
  await waitFor(() => expect(lines()[0]).toHaveTextContent("Undone"));
  await waitFor(() => expect(lines()[0]).toHaveFocus());
});
