/** The page of a story: its sentence, what is to look as drawn, its sub-tasks, and where it comes from. */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import type { DesignBook, TaskDetail } from "@/platform/ipc";
import { useDesign } from "../design/state";
import { at } from "../sample/people";
import {
  bigStoryOrders,
  bigStoryTasks,
  PICKED_UP,
  PLACE,
  STORY,
  storyDesign,
  storyOrders,
  storyTask,
  TIP_PAGE,
} from "../sample/stories";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { CheckList } from "./CheckList";
import { Details } from "./Details";
import { overviewLines } from "./overviewLines";
import { SubTasks } from "./parts/SubTasks";

vi.mock("../design/state", async (load) => ({ ...(await load<object>()), wantBook: () => {} }));
vi.mock("../design/Picture", () => ({
  FrameTop: ({ frame }: { frame: { id: string } }) => <i data-frame={frame.id} />,
}));

beforeEach(() => {
  setNow(at("15:06"));
  vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  useDesign.setState({ book: storyDesign() });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setNow(null);
  useFactory.setState(useFactory.getInitialState(), true);
  useDesign.setState({ book: undefined });
});

const criteria = (detail: TaskDetail) => {
  useFactory.setState({ factory: storyOrders() });
  render(<CheckList page={{ kind: "task", detail }} />);
  return within(screen.getByRole("region", { name: "Acceptance criteria" }));
};
const line = (page: string) => within(document.querySelector<HTMLElement>(`[data-design="${page}"]`)!);
const said = (detail: TaskDetail) => overviewLines({ kind: "task", detail }, storyOrders(), null).map((l) => l.text);

it("has one line for each design, with its picture and its screens, that opens the design", () => {
  const list = criteria(storyTask());
  expect(list.getByText("0 of 2 pass")).toBeVisible();
  const tip = line(TIP_PAGE).getByRole("button");
  expect(tip).toHaveTextContent("Tip at checkout looks as drawn2 screens");
  expect(tip.querySelector("[data-frame]")).toHaveAttribute("data-frame", `${TIP_PAGE}/checkout`);
  expect(line(PLACE).getByRole("button")).toHaveTextContent("1 screen");
  fireEvent.click(tip);
  expect(actions.executeAction).toHaveBeenCalledWith("factory.design.open", { page: TIP_PAGE });
});

it("opens the comparison once a design is built", () => {
  const passed = storyTask(PICKED_UP, ["passed"]);
  expect(criteria(passed).getByText("1 of 2 pass")).toBeVisible();
  const place = line(PLACE).getByRole("button");
  expect(place).toHaveAttribute("data-tooltip", "Compare with What Was Built");
  fireEvent.click(place);
  expect(actions.executeAction).toHaveBeenCalledWith("factory.design.decide", { page: PLACE, step: "built" });
});

it("leads to the built screen when the design has left Coming Next, and nowhere when it is gone", () => {
  const book = storyDesign();
  const pages = book.pages.filter((p) => p.id !== PLACE && p.id !== TIP_PAGE);
  const left: DesignBook["left"] = [
    { page: PLACE, title: "Where Pay goes", why: "built", became: ["booking/checkout"], task: null, on: "2026-12-22" },
  ];
  useDesign.setState({ book: { ...book, pages, left } });
  criteria(storyTask());
  fireEvent.click(line(PLACE).getByRole("button"));
  expect(actions.executeAction).toHaveBeenCalledWith("factory.design.open", { page: "booking" });
  const gone = line(TIP_PAGE).getByRole("button");
  expect(gone).toHaveTextContent("Tip at checkout");
  expect(gone).toHaveAttribute("aria-disabled", "true");
});

it("says when it is done, by how many designs it has", () => {
  const both = storyTask();
  expect(said(both)).toEqual(["Nothing built yet. It is done when both designs look as drawn."]);
  const story = both.story!;
  const [first] = story.designs;
  expect(said({ ...both, story: { ...story, designs: [first!] } })).toEqual([
    "Nothing built yet. It is done when the design looks as drawn.",
  ]);
  expect(said({ ...both, story: { ...story, designs: [first!, first!, first!] } })).toEqual([
    "Nothing built yet. It is done when all 3 designs look as drawn.",
  ]);
  expect(said(bigStoryTasks()[STORY]!)).toEqual([
    "Nothing built yet. Each sub-task is done when its designs look as drawn.",
  ]);
});

it("lists the sub-tasks of a big one instead, each with its designs", () => {
  useFactory.setState({ factory: bigStoryOrders() });
  const detail = bigStoryTasks()[STORY]!;
  render(
    <>
      <SubTasks detail={detail} />
      <CheckList page={{ kind: "task", detail }} />
    </>,
  );
  const list = within(screen.getByRole("region", { name: "Sub-tasks" }));
  expect(list.getByText("0 of 5 done, 45 designs")).toBeVisible();
  const [first, second] = list.getAllByRole("button");
  expect(first).toHaveTextContent("Finding us");
  expect(first).toHaveTextContent("0/10");
  expect(second).toHaveTextContent(`waits for #${STORY + 1}`);
  expect(screen.queryByRole("region", { name: "Acceptance criteria" })).toBeNull();
  fireEvent.click(second!);
  expect(actions.executeAction).toHaveBeenCalledWith("factory.task.open", { task: STORY + 2 });
});

it("says in the details that it is a story, of which feature, and who approved it", async () => {
  useFactory.setState({ factory: storyOrders() });
  render(<Details page={{ kind: "task", detail: storyTask() }} over={false} onClose={() => {}} />);
  await act(async () => {});
  const design = within(screen.getByRole("region", { name: "Design" }));
  expect(design.getByRole("img", { name: "Story" })).toBeInTheDocument();
  expect(design.getByText("You, 14:03")).toBeVisible();
  fireEvent.click(design.getByRole("button", { name: "Pay and tip" }));
  expect(actions.executeAction).toHaveBeenCalledWith("factory.design.open", { feature: "pay" });
});
