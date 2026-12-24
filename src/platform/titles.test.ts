import { expect, it } from "vitest";
import { withoutName } from "./titles";

it.each([
  ["CRT-733 Refuse orders", "Refuse orders"],
  ["crt-733: Refuse orders", "Refuse orders"],
  ["[CRT-733] Refuse orders", "Refuse orders"],
  ["CRT-733 - Refuse orders", "Refuse orders"],
  ["Refuse orders (CRT-733)", "Refuse orders"],
  ["CRT-733", ""],
  ["CRT-7331 comes first", "CRT-7331 comes first"],
  ["CRT-733-a comes first", "CRT-733-a comes first"],
  ["XCRT-733 comes first", "XCRT-733 comes first"],
  ["Undo CRT-733 for guests", "Undo CRT-733 for guests"],
])("says the key of “%s” once", (title, rest) => expect(withoutName("CRT-733", title)).toBe(rest));

it("keeps a number, which can be a word of the title, and any title without a name", () => {
  expect(withoutName("#53", "#53 on the menu")).toBe("#53 on the menu");
  expect(withoutName("", "Refuse orders")).toBe("Refuse orders");
});
