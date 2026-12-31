/** A `.http` file as a form: steps in place, real values, checks written from the answer, and adding by typing. */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerAction } from "@/platform/actions";
import type { HttpStepResult } from "@/platform/ipc";
import {
  provideAgentsService,
  provideEditorService,
  registerSourceReason,
  useWebRunConfigs,
  type AgentsService,
} from "@/workbench/contributions";
import { useAsked } from "../claude";
import { undoHttp } from "../httpDoc";
import { askView, useAskedView, useFlowStep } from "../open";
import { useRuns } from "../runs";
import { endpoint, fakeBackend, openProject, apiFile } from "../testProject";
import { keepView } from "../view";
import { openHttpFile } from "./testEditor";

const ORDERS = [
  endpoint("POST", "/api/orders", { line: 3, handler: "CreateOrder" }),
  endpoint("GET", "/api/orders/{id}", { line: 5, handler: "GetOrder" }),
  endpoint("GET", "/api/orders", { line: 1, handler: "ListOrders" }),
];
const PATH = "/p/http/flows/orders.http";
const STEPS = `### Create an order
# @name create
POST {{host}}/api/orders
Content-Type: application/json

{"note": "ORD-733"}

> {%
client.test("Status is 201", () => client.assert(response.status === 201));
client.global.set("orderId", response.body.id);
%}

### Read it back
GET {{host}}/api/orders/{{orderId}}

> {%
client.test("Status is 200", () => client.assert(response.status === 200));
%}
`;
const FLOW = `# @flow Keep an order\n${STEPS}`;

let back: ReturnType<typeof fakeBackend>;
let offs: (() => void)[] = [];
let second: Partial<HttpStepResult> & { body?: unknown };
let answer = "";
const opened: string[] = [];

beforeEach(() => {
  localStorage.clear();
  opened.length = 0;
  second = {};
  back = fakeBackend((s) =>
    s.method === "POST"
      ? {
          status: 201,
          statusText: "Created",
          body: { id: "o-7", by: "Noor Bakr", token: "t0p", gone: null, lines: [2] },
        }
      : { status: 200, statusText: "OK", body: { id: "o-7" }, ...second },
  );
  openProject({}, ORDERS);
  useFlowStep.setState({ byPath: {} });
  useAskedView.setState({ byPath: {} });
  useAsked.setState({ byPlace: {} });
  useWebRunConfigs.setState({ configs: [] });
  provideAgentsService({} as AgentsService);
  provideEditorService({
    openInput: async () => {},
    openFile: async (path: string) => void opened.push(path),
  } as never);
  offs = [
    registerAction({
      id: "agents.askAside",
      title: "x",
      run: ({ arg }) => (arg as { onAnswer: (s: string) => void }).onAnswer(answer),
    }),
  ];
});
afterEach(() => {
  cleanup();
  offs.forEach((f) => f());
  provideAgentsService(undefined);
  provideEditorService(undefined);
  back.restore();
});

const open = (text = FLOW, path = PATH) => {
  back.files[path] = text;
  if (text.startsWith("# @flow")) openProject({ flows: [apiFile(path.slice(3), text)] }, ORDERS);
  return openHttpFile(path, text);
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const row = (at: number) => document.querySelector<HTMLElement>(`[data-step-row="${at}"]`)!;
const step = (at: number) => within(document.querySelector<HTMLElement>(`[data-step="${at}"]`)!);
const isOpen = (at: number) => row(at).getAttribute("aria-expanded") === "true";
const view = () => document.querySelector("[data-view]")!.getAttribute("data-view");
const answered = () => within(screen.getByRole("region", { name: "Answer" }));
const run = async () => {
  fireEvent.click(button(/^(?:Run|Run All|Rerun)$/));
  await waitFor(() => expect(useRuns.getState().runs[0]?.done).toBe(true));
};

describe("opening a file", () => {
  it("shows the form, with the text still there behind it", () => {
    open();
    expect(view()).toBe("form");
    expect(screen.getByTestId("source")).toBeTruthy();
    expect((screen.getByLabelText("Flow name") as HTMLInputElement).value).toBe("Keep an order");
  });
  it("opens in the view it was left in, and only that file", () => {
    keepView(PATH, "source");
    const first = open();
    expect(view()).toBe("source");
    first.unmount();
    open(FLOW, "/p/http/flows/other.http");
    expect(view()).toBe("form");
  });
  it("opens in Form when the installed version was left in Split", () => {
    localStorage.setItem("openidea.api.requestView.v1", "split");
    open();
    expect(view()).toBe("form");
    expect(screen.queryByRole("radio", { name: "Split" })).toBeNull();
  });
  it("opens in the view it was asked for", async () => {
    useAskedView.setState({ byPath: { [PATH]: "source" } });
    open();
    await waitFor(() => expect(view()).toBe("source"));
    expect(useAskedView.getState().byPath[PATH]).toBeUndefined();
  });
  it("opens in Source while something waits in its text, and keeps the view it was left in", () => {
    keepView(PATH, "form");
    const off = registerSourceReason((path) => path === PATH);
    try {
      const first = open();
      expect(view()).toBe("source");
      first.unmount();
      const other = open(FLOW, "/p/http/flows/other.http");
      expect(view()).toBe("form");
      other.unmount();
    } finally {
      off();
    }
    open();
    expect(view()).toBe("form");
  });
  it("goes from the form to Source in an open tab when asked", async () => {
    open();
    expect(view()).toBe("form");
    act(() => askView(PATH, "source"));
    await waitFor(() => expect(view()).toBe("source"));
    expect(useAskedView.getState().byPath[PATH]).toBeUndefined();
  });
  it("lists the requests of a plain file, and makes it a flow", () => {
    const { text } = open(STEPS, "/p/requests/order-refunds.http");
    expect(button("Run All")).toBeTruthy();
    fireEvent.click(button("Make a Flow"));
    expect(text()).toBe(`# @flow Order refunds\n\n${STEPS}`);
    expect((screen.getByLabelText("Flow name") as HTMLInputElement).value).toBe("Order refunds");
    expect(screen.queryByRole("button", { name: "Make a Flow" })).toBeNull();
  });
  it("shows text the form can't read as it is, and says why", () => {
    keepView(PATH, "form");
    open("### Create an order\n< {%\nPOST {{host}}/api/orders\n");
    expect(view()).toBe("source");
    expect(screen.getByText(/^Shown as source\. Line \d+: /)).toBeTruthy();
    expect((screen.getByRole("radio", { name: "Form" }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("renames the flow in the file", () => {
    const { text } = open();
    fireEvent.change(screen.getByLabelText("Flow name"), { target: { value: "Keep one order" } });
    expect(text()).toContain("# @flow Keep one order\n");
  });
});

describe("the steps", () => {
  it("open in place, one at a time", () => {
    open();
    expect([isOpen(0), isOpen(1)]).toEqual([true, false]);
    fireEvent.click(row(1));
    expect([isOpen(0), isOpen(1)]).toEqual([false, true]);
    expect(step(1).getByLabelText("URL")).toBeTruthy();
    expect(step(0).queryByLabelText("URL")).toBeNull();
  });
  it("are walked with the arrows and closed with Escape, which gives the focus back", async () => {
    open();
    row(0).focus();
    fireEvent.keyDown(row(0), { key: "ArrowDown" });
    expect(document.activeElement).toBe(row(1));
    fireEvent.click(row(1));
    const url = step(1).getByLabelText("URL");
    url.focus();
    fireEvent.keyDown(url, { key: "Escape" });
    expect(isOpen(1)).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(row(1)));
  });
  it("run alone with the keyboard when one is open, all of them when none is", async () => {
    open();
    fireEvent.keyDown(row(0), { key: "Enter", metaKey: true, ctrlKey: true });
    await waitFor(() => expect(back.sent).toHaveLength(1));
    expect(back.sent[0]!.request.only).toBe(0);
    await waitFor(() => expect(useRuns.getState().sending[PATH]).toBeUndefined());
    fireEvent.click(row(0));
    fireEvent.keyDown(row(0), { key: "Enter", metaKey: true, ctrlKey: true });
    await waitFor(() => expect(back.sent).toHaveLength(2));
    expect(back.sent[1]!.request.only).toBeNull();
  });
  it("say how each went, in the row and the head", async () => {
    open();
    await run();
    expect(screen.getByText(/^2 passed/)).toBeTruthy();
    expect(step(1).getByText("200")).toBeTruthy();
    expect(step(1).getByLabelText("Passed")).toBeTruthy();
  });
  it("write what is typed in the file, and nothing else", () => {
    const { text } = open();
    fireEvent.click(row(1));
    fireEvent.change(step(1).getByLabelText("URL"), { target: { value: "/api/orders/{{orderId}}?full=1" } });
    expect(text()).toBe(FLOW.replace("orders/{{orderId}}", "orders/{{orderId}}?full=1"));
  });
  it("keep what can't be written in its field, and say why", () => {
    const { text } = open();
    fireEvent.change(step(0).getByLabelText("URL"), { target: { value: "" } });
    expect(step(0).getByRole("alert").textContent).toContain("A request needs a path.");
    expect(text()).toBe(FLOW);
  });
});

describe("values", () => {
  it("stand where the names are, with the step they came from", async () => {
    open();
    expect(row(1).textContent).toContain("orderId");
    await run();
    await waitFor(() => expect(row(1).textContent).toContain("/api/orders/o-7"));
    const value = within(row(1)).getByText("o-7");
    expect(value.title).toBe("{{orderId}} from 1, Create an order");
  });
  it("are marked while there is none", () => {
    open();
    expect(within(row(1)).getByText("orderId").title).toContain("no value yet, from 1, Create an order");
  });
});

describe("a value of the answer", () => {
  const pick = async (name: string) => {
    await run();
    act(() => useFlowStep.setState({ byPath: { [PATH]: 0 } }));
    fireEvent.click(await answered().findByRole("button", { name }));
  };
  it("becomes a check, which one undo takes back", async () => {
    const { text } = open();
    await pick('"Noor Bakr"');
    fireEvent.click(answered().getByRole("button", { name: "Check This" }));
    expect(text()).toContain('response.body.by === "Noor Bakr"');
    expect(answered().getByRole("status").textContent).toContain("Added to the checks of “Create an order”");
    expect(step(0).getByRole("group", { name: "Checks" }).textContent).toContain("by");
    act(() => void undoHttp(PATH));
    expect(text()).toBe(FLOW);
  });
  it("is passed on under a name of its own", async () => {
    const { text } = open();
    await pick('"Noor Bakr"');
    fireEvent.click(answered().getByRole("button", { name: "Pass On" }));
    expect(text()).toContain('client.global.set("orderBy", response.body.by);');
    fireEvent.click(answered().getByRole("button", { name: "Undo" }));
    expect(text()).toBe(FLOW);
  });
  it("offers Undo only until something else changes", async () => {
    open();
    await pick('"Noor Bakr"');
    fireEvent.click(answered().getByRole("button", { name: "Check This" }));
    expect(answered().getByRole("button", { name: "Undo" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Flow name"), { target: { value: "Another" } });
    expect(answered().queryByRole("button", { name: "Undo" })).toBeNull();
  });
  it("is checked as not set when it is null", async () => {
    const { text } = open();
    await pick("null");
    fireEvent.click(answered().getByRole("button", { name: "Check This" }));
    expect(text()).toMatch(/response\.body\.gone\s*={2,3}\s*null/);
  });
  it("is never shown or written when it looks like a secret", async () => {
    open();
    await pick('"••••••••"');
    expect(document.body.textContent).not.toContain("t0p");
    expect((answered().getByRole("button", { name: "Check This" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("a step that failed", () => {
  const fail = async () => {
    second = { status: 500, state: "failed", checks: [{ name: "Status is 200", passed: false, message: null }] };
    open();
    await run();
  };
  it("opens and says what was expected and what came", async () => {
    await fail();
    await waitFor(() => expect(isOpen(1)).toBe(true));
    expect(step(1).getByRole("alert").textContent).toContain("Expected 200, the API answered 500.");
    expect(step(1).getByText("was 500")).toBeTruthy();
    expect(screen.getByText("Failed at Read it back")).toBeTruthy();
    expect(button("Rerun")).toBeTruthy();
  });
  it("offers what helps, and why something can't", async () => {
    await fail();
    const box = within(await step(1).findByRole("alert"));
    const debug = box.getByRole("button", { name: "Debug This Step" }) as HTMLButtonElement;
    expect(debug.disabled).toBe(true);
    expect(debug.parentElement!.title).toContain("No run configuration starts this API");
    expect(box.getByRole("button", { name: "Ask Claude" })).toBeTruthy();
    fireEvent.click(box.getByRole("button", { name: "Open Handler" }));
    expect(opened).toEqual(["/p/src/Todos.cs"]);
  });
});

describe("adding by typing", () => {
  const type = (value: string) => {
    const field = screen.getByRole("combobox", { name: /^Add a/ });
    fireEvent.change(field, { target: { value } });
    return field;
  };
  it("adds a path as it was typed", () => {
    const { text } = open();
    fireEvent.keyDown(type("DELETE /api/orders/{{orderId}}"), { key: "Enter" });
    expect(text()).toContain("DELETE {{host}}/api/orders/{{orderId}}");
    expect(isOpen(2)).toBe(true);
    expect(text().startsWith(FLOW.trimEnd())).toBe(true);
  });
  it("completes from the project's endpoints", () => {
    const { text } = open();
    const field = type("GET /api/orders");
    expect(screen.getAllByRole("option")[0]!.textContent).toContain("/api/orders");
    fireEvent.keyDown(field, { key: "Enter" });
    expect(document.querySelectorAll("[data-step]")).toHaveLength(3);
    expect(text()).toContain("GET {{host}}/api/orders");
  });
  it("asks Claude for a sentence, and adds the request only when it is accepted", async () => {
    answer = "Here:\n```http\n### Cancel it\nPOST {{host}}/api/orders/{{orderId}}/cancel\n```";
    const { text } = open();
    const field = type("cancel the order twice");
    expect(screen.getByRole("option", { name: /Ask Claude to write/ })).toBeTruthy();
    fireEvent.keyDown(field, { key: "Enter" });
    const proposal = await screen.findByRole("group", { name: "Proposed request" });
    expect(proposal.textContent).toContain("Cancel it");
    expect(text()).toBe(FLOW);
    fireEvent.click(within(proposal).getByRole("button", { name: "Add" }));
    expect(text()).toContain("### Cancel it\nPOST {{host}}/api/orders/{{orderId}}/cancel");
  });
  it("still takes a path without an agent", () => {
    provideAgentsService(undefined);
    open();
    type("cancel the order twice");
    expect(screen.queryAllByRole("option")).toEqual([]);
    expect(screen.getByText("No endpoint matches. Type a path to add it as a request.")).toBeTruthy();
    type("/api/refunds");
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });
});
