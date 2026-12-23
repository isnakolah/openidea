import { expect, it } from "vitest";
import { statusLine } from "./statusCodes";

it("names a status even when the server doesn't", () => {
  expect(statusLine(404)).toBe("404 Not Found");
  expect(statusLine(422, "Custom")).toBe("422 Custom");
  expect(statusLine(299)).toBe("299");
  expect(statusLine(null)).toBe("");
});
