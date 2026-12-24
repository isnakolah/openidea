import { describe, expect, it } from "vitest";
import { failureOf, saidBy } from "./failure";
import { emptyStep } from "./flowFile";
import { exchange, result } from "./testProject";

const step = emptyStep({
  checks: [
    { subject: "status", op: "is", value: "200" },
    { subject: "total", op: "is", value: "42" },
  ],
});
const failed = (more: Parameters<typeof result>[0]) => result({ state: "failed", ...more });
const check = (name: string, message: string | null = null) => ({ name, passed: false, message });

describe("why a step failed", () => {
  it("says the status it wanted, the one it got and what the API said", () => {
    expect(
      failureOf(failed({ status: 500, checks: [check("Status is 200")] }), step, exchange(500, { title: "Broken" })),
    ).toEqual({ says: "Expected 200, the API answered 500.", detail: "The API said: Broken" });
  });
  it("prefers the error the server logged", () => {
    const f = failureOf(
      failed({ status: 500, checks: [check("Status is 200")] }),
      step,
      exchange(500, {}),
      "No such table",
    );
    expect(f?.detail).toBe("The API said: No such table");
  });
  it("says a field's value beside the one expected", () => {
    expect(failureOf(failed({ checks: [check("total is 42")] }), step, exchange(200, { total: 41 }))).toEqual({
      says: "total is 41, expected 42.",
      detail: null,
    });
  });
  it("names a variable without a value", () => {
    const f = failureOf(
      failed({ status: null, error: "unresolved variable(s): orderId (no environment selected)" }),
      step,
      null,
    );
    expect(f?.says).toBe("orderId has no value, so it wasn't sent.");
  });
  it("gives a check written by hand its own words", () => {
    expect(failureOf(failed({ checks: [check("Totals add up", "off by 1")] }), step, exchange(200, {}))).toEqual({
      says: "Totals add up failed.",
      detail: "off by 1",
    });
  });
  it("leaves an API that isn't running to its banner, and a step that passed alone", () => {
    expect(failureOf(failed({ status: null, error: "tcp connect error: Connection refused" }), step, null)).toBeNull();
    expect(failureOf(result(), step, null)).toBeNull();
  });
});

it("reads the sentence of an error answer, never a page", () => {
  expect(saidBy(exchange(400, { error: { message: "Too many" } }))).toBe("Too many");
  expect(saidBy(exchange(500, "<html>…"))).toBeNull();
  expect(saidBy(exchange(400, "Bad\nmore"))).toBe("Bad");
});
