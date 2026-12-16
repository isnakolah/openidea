/** Objects and lists of a request, as someone fills them in. */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EndpointEntry } from "@/workbench/contributions";
import { emptyStep, type FlowStep } from "../flowFile";
import { readBody } from "../form";
import type { OpenApi } from "../openapi";
import { useApi } from "../project";
import { RequestForm } from "./RequestForm";

const editor = vi.hoisted(() => ({ change: null as ((text: string) => void) | null }));
vi.mock("./SourceEditor", () => ({
  SourceEditor: ({ value, label, onChange }: { value: string; label: string; onChange: (t: string) => void }) => {
    editor.change = onChange;
    return <pre aria-label={`${label} source`}>{value}</pre>;
  },
}));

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
                  owner: { type: "object", properties: { email: { type: "string" } } },
                  addresses: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["city"],
                      properties: {
                        type: { type: "string", enum: ["Office", "Home"] },
                        city: { type: "string", example: "Oslo" },
                        primary: { type: "boolean" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: {},
      },
    },
  },
} as unknown as OpenApi;
const ENTRY = { method: "POST", url: "/organizations" } as EndpointEntry;

const now = { step: emptyStep({}), replace: (_: FlowStep) => {} };
function Form({ body, rejected }: { body: string; rejected?: Record<string, string> }) {
  const [held, setHeld] = useState(() => emptyStep({ method: "POST", url: "{{host}}/organizations", body }));
  useEffect(() => {
    now.step = held;
    now.replace = setHeld;
  }, [held]);
  return (
    <RequestForm
      entry={ENTRY}
      step={held}
      steps={[held]}
      signedIn={false}
      rejected={rejected}
      onChange={setHeld}
      onSubmit={() => {}}
    />
  );
}
const body = () => readBody(now.step.body)!;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const ONE = '{"name": "Acme", "addresses": [{"type": "Office", "city": "Rome", "primary": true}]}';

beforeEach(() => useApi.setState({ openapi: DOC }));
afterEach(() => {
  cleanup();
  useApi.setState({ openapi: null });
});

describe("a list in the form", () => {
  it("has a row for each value, with the control that fits it", () => {
    render(<Form body={ONE} />);
    const item = within(screen.getByRole("group", { name: "Item 1" }));
    fireEvent.change(item.getByDisplayValue("Rome"), { target: { value: "Bergen" } });
    expect(body().addresses).toEqual([{ type: "Office", city: "Bergen", primary: true }]);
    expect(item.getByDisplayValue("Office")).toBeTruthy();
    expect(body().name).toBe("Acme");
  });
  it("grows from the document's example and lets an item go", () => {
    render(<Form body={ONE} />);
    fireEvent.click(button("Add to addresses"));
    expect((body().addresses as unknown[])[1]).toMatchObject({ type: "Office", city: "Oslo" });
    fireEvent.click(button("Remove 1"));
    expect(body().addresses).toHaveLength(1);
    expect(screen.getByDisplayValue("Oslo")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove addresses" })).toBeNull();
  });
  it("of plain values has one field each", () => {
    render(<Form body='{"name": "Acme", "tags": ["a"]}' />);
    fireEvent.change(screen.getByRole("textbox", { name: "tags 1" }), { target: { value: "" } });
    expect(body().tags).toEqual([""]);
    fireEvent.click(button("Remove tags 1"));
    expect(body().tags).toEqual([]);
    fireEvent.click(button("Remove tags"));
    expect(body()).toEqual({ name: "Acme" });
  });
  it("folds to one line that says what is in it", () => {
    const many = ["Rome", "Oslo", "Bern"].map((city) => ({ type: "Home", city }));
    render(<Form body={JSON.stringify({ name: "Acme", addresses: many })} />);
    expect(screen.queryByDisplayValue("Rome")).toBeNull();
    expect(screen.getByText("Home, Rome")).toBeTruthy();
    fireEvent.click(button(/Home, Rome/));
    expect(screen.getByDisplayValue("Rome")).toBeTruthy();
    fireEvent.click(button(/^addresses/));
    expect(screen.queryByText("Home, Oslo")).toBeNull();
    expect(screen.getByText("3 items")).toBeTruthy();
  });
});

it("sends an object only once it is added", () => {
  render(<Form body={ONE} />);
  const owner = within(screen.getByRole("group", { name: "owner" }));
  expect(owner.getByText("not sent")).toBeTruthy();
  fireEvent.click(button("Add to owner"));
  fireEvent.change(owner.getByRole("textbox", { name: "email" }), { target: { value: "a@b.example" } });
  expect(body().owner).toEqual({ email: "a@b.example" });
  fireEvent.click(button("Remove owner"));
  expect(body()).not.toHaveProperty("owner");
});

it("shows what the API refused at the value itself, opening what is folded", () => {
  const many = ["Rome", "Oslo", ""].map((city) => ({ city }));
  const addresses = JSON.stringify({ name: "Acme", addresses: many });
  render(<Form body={addresses} rejected={{ "addresses.2.city": "Required." }} />);
  expect(within(screen.getByRole("group", { name: "Item 3" })).getByText("Required.")).toBeTruthy();
  expect(screen.queryByDisplayValue("Rome")).toBeNull();
  fireEvent.click(button(/^3/));
  // Folded again, it still says so.
  expect(screen.getByText("Required.")).toBeTruthy();
});

describe("as JSON", () => {
  it("edits one value, and keeps the last valid one while it is half typed", () => {
    render(<Form body={ONE} />);
    fireEvent.click(
      within(screen.getByRole("group", { name: "addresses" })).getByRole("button", { name: "Edit as JSON" }),
    );
    expect(screen.getByLabelText("addresses source").textContent).toContain('"city": "Rome"');
    act(() => editor.change!('[{"city": '));
    expect(screen.getByText(/Not valid JSON yet/)).toBeTruthy();
    expect(body().addresses).toHaveLength(1);
    act(() => editor.change!('[{"city": {{city}}}]'));
    expect(screen.queryByText(/Not valid JSON yet/)).toBeNull();
    expect(now.step.body).toContain('"city": {{city}}');
    // Filled in by Claude meanwhile.
    act(() => now.replace({ ...now.step, body: '{"name": "x", "addresses": [{"city": "Paris"}]}' }));
    expect(screen.getByLabelText("addresses source").textContent).toContain("Paris");
  });
  it("edits the whole body, and back", () => {
    render(<Form body={ONE} />);
    fireEvent.click(screen.getByRole("radio", { name: "JSON" }));
    expect(screen.getByLabelText("Request body source").textContent).toBe(ONE);
    expect(screen.queryByRole("group", { name: "addresses" })).toBeNull();
    act(() => editor.change!("{"));
    expect((screen.getByRole("radio", { name: "Form" }) as HTMLButtonElement).disabled).toBe(true);
    act(() => editor.change!('{"name": "Back"}'));
    fireEvent.click(screen.getByRole("radio", { name: "Form" }));
    expect(screen.getByDisplayValue("Back")).toBeTruthy();
  });
});
