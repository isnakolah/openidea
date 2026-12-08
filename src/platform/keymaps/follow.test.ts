import { describe, expect, it } from "vitest";
import { PRESETS, normalizeBinding } from "../keymap";

describe("Follow mode shortcut", () => {
  it.each(Object.keys(PRESETS))("%s binds agents.toggleFollow to a chord no other action has", (name) => {
    const keymap = PRESETS[name]!;
    const own = keymap["agents.toggleFollow"] ?? [];
    expect(own.length).toBeGreaterThan(0);
    const mine = new Set(own.map(normalizeBinding));
    const clashes = Object.entries(keymap).filter(
      ([id, keys]) => id !== "agents.toggleFollow" && keys.some((k) => mine.has(normalizeBinding(k))),
    );
    expect(clashes).toEqual([]);
  });

  it("leaves Ctrl+Alt (AltGr on many layouts) out of the Windows presets", () => {
    for (const [name, keymap] of Object.entries(PRESETS))
      if (name.endsWith("-windows")) expect(keymap["agents.toggleFollow"]!.join()).not.toMatch(/Ctrl\+Alt/);
  });
});
