import { expect, it } from "vitest";
import { withoutName } from "./titles";

it.each([
  ["ORD-733 Refuse orders", "Refuse orders"],
  ["ord-733: Refuse orders", "Refuse orders"],
  ["[ORD-733] Refuse orders", "Refuse orders"],
  ["ORD-733 - Refuse orders", "Refuse orders"],
  ["Refuse orders (ORD-733)", "Refuse orders"],
  ["ORD-733", ""],
  ["ORD-7331 comes first", "ORD-7331 comes first"],
  ["ORD-733-a comes first", "ORD-733-a comes first"],
  ["XORD-733 comes first", "XORD-733 comes first"],
  ["Undo ORD-733 for guests", "Undo ORD-733 for guests"],
])("says the key of “%s” once", (title, rest) => expect(withoutName("ORD-733", title)).toBe(rest));

it("keeps a number, which can be a word of the title, and any title without a name", () => {
  expect(withoutName("#53", "#53 on the menu")).toBe("#53 on the menu");
  expect(withoutName("", "Refuse orders")).toBe("Refuse orders");
});
