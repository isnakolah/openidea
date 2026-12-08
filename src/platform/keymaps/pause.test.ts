import { describe, expect, it } from "vitest";
import { PRESETS, normalizeBinding } from "../keymap";

const ACTIONS = ["agents.togglePause", "agents.stepAgent"];

describe("Pause and Step shortcuts", () => {
  it.each(Object.keys(PRESETS))("%s binds Pause and Step to chords no other action has", (name) => {
    const keymap = PRESETS[name]!;
    for (const action of ACTIONS) {
      const own = keymap[action] ?? [];
      expect(own.length, action).toBeGreaterThan(0);
      const mine = new Set(own.map(normalizeBinding));
      const clashes = Object.entries(keymap).filter(
        ([id, keys]) => id !== action && keys.some((k) => mine.has(normalizeBinding(k))),
      );
      expect(clashes, action).toEqual([]);
    }
  });

  it("leaves Ctrl+Alt (AltGr on many layouts) out of the Windows presets", () => {
    for (const [name, keymap] of Object.entries(PRESETS))
      if (name.endsWith("-windows"))
        for (const action of ACTIONS) expect(keymap[action]!.join(), `${name} ${action}`).not.toMatch(/Ctrl\+Alt/);
  });
});
