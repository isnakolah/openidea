import { expect, it } from "vitest";
import { patches } from "../sample/activity";
import { parsePatch } from "./patch";
import { snippetOf } from "./snippet";

it("shows the first change of the code, with a line around it", () => {
  const shown = snippetOf(parsePatch(patches["52:A"]!))!;
  expect(shown.file.path).toBe("src/Orders/OrderService.cs");
  expect(shown.lines.map((l) => l.kind)).toEqual(["same", "added", "added", "added", "same"]);
  expect(shown.line).toBe(57);
});

it("counts a replaced line in the file after the change", () => {
  const shown = snippetOf(parsePatch(patches["52:B"]!))!;
  expect(shown.lines.map((l) => l.kind)).toEqual(["same", "removed", "added", "same"]);
  expect(shown.lines.find((l) => l.kind === "added")!.after).toBe(58);
});

it("takes a test when nothing else changed, and nothing when there is no text", () => {
  const files = parsePatch(patches["52:A"]!);
  expect(snippetOf(files.slice(1))?.file.path).toBe("tests/Orders/LateOrders.cs");
  expect(snippetOf([])).toBeNull();
});
