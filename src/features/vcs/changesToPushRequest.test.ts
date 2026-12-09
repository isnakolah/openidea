import { describe, expect, it } from "vitest";
import { requestChangesToPush, underRoot, useChangesToPushRequests } from "./changesToPushRequest";

describe("Changes to push requests", () => {
  it("keeps the latest request per repository, numbered so a repeat reveals again", () => {
    requestChangesToPush("/repo", { only: ["/repo/a.cs"], label: "Commit 1", reveal: null });
    const first = useChangesToPushRequests.getState().byRoot.get("/repo")!;
    requestChangesToPush("/repo", { only: ["/repo/a.cs"], label: "Commit 1", reveal: null });
    const second = useChangesToPushRequests.getState().byRoot.get("/repo")!;
    expect(second).toMatchObject({ only: ["/repo/a.cs"], label: "Commit 1" });
    expect(second.seq).toBeGreaterThan(first.seq);
  });

  it("makes paths relative to the repository, leaving outside ones out", () => {
    expect(underRoot("/repo/", "/repo/src/a.cs")).toBe("src/a.cs");
    expect(underRoot("/repo", "/other/a.cs")).toBeNull();
  });
});
