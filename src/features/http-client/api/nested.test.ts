import { describe, expect, it } from "vitest";
import { emptyStep } from "./flowFile";
import { blankOf, formFields, readBody } from "./form";
import { childrenOf, isNested, newItem, problemAt, setIn, setNested, summaryOf } from "./nested";
import { fieldsOf, itemOf, operationOf, partsOf, type OpenApi } from "./openapi";

const DOC = {
  openapi: "3.0.0",
  paths: {
    "/organizations": {
      post: {
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "addresses"],
                properties: {
                  name: { type: "string" },
                  tags: { type: "array", items: { type: "string" } },
                  owner: { type: "object", properties: { email: { type: "string", format: "email" } } },
                  addresses: { type: "array", items: { $ref: "#/components/schemas/Address" } },
                },
              },
            },
          },
        },
        responses: {},
      },
    },
  },
  components: {
    schemas: {
      Address: {
        type: "object",
        required: ["city"],
        properties: {
          id: { type: "string", readOnly: true },
          type: { type: "string", enum: ["Office", "Home"] },
          city: { type: "string", example: "Oslo" },
          // A shape that holds itself is read only as deep as someone opens it.
          inside: { $ref: "#/components/schemas/Address" },
        },
      },
    },
  },
} as unknown as OpenApi;

const fields = fieldsOf(DOC, operationOf(DOC, "POST", "/organizations")!);
const of = (name: string) => fields.find((f) => f.name === name)!;
const office = { type: "Office", city: "Oslo" };

describe("what a nested value is made of", () => {
  it("is what the document says, without what the API sets itself", () => {
    const address = itemOf(of("addresses").shape!)!;
    expect(partsOf(address.shape!).map((f) => [f.name, f.kind, f.required])).toEqual([
      ["type", "choice", false],
      ["city", "text", true],
      ["inside", "json", false],
    ]);
    expect(partsOf(of("addresses").shape!)).toEqual([]);
    expect(itemOf(of("owner").shape!)).toBeNull();
  });
  it("is the value's own fields where nothing documents it", () => {
    const step = emptyStep({ method: "POST", body: '{"lines": [{"sku": "A", "count": 2}]}' });
    const [lines] = formFields(step, "/orders", null);
    const value = readBody(step.body)!.lines;
    expect(isNested(lines!, value)).toBe(true);
    const [first] = childrenOf(lines!, value);
    expect(first).toMatchObject({ key: 0, field: { name: "1" } });
    expect(childrenOf(first!.field, first!.value).map((c) => [c.key, c.field.kind])).toEqual([
      ["sku", "text"],
      ["count", "number"],
    ]);
  });
  it("shows what the request has beside the documented fields", () => {
    const address = itemOf(of("addresses").shape!)!;
    expect(childrenOf(address, { city: "Oslo", note: "x" }).map((c) => [c.key, c.value])).toEqual([
      ["type", undefined],
      ["city", "Oslo"],
      ["inside", undefined],
      ["note", "x"],
    ]);
  });
  it("leaves a variable and half-typed text to one field", () => {
    const body = readBody('{"addresses": {{addresses}}, "owner": "{"}')!;
    expect(isNested(of("addresses"), body.addresses)).toBe(false);
    expect(isNested(of("owner"), body.owner)).toBe(false);
    expect(isNested(of("owner"), undefined)).toBe(true);
    expect(isNested(of("name"), undefined)).toBe(false);
  });
});

describe("changing a nested value", () => {
  it("leaves the rest of the body as it is", () => {
    const step = emptyStep({
      method: "POST",
      body: '{"name": {{name}}, "addresses": [{"city": "Oslo"}, {"city": "Rome"}]}',
    });
    const next = setNested(step, ["addresses", 1, "city"], "Bergen");
    expect(next.body).toContain('"name": {{name}}');
    expect(readBody(next.body)!.addresses).toEqual([{ city: "Oslo" }, { city: "Bergen" }]);
    expect(next.headers).toEqual([["Content-Type", "application/json"]]);
    expect(readBody(setNested(next, ["addresses", 0], undefined).body)!.addresses).toEqual([{ city: "Bergen" }]);
  });
  it("makes the objects on the way, and takes a value out", () => {
    expect(setIn({}, ["owner", "email"], "a@b.c")).toEqual({ owner: { email: "a@b.c" } });
    expect(setIn({ owner: { email: "x", name: "y" } }, ["owner", "email"], undefined)).toEqual({
      owner: { name: "y" },
    });
  });
  it("starts a new item from the document, else from the last one", () => {
    expect(newItem(of("addresses"), [])).toMatchObject({ type: "Office", city: "Oslo" });
    expect(newItem(of("tags"), [])).toEqual(expect.any(String));
    expect(newItem({ ...of("tags"), shape: undefined }, [{ a: "x", n: 4, on: true, l: [1], o: { b: "y" } }])).toEqual({
      a: "",
      n: 0,
      on: false,
      l: [],
      o: { b: "" },
    });
    expect(blankOf({ ...of("owner"), example: "" })).toEqual({});
  });
});

it("says what a folded value is", () => {
  expect(summaryOf([office])).toBe("1 item");
  expect(summaryOf([])).toBe("0 items");
  expect(summaryOf({ primary: true, ...office, zip: "", street: "Main St 1" })).toBe("Office, Oslo, Main St 1");
});

it("finds what the API refused, there or inside", () => {
  const rejected = { "addresses.0.city": "Required.", name: "Taken." };
  expect(problemAt(rejected, ["Addresses", 0, "city"])).toBe("Required.");
  expect(problemAt(rejected, ["addresses"])).toBeUndefined();
  expect(problemAt(rejected, ["addresses"], true)).toBe("Required.");
  expect(problemAt(rejected, ["addresses", 1], true)).toBeUndefined();
});
