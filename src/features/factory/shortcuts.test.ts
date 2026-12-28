/** Shortcuts as the version with records of format 1 stored them. */
import { afterEach, beforeEach, expect, it } from "vitest";
import { applyKeymapSettings, bindingsFor, PRESETS, useKeymap } from "@/platform/keymap";

/** Each action it gave a key to, with that key on a Mac and elsewhere. */
const BOUND: Record<string, [string[], string[]]> = {
  "factory.board.open": [["Meta+1"], ["Alt+1"]],
  "factory.message": [["Meta+L"], ["Ctrl+L"]],
  "factory.task.back": [["Meta+["], ["Ctrl+Alt+Left"]],
  "factory.design.makeTask": [["Meta+Enter"], ["Ctrl+Enter"]],
  "factory.design.actualSize": [["Meta+0"], ["Ctrl+0"]],
  "factory.design.zoomIn": [["Meta+="], ["Ctrl+="]],
  "factory.design.zoomOut": [["Meta+-"], ["Ctrl+-"]],
  "factory.design.renamePage": [
    ["F2", "Shift+F6"],
    ["F2", "Shift+F6"],
  ],
  "factory.design.removePage": [["Backspace", "Delete"], ["Delete"]],
  "factory.design.pageUp": [["Alt+Shift+Up"], ["Alt+Shift+Up"]],
  "factory.design.pageDown": [["Alt+Shift+Down"], ["Alt+Shift+Down"]],
  "factory.design.nextState": [["Alt+."], ["Alt+."]],
  "factory.design.previousState": [["Alt+,"], ["Alt+,"]],
};

const before = useKeymap.getState();
beforeEach(() => useKeymap.setState({ preset: "intellij-macos", overrides: {}, extensions: {} }));
afterEach(() => useKeymap.setState(before, true));

it("still has every action a key could be given to, under the same id", () => {
  const sources = import.meta.glob<string>(["./**/*.ts", "./**/*.tsx", "!./**/*.test.*", "!./sample/**"], {
    query: "?raw",
    import: "default",
    eager: true,
  });
  const all = Object.values(sources).join("\n");
  const ids = [...Object.keys(BOUND), "factory.browser.reload", "factory.standup.open", "factory.pause"];
  expect(ids.filter((id) => !all.includes(`id: "${id}"`))).toEqual([]);
});

it("keeps the keys it had by default", () => {
  for (const [id, [mac, other]] of Object.entries(BOUND)) {
    expect([id, PRESETS["intellij-macos"]![id]]).toEqual([id, mac]);
    expect([id, PRESETS["intellij-windows"]![id]]).toEqual([id, other]);
  }
});

it("reads the person's own keys, those they took away, and a keymap of their own", () => {
  applyKeymapSettings("intellij-macos", { "factory.message": ["Meta+J"], "factory.task.back": [] }, {});
  expect(bindingsFor("factory.message")).toEqual(["Meta+J"]);
  expect(bindingsFor("factory.task.back")).toEqual([]);
  expect(bindingsFor("factory.board.open")).toEqual(["Meta+1"]);

  const mine = { name: "Mine", parent: "intellij-macos", overrides: { "factory.board.open": ["Shift+Meta+1"] } };
  applyKeymapSettings("custom.mine", {}, { "custom.mine": mine });
  expect(bindingsFor("factory.board.open")).toEqual(["Shift+Meta+1"]);
  expect(bindingsFor("factory.message")).toEqual(["Meta+L"]);
});
