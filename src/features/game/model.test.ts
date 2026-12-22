import { describe, expect, it } from "vitest";
import { outputText, stepsOf, withLine, type OutputLine } from "./model";

describe("the live game view's model", () => {
  it("reads Claude's key steps and says what is wrong with others", () => {
    expect(
      stepsOf([
        { keys: ["KeyW", "Space"], ms: 500 },
        { keys: [], ms: 1 },
      ]),
    ).toHaveLength(2);
    expect(() => stepsOf([])).toThrow("1 to 20");
    expect(() => stepsOf([{ keys: "KeyW", ms: 5 }])).toThrow("Step 1");
    expect(() =>
      stepsOf([
        { keys: [], ms: 5 },
        { keys: [], ms: 60_000 },
      ]),
    ).toThrow("Step 2");
    expect(() => stepsOf([null])).toThrow("Step 1");
  });

  it("keeps the newest output", () => {
    let lines: OutputLine[] = [];
    for (let i = 0; i < 1200; i++) lines = withLine(lines, { text: `${i}`, error: false });
    expect(lines).toHaveLength(1000);
    expect(lines.at(-1)?.text).toBe("1199");
  });

  it("tells Claude the state, the errors and only the lines it asked for", () => {
    const lines = [
      { seq: 1, text: "old", error: false },
      { seq: 2, text: "boom (Player.cs:7)", error: true },
    ];
    expect(outputText("running", null, lines, 1)).toBe("The game is running.\nERROR boom (Player.cs:7)");
    expect(outputText("exited", "The game quit.", [], 50)).toBe("The game ended. The game quit.\nNo output.");
  });
});
