import { expect, it } from "vitest";
import { orderPatches } from "../sample/changes";
import { parsePatch } from "./patch";
import { snippetOf } from "./snippet";

it("is at the first change of the code", () => {
  const shown = snippetOf(parsePatch(orderPatches["52:A"]!))!;
  expect(shown.file.path).toBe("src/Orders/OrderService.cs");
  expect(shown.line).toBe(57);
});

it("takes a test when nothing else changed, and nothing when there is no text", () => {
  const files = parsePatch(orderPatches["52:A"]!);
  expect(snippetOf(files.slice(1, 2))?.file.path).toBe("tests/Orders/OrderServiceShould.cs");
  expect(snippetOf([])).toBeNull();
});
