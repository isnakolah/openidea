import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as files from "./files";
import { useFlowText } from "./flowText";
import { apiFile, fakeBackend, openProject } from "./testProject";

let back: ReturnType<typeof fakeBackend>;
const file = apiFile("http/flows/a.http", "one");
const write = vi.spyOn(files, "writeText");

beforeEach(() => {
  vi.useFakeTimers();
  back = fakeBackend();
  write.mockReset();
  write.mockResolvedValue();
  openProject({ flows: [file] });
});
afterEach(() => {
  vi.useRealTimers();
  back.restore();
});

it("writes once typing pauses, with the last text", async () => {
  const { result } = renderHook(() => useFlowText(file.path));
  act(() => result.current.change("two"));
  act(() => result.current.change("three"));
  expect(result.current.text).toBe("three");
  expect(write).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(write.mock.calls).toEqual([[file.path, "three"]]);
});

it("undoes and redoes a change at a time", () => {
  const { result } = renderHook(() => useFlowText(file.path));
  act(() => result.current.change("two"));
  act(() => result.current.change("three"));
  act(() => result.current.undo());
  expect(result.current.text).toBe("two");
  act(() => result.current.undo());
  act(() => result.current.undo());
  expect(result.current.text).toBe("one");
  act(() => result.current.redo());
  expect(result.current.text).toBe("two");
});

it("writes what is waiting before a run, and when its tab closes", async () => {
  const { result, unmount } = renderHook(() => useFlowText(file.path));
  act(() => result.current.change("two"));
  await act(() => result.current.flush());
  expect(write.mock.calls).toEqual([[file.path, "two"]]);
  act(() => result.current.change("three"));
  unmount();
  expect(write.mock.calls.at(-1)).toEqual([file.path, "three"]);
});
