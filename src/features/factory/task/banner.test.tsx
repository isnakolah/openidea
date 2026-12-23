import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useDocMeta } from "@/editor/core/model/document";
import type { TaskDetail } from "@/platform/ipc";
import { tableForTwo } from "../sample/table";
import { PAY_FOOTER, ROOT } from "../sample/task-files";
import { task42 } from "../sample/task42";
import { useFactory } from "../store";
import { usePlaceBanner } from "./banner";

vi.mock("@/platform/project", async (load) => ({
  ...(await load<object>()),
  useProject: Object.assign((pick: (s: object) => unknown) => pick({ project: { root: ROOT } }), {
    getState: () => ({ project: { root: ROOT } }),
    subscribe: () => () => {},
  }),
}));

const FILE = `${ROOT}/${PAY_FOOTER}`;
const banner = (path = FILE) => renderHook(() => usePlaceBanner(path)).result.current?.text;
const stand = (detail: TaskDetail, factory = tableForTwo()) =>
  useFactory.setState({ factory, openTask: 42, details: new Map([[42, detail]]) });

beforeEach(() => {
  useFactory.setState(useFactory.getInitialState(), true);
  useDocMeta.setState({}, true);
});

it("says whose files these are, and nothing about who works there", () => {
  stand(task42("09:30"));
  expect(banner()).toBe("These are the files of #42.");
});

it("calls a task with a ticket by its key", () => {
  const detail = task42("09:30");
  stand({ ...detail, card: { ...detail.card, ticket: "CRT-722" } });
  expect(banner()).toBe("These are the files of CRT-722.");
});

it("says while it is tried out that an edit is not part of it", () => {
  stand(task42("10:10"));
  expect(banner()).toContain("What you change here is not part of what is being tried out now.");
  useDocMeta.setState({ [FILE]: { dirty: true } as never });
  expect(banner()).toContain("Your edit is kept, but is not part of what is being tried out now.");
});

it("is not there in the person's own files", () => {
  const detail = task42("09:30");
  stand({ ...detail, workspace: { ...detail.workspace, path: "/elsewhere" } });
  expect(banner()).toBeUndefined();
});
