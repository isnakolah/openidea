import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sampleClient } from "../sample/client";
import { currentScene, setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { ChangeRows, movedIn } from "../shared/ui";
import { useFactory } from "../store";
import { changeOf, usePlanDraft } from "./PlanForm";
import { PlanEditor } from "./Plan";

const factory = tableForTwo();
const field = (name: RegExp) => screen.getByLabelText<HTMLTextAreaElement>(name);

beforeEach(() => {
  setScene({ factory });
  useFactory.setState({ factory });
  usePlanDraft.setState({}, true);
});
afterEach(() => {
  cleanup();
  setScene(null);
  vi.restoreAllMocks();
});

it("sends only what was changed, by the revision that was read", async () => {
  const act = vi.spyOn(sampleClient, "act");
  render(<PlanEditor />);
  fireEvent.click(screen.getByRole("button", { name: "Edit the Plan" }));
  fireEvent.change(field(/^In scope/), { target: { value: "Booking\n\n Deposit \nGift cards" } });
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
