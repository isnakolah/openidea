import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { provideNotificationService } from "@/workbench/contributions";
import type { Message } from "@/platform/ipc";
import { lead, member } from "../sample/people";
import { card, leadChange, message, tableForTwo } from "../sample/table";
import { delivery, detailOf } from "../sample/task-parts";
import { useFactory } from "../store";
import { Rail, railItems } from "./Rail";
import { step } from "./testing";
import type { WorkStep } from "./types";

const host = vi.hoisted(() => ({ act: vi.fn(), snapshot: vi.fn(), task: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => host }));
const showStep = vi.hoisted(() => vi.fn());
vi.mock("./store", async (real) => ({ ...(await real<object>()), showStep }));

const late = card(52, { state: "building", people: ["Builder-5"] });
const factory = tableForTwo({
  cards: [late],
  members: [lead, member("builder", 5, { state: "working", task: 52 })],
  decisions: [],
});
const many = (n: number) => Array.from({ length: n }, (_, i) => step(i + 1));
const mine = (id: string, atMs: number, over: Partial<Message> = {}) =>
  message(id, "You", atMs, `@Builder-5 ${id}`, { task: 52, ...over });
const show = (steps: WorkStep[], over: Partial<Parameters<typeof Rail>[0]> = {}) =>
  render(
    <Rail
      factory={factory}
      steps={steps}
      detail={undefined}
      shown={steps.at(-1)?.id ?? null}
      live
      seen={steps.length}
      isGoing
      more={false}
      open={false}
      fixed={false}
      {...over}
    />,
  );
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-follow-step]")];

beforeEach(() => {
  vi.clearAllMocks();
  host.act.mockResolvedValue({ revision: 2, task: null });
  host.snapshot.mockResolvedValue(factory);
  provideNotificationService({ notify: vi.fn() } as never);
  useFactory.setState({ factory });
});
afterEach(() => {
  cleanup();
  useFactory.setState(useFactory.getInitialState(), true);
});

it("puts a head over each stretch, and what was decided and said at its time", () => {
  const steps = [step(1), step(2), step(3, { member: "Tester-2", role: "tester" }), step(4)];
  const detail = detailOf(late, {
    changes: [leadChange("before", 500, "Too early", ""), leadChange("one", 1_500, "One", "")],
    messages: [mine("two", 2_500), message("three", "Lead", 2_600, "Not the person's"), mine("last", 9_000)],
  });
  expect(railItems(steps, detail).map((i) => i.key)).toEqual([
    "h:1",
    "s:1",
    "d:one",
    "s:2",
    "m:two",
    "h:3",
    "s:3",
    "h:4",
    "s:4",
    "m:last",
  ]);
});

it("draws only the rows in view of 2,000 steps", () => {
  show(many(2_000));
  expect(rows().length).toBeGreaterThan(5);
  expect(rows().length).toBeLessThan(100);
});

it("goes to a step, and through them with the arrow keys", () => {
  show(many(5));
  const row = (id: number) => rows().find((r) => r.dataset.followStep === String(id))!;
  row(5).focus();
  fireEvent.keyDown(row(5), { key: "ArrowUp" });
  expect(row(4)).toHaveFocus();
  fireEvent.click(row(4));
  expect(showStep).toHaveBeenCalledWith(4);
});

it("marks what the person has not seen", () => {
  show(many(5), { live: false, shown: 3, seen: 3 });
  expect(screen.getAllByRole("img", { name: "New since you looked" })).toHaveLength(2);
});

it("takes back a decision, unless that is over", async () => {
  const changes = [
    leadChange("one", 1_500, "Left the page as it is", "Why"),
    leadChange("two", 2_500, "Another", "Why", { undoable: false }),
  ];
  show(many(3), { detail: detailOf(late, { changes }) });
  const undo = screen.getAllByRole("button", { name: "Undo This Decision" });
  expect(undo).toHaveLength(1);
  fireEvent.click(undo[0]!);
  await waitFor(() => expect(host.act).toHaveBeenCalledWith({ type: "undoChange", change: "one" }));
});

it("says whether a message was read, without the name in front", () => {
  const messages = [
    mine("One place, please", 1_500, { deliveries: [delivery("Builder-5", "Builder-5", "pickedUp", "15:00")] }),
    mine("And short", 2_500, { deliveries: [delivery("Builder-5", "Builder-5", "queued", "15:01")] }),
  ];
  show(many(3), { detail: detailOf(late, { messages }) });
  const [read, waits] = [...document.querySelectorAll("[data-follow-said]")];
  expect(read).toHaveTextContent(/^One place, pleaseRead$/);
  expect(waits).toHaveTextContent(/^And shortGoes with the next step$/);
});
