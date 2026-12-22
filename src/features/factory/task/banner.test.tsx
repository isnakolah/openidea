import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useDocMeta } from "@/editor/core/model/document";
import type { TaskDetail } from "@/platform/ipc";
import { AGENT_FILE_DECORATIONS, setFileDecorations } from "@/workbench/contributions";
import { tableForTwo } from "../sample/table";
import { INSET, PAY_FOOTER, ROOT } from "../sample/task-files";
import { task44Asked } from "../sample/task-others";
import { task42 } from "../sample/task42";
import { useFactory } from "../store";
import { useLeftOpen, watchQuestions } from "./answers";
import { usePlaceBanner } from "./banner";

vi.mock("@/platform/project", async (load) => ({
  ...(await load<object>()),
  useProject: Object.assign((pick: (s: object) => unknown) => pick({ project: { root: ROOT } }), {
    getState: () => ({ project: { root: ROOT } }),
    subscribe: () => () => {},
  }),
}));

const FILE = `${ROOT}/${PAY_FOOTER}`;
const banner = (path = FILE) => renderHook(() => usePlaceBanner(path)).result.current;
const stand = (detail: TaskDetail, over = {}) =>
  useFactory.setState({ factory: tableForTwo(), openTask: 42, details: new Map([[42, detail]]), ...over });

beforeEach(() => {
  useFactory.setState(useFactory.getInitialState(), true);
  useDocMeta.setState({}, true);
  useLeftOpen.setState({ asked: new Map() });
  setFileDecorations(AGENT_FILE_DECORATIONS, new Map());
});

describe("the line above a file of the worktree", () => {
  it("says that its Builder edits the file only while they do", () => {
    stand(task42("09:30"));
    expect(banner()?.text).toBe("You are in Builder 1’s worktree for #42.");
    setFileDecorations(AGENT_FILE_DECORATIONS, new Map([[FILE, { tooltip: "Changed by Builder 1" }]]));
    expect(banner()?.text).not.toContain("editing");
    setFileDecorations(AGENT_FILE_DECORATIONS, new Map([[FILE, { tooltip: "Builder 1 is editing" }]]));
    expect(banner()?.text).toBe("You are in Builder 1’s worktree for #42. Builder 1 is editing this file now.");
  });

  it("speaks of an unsaved edit only when there is one", () => {
    stand(task42("10:10"));
    expect(banner()?.text).toContain("What you change here is not part of candidate A.");
    useDocMeta.setState({ [FILE]: { dirty: true } as never });
    expect(banner()?.text).toContain("Your unsaved edit is kept and is not part of candidate A.");
  });

  it("names the access given to a shared file", () => {
    stand(task42("10:33"), { following: "Builder-1" });
    expect(banner(`${ROOT}/${INSET}`)?.text).toBe(
      "You are following Builder 1 on #42. This shared file is open to Builder 1 for this attempt only.",
    );
  });
});

describe("an answer that came after leaving", () => {
  const visit = (answeredWhileThere: boolean) => {
    const stop = watchQuestions();
    useFactory.setState({
      factory: tableForTwo(),
      openTask: 44,
      details: new Map([
        [42, task42("10:24")],
        [44, task44Asked(answeredWhileThere)],
      ]),
    });
    useFactory.setState({ openTask: 42 });
    return stop;
  };

  it("is told where the person is now, with the way there, until they went", () => {
    const stop = visit(false);
    expect(banner()?.text).not.toContain("answered");
    useFactory.setState((s) => ({ details: new Map(s.details).set(44, task44Asked(true)) }));
    expect(banner()).toMatchObject({
      text: "Builder 2 answered your question on #44 after you left.",
      actions: [{ label: "Open #44" }],
    });
    useFactory.setState({ openTask: 44 });
    useFactory.setState({ openTask: 42 });
    expect(banner()?.text).not.toContain("answered");
    stop();
  });

  it("is not told again when it was there before they left", () => {
    const stop = visit(true);
    expect(banner()?.text).not.toContain("answered");
    stop();
  });
});
