import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ASSETS, isGameFile, outputText, stepsOf, timeOf, whenBuildFails, withLine, type OutputLine } from "./model";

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

  it("stops at the error only when a person ran their own change", () => {
    expect(whenBuildFails("user")).toBe("stop");
    expect(whenBuildFails("agent")).toBe("keep");
    expect(whenBuildFails("change")).toBe("keep");
  });

  it("builds again for the game's files, not for what a build writes", () => {
    for (const path of ["/g/Player.cs", "/g/Main.tscn", "/g/project.godot", "/g/art/Coin.PNG", "C:\\g\\Coin.cs"])
      expect(isGameFile(path), path).toBe(true);
    for (const path of [
      "/g/.godot/mono/temp/obj/Coin.cs",
      "/g/obj/x.cs",
      "/g/README.md",
      "/g/.godot/imported/coin.tres",
    ])
      expect(isGameFile(path), path).toBe(false);
  });

  it("builds again for every file the importer knows", () => {
    const build = readFileSync("crates/ide-game/src/build.rs", "utf8");
    const list = /const ASSETS: &\[&str\] = &\[([^\]]+)\]/.exec(build)![1]!;
    const imported = [...list.matchAll(/"(\w+)"/g)].map((m) => m[1]!);
    expect(imported.length).toBeGreaterThan(20);
    expect([...ASSETS].sort()).toEqual(imported.sort());
    for (const kind of imported) expect(isGameFile(`/g/art/ship.${kind}`), kind).toBe(true);
  });

  it("says times as a clip's clock", () => {
    expect([0, 12_000, 59_600, 61_000].map(timeOf)).toEqual(["0:00", "0:12", "1:00", "1:01"]);
  });
});
