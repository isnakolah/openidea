/** An endpoint in its tab: what it needs runs first, its own request below, and the answer beside them. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { provideAgentsService, provideEditorService, type AgentsService } from "@/workbench/contributions";
import { useReload } from "../reload";
import { useRuns } from "../runs";
import { useDrafts } from "../send";
import { apiFile, endpoint, fakeBackend, openProject } from "../testProject";
import { RequestEditor } from "./RequestEditor";

const ORDERS = [
  endpoint("POST", "/api/orders", { line: 3, handler: "CreateOrder" }),
  endpoint("GET", "/api/orders/{id}", { line: 5, handler: "GetOrder" }),
];
const FILE = apiFile(
  "http/orders.http",
  `### Create an order
# @name create
POST {{host}}/api/orders
Content-Type: application/json

{"note": "CRT-733"}

> {%
client.global.set("orderId", response.body.id);
%}

### Read an order
# @needs create
GET {{host}}/api/orders/{{orderId}}
`,
);
const ROUTE = "GET /api/orders/{id}";
let back: ReturnType<typeof fakeBackend>;
let created = 201;
const opened: string[] = [];

beforeEach(() => {
  localStorage.clear();
  created = 201;
  opened.length = 0;
  back = fakeBackend((s) =>
    s.method === "POST"
      ? { status: created, statusText: "Created", state: created === 201 ? "passed" : "failed", body: { id: "o-7" } }
      : { status: 200, statusText: "OK", body: { id: "o-7", by: "Noor Bakr" } },
  );
  back.files[FILE.path] = FILE.text;
  openProject({ files: [FILE] }, ORDERS);
  useDrafts.setState({ byRoute: {}, confirming: {}, starting: {} });
  useReload.setState({ on: {}, log: {}, waiting: {}, taking: null });
  provideAgentsService({} as AgentsService);
  provideEditorService({
    openInput: async () => {},
    openFile: async (path: string) => void opened.push(path),
  } as never);
});
afterEach(() => {
  cleanup();
  provideAgentsService(undefined);
  provideEditorService(undefined);
  back.restore();
});

const show = () => render(<RequestEditor input={{ kind: "api-request", key: "r", data: { route: ROUTE } } as never} />);
const row = (at: number) => document.querySelector<HTMLElement>(`[data-step-row="${at}"]`)!;
const card = (at: number) => within(document.querySelector<HTMLElement>(`[data-step="${at}"]`)!);
const text = () => useDrafts.getState().byRoute[ROUTE]!.text;
const send = async () => {
  fireEvent.click(screen.getAllByRole("button", { name: "Send" })[0]!);
  await waitFor(() => expect(useRuns.getState().runs[0]?.done).toBe(true));
};

describe("an endpoint in its tab", () => {
  it("shows what it needs above it, and opens its own request", () => {
    show();
    expect(card(0).getByText("runs first")).toBeTruthy();
    expect(card(1).queryByText("runs first")).toBeNull();
    expect([row(0), row(1)].map((r) => r.getAttribute("aria-expanded"))).toEqual(["false", "true"]);
    expect(screen.queryByRole("radio", { name: "Split" })).toBeNull();
  });
  it("sends both, and shows its own answer", async () => {
    show();
    await send();
    expect(back.sent[0]!.request.only).toBe(1);
    const answer = within(screen.getByRole("region", { name: "Answer" }));
    expect(await answer.findByRole("button", { name: '"Noor Bakr"' })).toBeTruthy();
    expect(card(0).getByText("201")).toBeTruthy();
    fireEvent.click(row(0));
    expect(await answer.findByText(/201 Created/)).toBeTruthy();
  });
  it("sends one of those it needs alone", async () => {
    show();
    fireEvent.click(card(0).getByRole("button", { name: "Run Create an order" }));
    await waitFor(() => expect(back.sent).toHaveLength(1));
    expect(back.sent[0]!.request.only).toBe(0);
  });
  it("opens the one that failed, and says so for the request itself", async () => {
    created = 500;
    show();
    await send();
    await waitFor(() => expect(row(0).getAttribute("aria-expanded")).toBe("true"));
    fireEvent.click(row(1));
    expect(screen.getByText(/Create an order failed/)).toBeTruthy();
  });
  it("writes a check from the answer, and takes it back", async () => {
    show();
    await send();
    const answer = within(screen.getByRole("region", { name: "Answer" }));
    fireEvent.click(await answer.findByRole("button", { name: '"Noor Bakr"' }));
    const before = text();
    fireEvent.click(answer.getByRole("button", { name: "Check This" }));
    expect(text()).toContain('response.body.by === "Noor Bakr"');
    fireEvent.keyDown(row(1), { key: "z", metaKey: true, ctrlKey: true });
    expect(text()).toBe(before);
    fireEvent.keyDown(row(1), { key: "z", metaKey: true, ctrlKey: true, shiftKey: true });
    expect(text()).toContain("Noor Bakr");
  });
  it("opens its handler", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Open Handler" }));
    expect(opened).toEqual(["/p/src/Todos.cs"]);
  });
  it("switches to its source and stays there the next time", () => {
    const first = show();
    fireEvent.click(screen.getByRole("radio", { name: "Source" }));
    expect(document.querySelector("[data-view]")!.getAttribute("data-view")).toBe("source");
    first.unmount();
    show();
    expect(document.querySelector("[data-view]")!.getAttribute("data-view")).toBe("source");
  });
});
