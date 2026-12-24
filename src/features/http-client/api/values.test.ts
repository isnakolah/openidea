import { describe, expect, it } from "vitest";
import { parseFlow } from "./flowFile";
import type { StepRun } from "./flowRun";
import { newRun } from "./runs";
import { exchange, result } from "./testProject";
import { HIDDEN, passName, valuesOf, whereFrom, withValues } from "./values";

const { steps } = parseFlow(`### Place an order
POST {{host}}/orders

> {%
client.global.set("orderId", response.body.id);
client.global.set("ticket", response.body.accessToken);
%}

### Read it back
GET {{host}}/orders/{{orderId}}?note={{note}}
X-Ticket: {{ticket}}
`);
const ran = (step: number, startedMs: number, more: Parameters<typeof result>[0] = {}): StepRun => ({
  run: newRun({ id: `r${startedMs}`, startedMs, steps: [] } as never),
  step,
  result: result(more),
  live: false,
});
const ANSWER = { a: exchange(201, { id: "o-7", accessToken: "s3cret" }), b: exchange(201, { id: "o-8" }) };

describe("the values a step reads", () => {
  it("are missing until something ran, and say where they will come from", () => {
    const v = valuesOf(steps, 1, [null, null], {});
    expect(v.get("orderId")).toEqual({ name: "orderId", text: null, from: 0, secret: false });
    expect(whereFrom(v.get("orderId")!, steps)).toBe("from 1, Place an order");
    expect(whereFrom(v.get("note")!, steps)).toBe("nothing sets it");
  });
  it("come from the answer of the step that passes them on", () => {
    const v = valuesOf(steps, 1, [ran(0, 1, { exchange: "a" }), null], ANSWER);
    expect(v.get("orderId")!.text).toBe("o-7");
  });
  it("are the ones the last run used, until the earlier step ran again", () => {
    const uses = [{ name: "orderId", value: "o-7", from: 0, secret: false }];
    expect(valuesOf(steps, 1, [ran(0, 1, { exchange: "a" }), ran(1, 1, { uses })], ANSWER).get("orderId")!.text).toBe(
      "o-7",
    );
    expect(valuesOf(steps, 1, [ran(0, 2, { exchange: "b" }), ran(1, 1, { uses })], ANSWER).get("orderId")!.text).toBe(
      "o-8",
    );
  });
  it("are never shown when they look secret, by their name or the field they are from", () => {
    const v = valuesOf(steps, 1, [ran(0, 1, { exchange: "a" }), null], ANSWER).get("ticket")!;
    expect(v).toMatchObject({ text: HIDDEN, secret: true });
  });
  it("may be written in the file", () => {
    const v = valuesOf(steps, 1, [], {}, [{ name: "note", value: "gift" }]).get("note")!;
    expect([v.text, whereFrom(v, steps)]).toEqual(["gift", "from the file or its environment"]);
  });
});

it("puts values in place, and leaves names nobody knows", () => {
  const v = valuesOf(steps, 1, [ran(0, 1, { exchange: "a" }), null], ANSWER);
  expect(withValues("/orders/{{orderId}}/{{$uuid}}", v).map((p) => p.text)).toEqual([
    "/orders/",
    "o-7",
    "/",
    "{{$uuid}}",
  ]);
  expect(withValues("{{note}}", v)[0]).toMatchObject({ text: "note", value: { text: null } });
});

it.each([
  ["id", "{{host}}/api/v1/orders", "orderId"],
  ["id", "{{host}}/orders/{{orderId}}/refunds?all=1", "refundId"],
  ["items[0].sku", "https://shop.example.test/categories", "categorySku"],
  ["orderNumber", "{{host}}/orders", "orderNumber"],
  ["id", "{{host}}/", "id"],
])("names %s of %s", (path, url, name) => expect(passName(path, { url })).toBe(name));
it("takes a name no other step gives", () => {
  expect(passName("id", { url: "/orders" }, new Set(["orderId", "orderId2"]))).toBe("orderId3");
});
