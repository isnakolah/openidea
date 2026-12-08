import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  respond: vi.fn(async (_id: number, _allow: boolean, _error?: string) => {}),
  open: vi.fn(),
  execute: vi.fn(async (_id: string, _arg?: unknown): Promise<unknown> => undefined),
}));
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<object>()),
  executeActionOrThrow: mocks.execute,
}));
vi.mock("@/workbench/contributions", () => ({ editorService: () => ({ openFile: mocks.open }) }));
import type { McpUiRequest } from "@/bindings";
import { handleMcpRequest } from "./requests";

const stage: McpUiRequest = {
  type: "stageCall",
  taskId: "t1",
  toolUseId: "toolu_1",
  tool: "replace_in_file",
  kind: "edit",
  surface: "editor",
  title: "Edit src/a.rs",
  path: "/w/src/a.rs",
  line: 12,
};

describe("stage before execute", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lets Follow reveal the edit and answers once shown, without opening a focused editor itself", async () => {
    await handleMcpRequest(7, stage, mocks.respond);
    expect(mocks.execute).toHaveBeenCalledWith("agents.stageCall", stage);
    expect(mocks.respond).toHaveBeenCalledWith(7, true);
    expect(mocks.open).not.toHaveBeenCalled();
  });

  it("answers with the error when Follow can't, so the host goes ahead", async () => {
    mocks.execute.mockRejectedValueOnce(new Error("no editor"));
    await handleMcpRequest(8, stage, mocks.respond);
    expect(mocks.respond).toHaveBeenCalledWith(8, false, "no editor");
  });
});
