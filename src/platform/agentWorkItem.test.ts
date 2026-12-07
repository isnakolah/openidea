import { describe, expect, it } from "vitest";
import { agentRunLabel, workItemKey } from "./agentWorkItem";

describe("workItemKey", () => {
  it("names issues by their number", () => {
    expect(workItemKey("agent/8447-fix-crash")).toBe("#8447");
    expect(workItemKey("fix/8423-windows-recompile")).toBe("#8423");
    expect(workItemKey("1234")).toBe("#1234");
  });

  it("names tickets by their key", () => {
    expect(workItemKey("eng-212")).toBe("ENG-212");
    expect(workItemKey("feat/eng-212-login-page")).toBe("ENG-212");
    expect(workItemKey("PROJ2-7_hotfix")).toBe("PROJ2-7");
  });

  it("keeps other branches as they are", () => {
    expect(workItemKey("feat/hover-card")).toBe("feat/hover-card");
    expect(workItemKey("main")).toBe("main");
    expect(workItemKey(" release/v2 ")).toBe("release/v2");
    expect(workItemKey("agent/auto-3")).toBe("agent/auto-3");
  });
});

describe("agentRunLabel", () => {
  it("puts the work item first", () => {
    expect(agentRunLabel("cargo nextest", "#8447")).toBe("#8447 · cargo nextest");
    expect(agentRunLabel("cargo nextest", null)).toBe("cargo nextest");
  });
});
