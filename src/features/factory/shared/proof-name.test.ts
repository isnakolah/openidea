import { describe, expect, it } from "vitest";
import type { Proof } from "@/platform/ipc";
import { commandName, proofFailed, proofInFull, proofName, proofResult } from "./proof-name";

const proof = (kind: Proof["kind"], title: string, detail: string | null = null) => ({ kind, title, detail }) as Proof;

describe("the name of a run", () => {
  it("is a short command as it is", () => {
    expect(commandName("npm test")).toBe("npm test");
    expect(commandName("cargo test -p shop")).toBe("cargo test -p shop");
  });

  it("is what a long command tests, else its script, else its program", () => {
    const play =
      'mkdir -p .factory-proof && PLAY_JSON=playtests/restart.play.json SHOT_AT=1495 timeout 300 /Applications/Godot.app/Contents/MacOS/Godot --path . --script /tmp/factory-tester-1/runner.gd 2>&1 | grep -E "SHOT|CHECK"; PLAY_JSON=playtests/restart.play.json SHOT_AT=205 Godot';
    expect(commandName(play)).toBe("restart.play.json");
    expect(commandName('bash /tmp/factory-tester-1/run_headless.sh; echo "asset files found (should be 0):"')).toBe(
      "run_headless.sh",
    );
    expect(
      commandName("G=/Applications/Godot.app/Contents/MacOS/Godot; timeout 300 /opt/bin/godot --headless --import"),
    ).toBe("godot");
    expect(commandName("cd web && npm run build -- --mode production --verbose --no-cache")).toBe("npm run build");
    expect(commandName("npx vitest run src/a.test.ts src/b.test.ts src/c.test.ts --reporter dot")).toBe("a.test.ts +2");
  });

  it("leaves other evidence its title and keeps the whole command at hand", () => {
    expect(proofName(proof("log", "Unit tests"))).toBe("Unit tests");
    expect(proofName(proof("screenshot", ".factory-proof/gameover.png"))).toBe("gameover.png");
    expect(proofName(proof("screenshot", "Cart at 360 px"))).toBe("Cart at 360 px");
    expect(proofInFull(proof("log", "a && b.sh"))).toBe("a && b.sh");
    expect(proofInFull(proof("log", "Unit tests"))).toBeUndefined();
  });

  it("says how it went without the commit", () => {
    expect(proofResult(proof("log", "x", "passed, 22.9 s, commit da25a42b"))).toBe("passed · 22.9 s");
    expect(proofFailed(proof("log", "x", "exit code 1, on the merged result"))).toBe(true);
    expect(proofFailed(proof("log", "x", "passed, 1.2 s"))).toBe(false);
  });
});
