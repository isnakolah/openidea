import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { registerAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { provideRunOutput, registerNetworkRequestLinker, type NetworkHop } from "@/workbench/contributions";
import type { NetworkEntry } from "../model";
import { useBrowser, type BrowserTab } from "../store";
import { requestKey, useNetworkLinks } from "./links";
import { useNetworkUi } from "./state";
import { NetworkTraceStatus, runningLabel } from "./TraceStatus";

const TRACE = "4bf92f3577b34da6a3ce929d0e0e4736";
const ENTRY: NetworkEntry = {
  id: 7,
  method: "POST",
  url: "http://localhost:5173/api/v1/orders",
  status: 500,
  startedMs: 0,
  durationMs: 1210,
  traceId: TRACE,
  error: null,
  via: "fetch",
  requestHeaders: [],
  responseHeaders: [],
  contentType: null,
  size: null,
  hasPayload: false,
  hasBody: false,
};
const hop = (label: string): NetworkHop => ({
  label,
  project: label,
  method: "POST",
  template: "/",
  route: { path: `/${label}.cs`, line: 0, symbol: "x" },
});

describe("runningLabel", () => {
  it("names the running and the stopped services", () => {
    expect(runningLabel(["BFF", "API"], [true, true], tx)).toBe("BFF and API running");
    expect(runningLabel(["BFF", "API"], [true, false], tx)).toBe("BFF running, API not running");
    expect(runningLabel(["BFF", "API", "Worker"], [false, false, false], tx)).toBe("BFF, API and Worker not running");
  });
});

describe("NetworkTraceStatus", () => {
  let running = [true, false];
  let changed: (() => void) | null = null;
  let disposers: (() => void)[] = [];
  beforeEach(() => {
    running = [true, false];
    useBrowser.setState({
      tabs: { browser: { key: "browser", url: "http://localhost:5173/", network: [ENTRY] } as BrowserTab },
      order: ["browser"],
      selected: "browser",
      recent: [],
    });
    useNetworkUi.setState({ networkPage: null, selected: { browser: 7 } });
    useNetworkLinks.setState((s) => ({
      handlers: { ...s.handlers, [requestKey(ENTRY)]: { kind: "handler", label: "x", hops: [hop("BFF"), hop("API")] } },
    }));
    provideRunOutput({
      subscribe: () => () => {},
      onSessionsChange: (l) => {
        changed = l;
        return () => (changed = null);
      },
    });
    disposers = [
      registerNetworkRequestLinker({
        handlerFor: async () => null,
        serverLogFor: async () => null,
        hopsRunning: (hops) => hops.map((_, i) => running[i] ?? false),
      }),
    ];
  });
  afterEach(() => {
    disposers.forEach((d) => d());
    provideRunOutput(undefined);
  });

  it("shows the selected request's trace and which services run, following the Run sessions", () => {
    render(<NetworkTraceStatus />);
    expect(screen.getByRole("button")).toHaveTextContent("trace 4bf92f35 · BFF running, API not running");
    running = [true, true];
    act(() => changed?.());
    expect(screen.getByRole("button")).toHaveTextContent("trace 4bf92f35 · BFF and API running");
  });

  it("opens the trace's server log on a click", () => {
    const run = vi.fn();
    disposers.push(registerAction({ id: "browser.network.showServerLog", title: "Show Server Log", run }));
    render(<NetworkTraceStatus />);
    fireEvent.click(screen.getByRole("button"));
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ arg: { tab: "browser", id: 7 } }));
  });

  it("is hidden without a selected request that has a trace id", () => {
    useNetworkUi.setState({ selected: {} });
    const { container } = render(<NetworkTraceStatus />);
    expect(container).toBeEmptyDOMElement();
  });
});
