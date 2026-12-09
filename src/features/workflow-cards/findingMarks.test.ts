import { afterEach, describe, expect, it } from "vitest";
import { marksFor, setFindingMarks, useFindingMarks, type FindingMark } from "./findingMarks";

const mark = (path: string, line: number, n: number): FindingMark => ({
  path,
  line,
  n,
  severity: "major",
  text: `finding ${n}`,
});

afterEach(() => useFindingMarks.setState({ byCard: new Map() }));

describe("finding marks", () => {
  it("keeps each card's open findings until it takes them away", () => {
    setFindingMarks("t\u0000a", [mark("/r/A.cs", 41, 1)]);
    setFindingMarks("t\u0000b", [mark("/r/B.cs", 2, 1)]);
    expect(useFindingMarks.getState().byCard.size).toBe(2);
    setFindingMarks("t\u0000a", []);
    expect([...useFindingMarks.getState().byCard.keys()]).toEqual(["t\u0000b"]);
  });

  it("gives a file its lines once each, in order, whatever the path's slashes", () => {
    const byCard = new Map([
      ["a", [mark("C:\\r\\A.cs", 41, 2), mark("/r/B.cs", 1, 1)]],
      ["b", [mark("C:/r/A.cs", 7, 1), mark("C:/r/A.cs", 41, 9)]],
    ]);
    expect(marksFor(byCard, "C:/r/A.cs").map((m) => [m.line, m.n])).toEqual([
      [7, 1],
      [41, 2],
    ]);
    expect(marksFor(byCard, "/r/other.cs")).toEqual([]);
  });
});
