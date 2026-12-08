import { Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import type { CodeAction } from "@/bindings";
import { inAliasTarget, isAliasSimplify, withoutAliasSimplify } from "./aliasSimplify";

const source = [
  "using App.Models;",
  "",
  "namespace App.Todos;",
  "",
  "using TodoCreateOutcome = Outcome<",
  "    TodoViewModel,",
  "    PersistenceErrors.Duplicate>;",
  "",
  'public sealed class Handler { System.String Name => ""; }',
].join("\n");
const doc = Text.of(source.split("\n"));
const at = (needle: string) => source.indexOf(needle);

describe("Roslyn's simplify-name on a using alias", () => {
  it("knows the alias target from the code around it", () => {
    expect(inAliasTarget(doc, at("Outcome<"))).toBe(true);
    expect(inAliasTarget(doc, at("PersistenceErrors.Duplicate"))).toBe(true);
    expect(inAliasTarget(doc, at("System.String"))).toBe(false);
    expect(inAliasTarget(doc, at("App.Models"))).toBe(false);
  });

  it("drops the hint and its fix there only", () => {
    expect(isAliasSimplify(doc, { code: "IDE0001" }, at("Outcome<"))).toBe(true);
    expect(isAliasSimplify(doc, { code: "IDE0001" }, at("System.String"))).toBe(false);
    expect(isAliasSimplify(doc, { code: "CS0246" }, at("Outcome<"))).toBe(false);
    const actions = [{ title: "Simplify name 'Outcome<…>'" }, { title: "Add braces" }] as CodeAction[];
    expect(withoutAliasSimplify(doc, at("Outcome<"), actions).map((a) => a.title)).toEqual(["Add braces"]);
    expect(withoutAliasSimplify(doc, at("System.String"), actions)).toHaveLength(2);
  });
});
