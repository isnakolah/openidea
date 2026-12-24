import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startCompletion } from "@codemirror/autocomplete";
import { EditorView } from "@codemirror/view";
import { act, cleanup, render } from "@testing-library/react";
import type { StepRun } from "../flowRun";
import { httpModel } from "../source/model";
import { parseHttp } from "../httpFile";
import { useRuns, newRun } from "../runs";
import { endpoint, exchange, openProject, result } from "../testProject";
import { HttpSource } from "./HttpSource";

const TEXT = "### Read an order\nGET {{host}}/api/orders/a1\n\n### Remove it\nDELETE {{host}}/api/orders/a1\n";

const sent = (step: number, live = false): StepRun => ({
  run: newRun({ id: "r", title: "", file: "/p/http/orders.http", only: null, startedMs: 1, agent: null, steps: [] }),
  step,
  live,
  result: live ? null : result({ exchange: "x1" }),
});

beforeEach(() => {
  openProject({ openapi: null }, [endpoint("GET", "/api/orders/{id}")]);
  useRuns.setState({ exchanges: { x1: exchange(200, { id: "a1" }) } });
});
afterEach(cleanup);

function show(over: Partial<Parameters<typeof HttpSource>[0]> = {}) {
  const calls = { onChange: vi.fn(), onRun: vi.fn(), onStop: vi.fn(), onOpenResult: vi.fn(), onStep: vi.fn() };
  const props = {
    text: TEXT,
    id: "request:GET /api/orders/{id}",
    label: "Request source",
    results: [null, null],
    ...calls,
  };
  const page = render(<HttpSource {...props} {...over} />);
  const view = EditorView.findFromDOM(page.container)!;
  return {
    ...calls,
    page,
    view,
    again: (more: object) => page.rerender(<HttpSource {...props} {...over} {...more} />),
  };
}

it("draws results as they come and opens the one that is pressed", () => {
  const { page, again, onOpenResult } = show();
  const ends = () => [...page.container.querySelectorAll<HTMLElement>("[data-http-result]")];
  expect(ends()).toEqual([]);
  again({ results: [sent(0), sent(1, true)] });
  expect(ends().map((e) => e.textContent)).toEqual(["200 OK, 12 ms", "sending…"]);
  ends()[0]!.click();
  expect(onOpenResult).toHaveBeenCalledWith(0);
});

it("reports what is typed, not what the page writes, and keeps the caret", () => {
  const { view, again, onChange } = show();
  act(() => view.dispatch({ changes: { from: TEXT.length, insert: "X-Region: north\n" }, userEvent: "input.type" }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(`${TEXT}X-Region: north\n`);
  view.dispatch({ selection: { anchor: TEXT.length } });
  again({ text: `${TEXT.replace("GET", "PUT")}X-Region: north\n` });
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(view.state.selection.main.head).toBe(TEXT.length);
  expect(view.state.field(httpModel).file.steps[0]!.method).toBe("PUT");
});

it("runs the request at the caret with ⌘↩, and stops the one being sent from its button", () => {
  const { view, page, onRun, onStop, again } = show();
  view.dispatch({ selection: { anchor: TEXT.indexOf("DELETE") } });
  const mac = /Mac/.test(navigator.platform);
  view.contentDOM.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true }),
  );
  expect(onRun).toHaveBeenCalledExactlyOnceWith(1);
  again({ results: [null, sent(1, true)] });
  expect(page.container.querySelectorAll("[data-running]")).toHaveLength(1);
  const { from } = view.state.doc.lineAt(TEXT.indexOf("DELETE"));
  vi.spyOn(view, "lineBlockAtHeight").mockReturnValue(view.lineBlockAt(from));
  page.container
    .querySelector(".cm-openidea-gutter-http")!
    .dispatchEvent(new MouseEvent("mousedown", { button: 0, bubbles: true }));
  expect(onStop).toHaveBeenCalledOnce();
  expect(onRun).toHaveBeenCalledTimes(1);
});

it("completes from the project without a language server", async () => {
  const text = "### Read an order\nGET {{host}}/api/or";
  const { view } = show({ text });
  view.focus();
  view.dispatch({ selection: { anchor: text.length } });
  startCompletion(view);
  await vi.waitFor(() =>
    expect(document.querySelector(".cm-tooltip-autocomplete")?.textContent).toContain("/api/orders/{{orderId}}"),
  );
});

it("marks what is no request", () => {
  const text = "### A\nGET {{host}}/a\n\n> {%\nclient.log(1)\n";
  expect(parseHttp(text).problems).toHaveLength(1);
  const { page } = show({ text });
  expect(page.container.querySelector('[title*="not closed"]')).not.toBeNull();
});
