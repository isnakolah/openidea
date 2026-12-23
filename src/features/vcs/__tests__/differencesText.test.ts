import { expect, it } from "vitest";
import { differencesText } from "../differencesText";

it("counts differences in words that fit one and many", () => {
  expect(differencesText(-1, 1)).toBe("1 difference");
  expect(differencesText(0, 1)).toBe("1 of 1 difference");
  expect(differencesText(-1, 3)).toBe("3 differences");
  expect(differencesText(1, 3)).toBe("2 of 3 differences");
});
