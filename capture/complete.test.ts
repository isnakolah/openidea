// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { completeness, everything, floatingFiles, isRepeated, type LeftOut, type Registry } from "./complete.ts";
import { registeredScreens, sceneGroupNames } from "./screens/registered.ts";
import { allScreens, chosen, mistakes, written } from "./screens/index.ts";
import { idOf, wordsOf } from "./screens/screen.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");
const names = sceneGroupNames(read("src/features/factory/sample/scene.ts"));

const registry: Registry = {
  toolWindows: [
    { id: "git", title: "Git" },
    { id: "remote.ports", title: "Ports" },
  ],
  editorKinds: ["diff", "orderList"],
  overlays: ["app.about"],
  settings: [{ id: "editor.general", title: "General" }],
  scenes: names.map((_, i) =>
    i === 0 ? ["Board", "BoardLight", "BoardDark"] : i === 1 ? ["SetupUndoLight"] : [`Scene${i}`],
  ),
};

const folders: string[] = [];
afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true })));

describe("what should be in the list", () => {
  it("has each kind of thing once, without a scene that repeats another", () => {
    const all = everything({ ...registry, scenes: [["Board", "BoardLight", "BoardDark", "SetupUndoLight"]] }, [
      "src/a/Ask.tsx",
    ]);
    expect(all).toEqual([
      "toolWindow:git",
      "toolWindow:remote.ports",
      "editorKind:diff",
      "editorKind:orderList",
      "overlay:app.about",
      "settings:editor.general",
      "scene:Board",
      "scene:SetupUndoLight",
      "file:src/a/Ask.tsx",
    ]);
  });

  it("keeps a light scene that has no other one", () => {
    const all = new Set(["Board", "BoardLight", "OnlyLight", "NightDark"]);
    expect([...all].filter((name) => isRepeated(name, all))).toEqual(["BoardLight"]);
  });

  it("finds the files that open something, and no test", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "capture-"));
    folders.push(root);
    mkdirSync(path.join(root, "src/a/__tests__"), { recursive: true });
    for (const [file, text] of Object.entries({
      "src/a/Ask.tsx": "<Dialog open>",
      "src/a/Pick.tsx": "return <PickerPopup />",
      "src/a/Row.tsx": "onContextMenu={(e) => showContextMenu(e, items)}",
      "src/a/Plain.tsx": "<DialogBody /> hideContextMenu()",
      "src/a/Ask.test.tsx": "<Dialog open>",
      "src/a/__tests__/ask.tsx": "<Dialog open>",
      "src/a/model.ts": "showContextMenu(",
    }))
      writeFileSync(path.join(root, file), text);
    expect(floatingFiles(root)).toEqual(["src/a/Ask.tsx", "src/a/Pick.tsx", "src/a/Row.tsx"]);
  });
});

describe("what is missing", () => {
  const all = ["editorKind:diff", "editorKind:orderList", "overlay:app.about", "file:src/a/Ask.tsx"];

  it("names what is in no screen and has no reason", () => {
    const leftOut: LeftOut = {
      "overlay:app.about": "later: needs a version",
      "file:src/a/Ask.tsx": "Only for developers.",
    };
    const said = completeness(all, [{ covers: ["editorKind:diff"] }, {}], leftOut);
    expect(said).toEqual({ missing: ["editorKind:orderList"], stale: [], later: { overlay: 1 }, leftOut: 2 });
  });

  it("does not take an empty reason, and says what is left out for nothing", () => {
    const said = completeness(all, [{ covers: ["editorKind:diff"] }], {
      "overlay:app.about": " ",
      "editorKind:diff": "later",
      "overlay:gone": "Old.",
    });
    expect(said.missing).toContain("overlay:app.about");
    expect(said.stale).toEqual(["editorKind:diff", "overlay:gone"]);
  });
});

describe("the list", () => {
  it("makes screens of what is registered, except what is left out", () => {
    const screens = registeredScreens(registry, { "toolWindow:git": "later" }, ROOT);
    const ids = screens.map((screen) => screen.id);
    expect(ids).toContain("tool-windows/remote-ports");
    expect(ids).toContain("settings/editor-general");
    expect(ids).toContain(`factory-${idOf(names[0]!)}/board`);
    expect(ids).not.toContain("tool-windows/git");
    expect(ids).not.toContain(`factory-${idOf(names[0]!)}/board-light`);
    // What is made by itself is covered by itself.
    const left = completeness(everything(registry, []), screens, { "toolWindow:git": "later" });
    expect(left.missing).toEqual(["editorKind:diff", "editorKind:orderList", "overlay:app.about"]);
  });

  it("knows the name of each group of scenes, and says so when it does not", () => {
    expect(names.slice(0, 3)).toEqual(["board", "work", "browser"]);
    expect(new Set(names).size).toBe(names.length);
    expect(() => registeredScreens({ ...registry, scenes: [["Board"]] }, {}, ROOT)).toThrow(/sceneGroups has 1 lists/);
  });

  it("has no mistakes, and enough dialogs, popups and menus", () => {
    expect(mistakes(allScreens(registry, {}, ROOT))).toEqual([]);
    expect(written.filter(({ group }) => group === "dialogs" || group === "popups").length).toBeGreaterThanOrEqual(60);
    expect(written.filter(({ group }) => group === "windows")).toHaveLength(10);
  });

  it("notices two screens of one name and a state without its own", () => {
    const [one] = written;
    expect(mistakes([one!, one!])).toEqual([`"${one!.id}" is there twice`]);
    expect(mistakes([{ ...one!, id: "Board" }])[0]).toMatch(/not page\/frame/);
    expect(mistakes([{ ...one!, states: [] }])[0]).toMatch(/no state/);
  });

  it("takes a page, a screen, and nothing that is not there", () => {
    const parts = chosen(written, ["parts"]);
    expect(parts.length).toBeGreaterThan(20);
    expect(parts.every(({ id }) => id.startsWith("parts/"))).toBe(true);
    expect(chosen(written, ["parts/button"]).map(({ id }) => id)).toEqual(["parts/button"]);
    expect(() => chosen(written, ["parts/buton"])).toThrow("parts/buton");
  });

  it("names only files that are there, in the recipes and in left-out.json", () => {
    const leftOut = JSON.parse(read("capture/left-out.json")) as LeftOut;
    const floating = floatingFiles(ROOT).map((file) => `file:${file}`);
    const mine = Object.fromEntries(Object.entries(leftOut).filter(([name]) => name.startsWith("file:")));
    const said = completeness(floating, written, mine);
    expect(said.missing).toEqual([]);
    expect(said.stale).toEqual([]);
    for (const why of Object.values(leftOut)) expect(why.trim()).not.toBe("");
  });

  it("makes ids and titles of the product's names", () => {
    expect(["agentHome", "remote.ports", "NoGit", "JSONFile", "-x-"].map(idOf)).toEqual([
      "agent-home",
      "remote-ports",
      "no-git",
      "json-file",
      "x",
    ]);
    expect(wordsOf("FactoryNewRule")).toBe("Factory new rule");
  });
});
