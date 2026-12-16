import { beforeEach, expect, it } from "vitest";
import { makeBreakpoint } from "../breakpoints/model";
import { breakpointsOf, removeAllBreakpoints, setFileBreakpoints, stopOnce } from "../breakpoints/store";

const PATH = "/p/Todos.cs";
const shown = () => breakpointsOf(PATH).map((b) => ({ line: b.line, condition: b.condition, enabled: b.enabled }));

beforeEach(() => removeAllBreakpoints());

it("leaves nothing behind on a line without a breakpoint", () => {
  setFileBreakpoints(PATH, [makeBreakpoint(3)]);
  const undo = stopOnce(PATH, 7);
  expect(shown().map((b) => b.line)).toEqual([3, 7]);
  undo();
  expect(shown().map((b) => b.line)).toEqual([3]);
});

it("stops whatever the user's own breakpoint there says, and gives it back as it was", () => {
  setFileBreakpoints(PATH, [makeBreakpoint(7, { enabled: false, condition: "id == 4" })]);
  const undo = stopOnce(PATH, 7);
  expect(shown()).toEqual([{ line: 7, condition: null, enabled: true }]);
  undo();
  expect(shown()).toEqual([{ line: 7, condition: "id == 4", enabled: false }]);
});
