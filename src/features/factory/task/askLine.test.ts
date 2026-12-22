import { afterEach, expect, it, vi } from "vitest";
import { setDraft, useFactory } from "../store";
import { activityOf, boxPlace, setActivity, useActivity } from "./activityState";
import { askTeamAboutLine } from "./askLine";

const opened = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("./taskViews", () => ({ openTaskSubView: opened }));

afterEach(() => {
  useFactory.setState(useFactory.getInitialState(), true);
  useActivity.setState({ tasks: {}, focus: null });
  opened.mockClear();
});

const PATH = "src/Orders/OrderService.cs";

it("puts the line in the task's message box, for the team, and shows the box", () => {
  setActivity(52, { to: "jira" });
  askTeamAboutLine({ task: 52, path: PATH, line: 63 });
  expect(useFactory.getState().drafts[boxPlace(52)]).toBe(`\`${PATH}:63\`: `);
  expect(activityOf(52).to).toBe("team");
  expect(useActivity.getState().focus?.task).toBe(52);
  expect(opened).toHaveBeenCalledWith(52, null);
});

it("keeps what is written there, and names a line only once", () => {
  setDraft(boxPlace(52), "Two things.");
  askTeamAboutLine({ task: 52, path: PATH, line: 63, before: true });
  askTeamAboutLine({ task: 52, path: PATH, line: 63, before: true });
  expect(useFactory.getState().drafts[boxPlace(52)]).toBe(`Two things.\n\`${PATH}:63\` before the change: `);
});
