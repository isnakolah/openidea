import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import { codeBlockActions } from "./codeBlockActions";

const runLines = vi.fn();
let dispose: () => void;
beforeEach(() => {
  runLines.mockReset();
  dispose = registerAction({ id: "terminal.runLines", title: "Run Lines in Terminal", run: runLines });
});
afterEach(() => dispose());

const action = (id: string) => codeBlockActions.find((a) => a.id === id)!;
const run = (id: string, arg: unknown) => action(id).run({ ctx: {} as never, arg });

it("runs a shell block in a new terminal tab named after its first command", async () => {
  await run("agents.codeBlock.runInTerminal", { lang: "console", code: "$ git status\nclean\n$ ls", cwd: "/wt" });
  expect(runLines).toHaveBeenCalledWith(
    expect.objectContaining({
      arg: { lines: ["git status", "ls"], name: "git status", cwd: "/wt", paste: false },
    }),
  );
});

it("pastes without running, in the project root when the session has no folder", async () => {
  await run("agents.codeBlock.pasteInTerminal", { lang: "bash", code: "make", cwd: "" });
  expect(runLines).toHaveBeenCalledWith(
    expect.objectContaining({ arg: { lines: ["make"], name: "make", cwd: undefined, paste: true } }),
  );
});

it("ignores blocks that are not shell commands", async () => {
  await run("agents.codeBlock.runInTerminal", { lang: "ts", code: "const a = 1;", cwd: "/wt" });
  await run("agents.codeBlock.runInTerminal", undefined);
  expect(runLines).not.toHaveBeenCalled();
});
