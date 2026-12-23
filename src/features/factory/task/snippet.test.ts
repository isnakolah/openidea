import { expect, it } from "vitest";
import { orderPatches } from "../sample/changes";
import { parsePatch } from "./patch";
import { snippetOf } from "./snippet";

it("shows the first change of the code, with a line around it", () => {
  const shown = snippetOf(parsePatch(orderPatches["52:A"]!))!;
  expect(shown.file.path).toBe("src/Orders/OrderService.cs");
  expect(shown.lines.map((l) => l.kind)).toEqual(["same", "added", "added", "added", "same"]);
  expect(shown.line).toBe(57);
  // Lines from deep inside the file start one step from its edge.
  expect(shown.lines.map((l) => l.text)).toEqual([
    "    var shop = shops.Get(order.ShopId);",
    "    var now = clock.Now;",
    "    if (now > shop.ClosesAt)",
    '        return Refuse("Shop is closed");',
    "    if (shop.IsAway)",
  ]);
});

it("counts a replaced line in the file after the change", () => {
  const shown = snippetOf(parsePatch(orderPatches["52:B:A"]!))!;
  expect(shown.lines.map((l) => l.kind)).toEqual(["same", "removed", "added", "same"]);
  expect(shown.lines.find((l) => l.kind === "added")!.after).toBe(58);
});

it("takes a test when nothing else changed, and nothing when there is no text", () => {
  const files = parsePatch(orderPatches["52:A"]!);
  expect(snippetOf(files.slice(1, 2))?.file.path).toBe("tests/Orders/OrderServiceShould.cs");
  expect(snippetOf([])).toBeNull();
});
