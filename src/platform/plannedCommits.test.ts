import { describe, expect, it } from "vitest";
import type { WorkflowCard } from "@/bindings";
import { absolutePath, planCommits } from "./plannedCommits";

describe("planned commits", () => {
  const card = (data: unknown, patch: Partial<WorkflowCard> = {}): WorkflowCard => ({
    id: "c",
    kind: "commits",
    state: "active",
    data,
    ...patch,
  });

  it("resolve a card's paths against the session folder", () => {
    expect(absolutePath("/w/repo", "src/a.cs")).toBe("/w/repo/src/a.cs");
    expect(absolutePath("/w/repo/", "./src/a.cs")).toBe("/w/repo/src/a.cs");
    expect(absolutePath("/w/repo", "/abs/a.cs")).toBe("/abs/a.cs");
  });

  it("split the changed files into the commits card's planned commits", () => {
    const cards = [
      card({
        commits: [
          { sha: "abc", subject: "Made already", files: ["a.cs"] },
          { subject: "Add the table", body: "Why", files: ["db/T.sql", "/repo/db/M.cs"] },
          { subject: "Nothing changed here", files: ["gone.cs"] },
          { subject: "Use it", files: ["src/U.cs"] },
        ],
      }),
    ];
    const plan = planCommits(cards, "/repo", ["/repo/db/T.sql", "/repo/db/M.cs", "/repo/src/U.cs", "/repo/x.md"]);
    expect(plan).toEqual({
      commits: [
        { subject: "Add the table", message: "Add the table\n\nWhy", files: ["/repo/db/T.sql", "/repo/db/M.cs"] },
        { subject: "Use it", message: "Use it", files: ["/repo/src/U.cs"] },
      ],
      rest: ["/repo/x.md"],
    });
  });

  it("have no plan without a card that lists files of commits not made", () => {
    expect(planCommits([], "/repo", ["/repo/a"])).toBeNull();
    expect(planCommits([card({ commits: [{ subject: "S", files: 2 }] })], "/repo", ["/repo/a"])).toBeNull();
    expect(
      planCommits([card({ commits: [{ subject: "S", files: ["a"] }] }, { state: "dismissed" })], "/repo", ["/repo/a"]),
    ).toBeNull();
  });
});
