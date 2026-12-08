import { describe, expect, it } from "vitest";
import {
  layoutType,
  messageParts,
  missingArguments,
  qualifiedNames,
  ruleDocUrl,
  shortTypeNames,
  typeArguments,
  typeMismatch,
} from "./hoverProblems";

const FROM =
  "VerticalSlice.Kernel.Errors<VerticalSlice.Api.PersistenceErrors.Duplicate, VerticalSlice.Api.PersistenceErrors.SaveFailed>?";
const TO =
  "VerticalSlice.Kernel.Outcome<VerticalSlice.Api.Features.Todos.ViewModels.TodoViewModel, VerticalSlice.Api.PersistenceErrors.Duplicate, VerticalSlice.Api.PersistenceErrors.SaveFailed, VerticalSlice.Kernel.RequestErrors.Invalid>";

describe("hover problems", () => {
  it("reads the two types of a C#, TypeScript or Rust type mismatch", () => {
    expect(typeMismatch(`Cannot implicitly convert type '${FROM}' to '${TO}'`)).toEqual({
      title: "Cannot implicitly convert type",
      from: { label: "From", type: FROM },
      to: { label: "To", type: TO },
    });
    expect(typeMismatch("Type 'string | undefined' is not assignable to type 'string'.")).toMatchObject({
      from: { type: "string | undefined" },
      to: { type: "string" },
    });
    expect(typeMismatch("mismatched types\nexpected `String`, found `&str`")).toMatchObject({
      title: "mismatched types",
      to: { type: "&str" },
    });
    expect(typeMismatch("mismatched types: expected `String`, found `&str`")).toMatchObject({
      from: { label: "Expected", type: "String" },
      to: { label: "Found", type: "&str" },
    });
    expect(typeMismatch("The name 'x' does not exist in the current context")).toBeNull();
  });

  it("splits quoted code out of prose, but not apostrophes", () => {
    expect(messageParts("The name 'x' doesn't exist in `ctx`")).toEqual([
      { kind: "text", text: "The name " },
      { kind: "code", text: "x" },
      { kind: "text", text: " doesn't exist in " },
      { kind: "code", text: "ctx" },
    ]);
  });

  it("shortens qualified names and keeps their full names", () => {
    expect(shortTypeNames(FROM)).toBe("Errors<Duplicate, SaveFailed>?");
    expect(shortTypeNames("std::string::String")).toBe("String");
    expect(qualifiedNames(FROM).get("Errors")).toBe("VerticalSlice.Kernel.Errors");
  });

  it("marks the arguments the source type lacks", () => {
    expect(typeArguments("A<B<C, D>, E>")).toEqual(["B<C, D>", "E"]);
    expect([...missingArguments(FROM, TO)]).toEqual(["TodoViewModel", "Invalid"]);
  });

  it("puts a long type's arguments one per line", () => {
    expect(layoutType("Errors<A, B>")).toBe("Errors<A, B>");
    expect(layoutType(shortTypeNames(TO), 30)).toBe(
      "Outcome<\n    TodoViewModel,\n    Duplicate,\n    SaveFailed,\n    Invalid\n>",
    );
  });

  it("links rule codes to their documentation", () => {
    expect(ruleDocUrl("roslyn", "CS0029")).toBe("https://learn.microsoft.com/dotnet/csharp/misc/cs0029");
    expect(ruleDocUrl("rustc", "E0308")).toBe("https://doc.rust-lang.org/error_codes/E0308.html");
    expect(ruleDocUrl("eslint", "no-unused-vars")).toBe("https://eslint.org/docs/latest/rules/no-unused-vars");
    expect(ruleDocUrl("ts", "2322")).toBeNull();
    expect(ruleDocUrl("x", "Y1", "https://example.com/y1")).toBe("https://example.com/y1");
  });
});
