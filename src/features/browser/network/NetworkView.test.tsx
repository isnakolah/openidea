import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { registerActions } from "@/platform/actions";
import { registerNetworkRequestLinker, type NetworkHandlerLink } from "@/workbench/contributions";
import type { NetworkEntry } from "../model";
import { useBrowser, type BrowserTab } from "../store";
import { networkActions, requestMenu } from "./actions";
import { requestKey, useNetworkLinks } from "./links";
import { NetworkView } from "./NetworkView";
import { useNetworkUi } from "./state";

const entry = (patch: Partial<NetworkEntry>): NetworkEntry => ({
  id: 1,
  method: "GET",
  url: "http://localhost:5173/api/v1/scopes",
  status: 200,
  startedMs: 0,
  durationMs: 142,
  traceId: null,
  error: null,
  via: "fetch",
  requestHeaders: [],
  responseHeaders: [],
  contentType: "application/json",
  size: 10,
  hasPayload: false,
  hasBody: false,
  ...patch,
});

const ENTRIES = [
  entry({ id: 1 }),
  entry({ id: 2, method: "POST", status: 500, durationMs: 1210, traceId: "4bf92f3577b34da6a3ce929d0e0e4736" }),
  entry({ id: 3, method: "POST", url: "https://dc.services.visualstudio.com/v2/track", durationMs: 514 }),
];

const HOPS: NetworkHandlerLink = {
  kind: "handler",
  label: "CreateScopeUseCase",
  hops: [
    {
      label: "BFF",
      project: "Ra.CertificationManager.Web",
      method: "POST",
      template: "/api/v{version:apiVersion}/scopes",
      route: { path: "/repo/bff/BffScopeEndpoints.cs", line: 180, symbol: "MapPost" },
      useCase: { path: "/repo/bff/CreateScopeUseCase.cs", line: 7, symbol: "CreateScopeUseCase.ExecuteAsync" },
      calls: {
        path: "/repo/bff/CreateScopeUseCase.cs",
        line: 21,
        symbol: "ICertificationManagerApiAsUserClient.CreateOrganizationScopeV1Async",
      },
      authorization: "AuthPolicy.CertificationScope.Write",
    },
    {
      label: "API",
      project: "Ra.CertificationManager.Api",
      method: "POST",
      template: "/api/v{version:apiVersion}/organizations/{organizationId}/scopes",
      route: { path: "/repo/api/RestfulScopeEndpoints.cs", line: 21, symbol: "MapPost" },
    },
  ],
};

function page(network: NetworkEntry[]): BrowserTab {
  return {
    key: "browser",
    view: null,
    url: "http://localhost:5173/organizations/1/scopes/new",
    title: "create scope",
    loading: false,
    canGoBack: false,
    canGoForward: false,
    error: null,
    crashed: false,
    unavailable: null,
    console: [],
    network,
    agent: null,
    tookOver: false,
    focused: false,
    stopped: false,
    size: 0,
    ask: null,
  };
}

describe("Network tool window", () => {
  let disposers: (() => void)[] = [];
  beforeEach(() => {
    useBrowser.setState({ tabs: { browser: page(ENTRIES) }, recent: [] });
    useNetworkUi.setState({
      networkPage: null,
      selected: {},
      detailTab: "overview",
      filter: { query: "", kind: "all", hideTelemetry: false },
    });
    disposers = [
      registerActions(networkActions()),
      registerNetworkRequestLinker({
        handlerFor: async (req) => (req.method === "POST" && req.url.includes("localhost") ? HOPS : null),
        serverLogFor: async () => null,
      }),
    ];
  });
  afterEach(() => disposers.forEach((d) => d()));

  it("lists requests with what handled them", async () => {
    render(<NetworkView />);
    const grid = screen.getByRole("grid", { name: "Requests" });
    const rows = within(grid).getAllByRole("row").slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("GET/api/v1/scopes200142 ms"),
      expect.stringContaining("POST/api/v1/scopes5001.21 s"),
      expect.stringContaining("dc.services.visualstudio.com/v2/track"),
    ]);
    expect(rows[2]).toHaveTextContent("App Insights");
    expect(await within(rows[1]!).findByText("API")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("BFF")).toBeInTheDocument();
  });

  it("shows the selected request's hops and hides telemetry on request", async () => {
    render(<NetworkView />);
    const grid = screen.getByRole("grid", { name: "Requests" });
    fireEvent.click(within(grid).getAllByRole("row")[2]!);
    expect(await screen.findByText("Handled by · BFF, then API")).toBeInTheDocument();
    expect(screen.getByText("BffScopeEndpoints.cs:181")).toBeInTheDocument();
    expect(screen.getByText("ICertificationManagerApiAsUserClient.CreateOrganizationScopeV1Async")).toBeInTheDocument();
    expect(screen.getByText("AuthPolicy.CertificationScope.Write")).toBeInTheDocument();
    expect(screen.getByText("· failed here, 500", { exact: false })).toBeInTheDocument();
    act(() => useNetworkUi.setState((s) => ({ filter: { ...s.filter, hideTelemetry: true } })));
    expect(within(grid).getAllByRole("row")).toHaveLength(3);
  });

  it("names a policy every hop shares once, saying so", async () => {
    const shared = {
      ...HOPS,
      hops: HOPS.hops!.map((h) => ({ ...h, authorization: "AuthPolicy.CertificationScope.Write" })),
    };
    const key = requestKey(ENTRIES[1]!);
    const before = useNetworkLinks.getState().handlers[key];
    useNetworkLinks.setState((s) => ({ handlers: { ...s.handlers, [key]: shared } }));
    render(<NetworkView />);
    fireEvent.click(within(screen.getByRole("grid", { name: "Requests" })).getAllByRole("row")[2]!);
    expect(await screen.findByText("· on both hops", { exact: false })).toBeInTheDocument();
    expect(screen.getAllByText("AuthPolicy.CertificationScope.Write")).toHaveLength(1);
    useNetworkLinks.setState((s) => ({ handlers: { ...s.handlers, [key]: before } }));
  });

  it("says where a slow remote request's time went and compares it with the host's other calls", () => {
    const b2c = (id: number, path: string, startedMs: number, durationMs: number) =>
      entry({
        id,
        method: "POST",
        url: `https://identity.ciam-np.ra.org/identity.ciam-np.ra.org/B2C_1A_signin_and_migrate/${path}`,
        startedMs,
        durationMs,
        contentType: null,
      });
    const list = [
      b2c(1, "SelfAsserted?tx=x", 0, 1830),
      b2c(2, "SelfAsserted/DisplayControlAction/vbeta/emailVerificationControl/SendCode", 2000, 21_000),
    ];
    useBrowser.setState({ tabs: { browser: { ...page(list), url: list[0]!.url } }, recent: [] });
    useNetworkUi.setState({ selected: { browser: 2 } });
    render(<NetworkView />);
    expect(screen.getByText("Why it took 21.0 s")).toBeInTheDocument();
    expect(
      screen.getByText("The whole 21.0 s was spent waiting on B2C; no request reached your app meanwhile.", {
        exact: false,
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Compare with the other B2C call" }));
    expect(useNetworkUi.getState().filter.query).toBe("identity.ciam-np.ra.org");
  });

  it("selects with the keyboard", () => {
    render(<NetworkView />);
    const grid = screen.getByRole("grid", { name: "Requests" });
    fireEvent.keyDown(grid, { key: "ArrowDown" });
    fireEvent.keyDown(grid, { key: "ArrowDown" });
    expect(useNetworkUi.getState().selected.browser).toBe(2);
  });

  it("offers the request actions in its menu", () => {
    const ids = requestMenu("browser", 2).flatMap((i) => ("action" in i ? [i.action] : []));
    expect(ids).toEqual([
      "browser.network.openHandler",
      "browser.network.toggleHandlerBreakpoint",
      "browser.network.replay",
      "browser.network.openAsHttp",
      "browser.network.copyAsCurl",
      "browser.network.copyUrl",
      "browser.network.copyResponseBody",
      "browser.network.showServerLog",
      "browser.network.askAgent",
    ]);
  });
});

vi.mock("@/platform/textSearch", () => ({ streamSearch: vi.fn(async () => {}) }));
