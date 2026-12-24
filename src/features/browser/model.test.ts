import { describe, expect, it } from "vitest";
import {
  tabAfterClose,
  tabToClose,
  pageToRest,
  addressToUrl,
  pageRect,
  parseSavedTabs,
  chatActivity,
  configFor,
  type ConsoleEntry,
  consoleResult,
  cssColorToRgb,
  declinedMessage,
  displayUrl,
  hostLabel,
  intersects,
  loadSeconds,
  type LoadReport,
  type NetworkEntry,
  networkResult,
  type PageFacts,
  pageStatus,
  samePage,
  projectPorts,
  ROW,
  rowLayout,
  securityBadge,
  shortUrl,
  stepOf,
  PAGE_CAP,
  testClock,
} from "./model";

describe("what the address row says of the page", () => {
  const load = (patch: Partial<LoadReport> = {}): LoadReport => ({
    phase: "ready",
    startedMs: 1000,
    durationMs: 1100,
    status: 200,
    failed: [],
    waiting: [],
    live: false,
    ...patch,
  });
  const page = (patch: Partial<PageFacts> = {}): PageFacts => ({
    url: "http://localhost:5000/todos",
    loading: false,
    load: load(),
    error: null,
    stopped: false,
    starting: null,
    ...patch,
  });
  const request = {
    method: "GET",
    url: "http://localhost:5000/api/todos",
    status: 500,
    error: null,
    startedMs: 1200,
  };
  const app = { id: "api", running: false };

  it("goes from loading to ready", () => {
    expect(pageStatus(page({ load: null }), undefined)).toBeNull();
    expect(pageStatus(page({ loading: true, load: null }), undefined)).toEqual({
      kind: "loading",
    });
    // The document is there, its requests aren't.
    expect(pageStatus(page({ load: load({ phase: "loading" }) }), undefined)).toEqual({ kind: "loading" });
    expect(pageStatus(page({ load: load({ live: true }) }), undefined)).toEqual({
      kind: "ready",
      ms: 1100,
      live: true,
    });
    expect(pageStatus(page({ load: load({ phase: "stopped" }) }), undefined)).toEqual({ kind: "stopped" });
  });

  it("names what it waits for, and what went wrong", () => {
    const slow = load({ phase: "slow", waiting: [request] });
    expect(pageStatus(page({ load: slow }), undefined)).toEqual({
      kind: "waiting",
      url: request.url,
      sinceMs: 1200,
    });
    const silent = load({ phase: "slow" });
    expect(pageStatus(page({ loading: true, load: silent }), undefined)).toEqual({
      kind: "waiting",
      url: "http://localhost:5000/todos",
      sinceMs: 1000,
    });
    expect(pageStatus(page({ load: load({ failed: [request] }) }), undefined)).toEqual({
      kind: "requestsFailed",
      count: 1,
    });
    expect(pageStatus(page({ load: load({ status: 404 }) }), undefined)).toEqual({ kind: "http", status: 404 });
    expect(pageStatus(page({ error: "No answer" }), undefined)).toEqual({
      kind: "error",
    });
  });

  it("offers to start the app of a page that isn't running, not of one that answers", () => {
    expect(pageStatus(page({ error: "No answer" }), app)).toEqual({
      kind: "notRunning",
    });
    expect(pageStatus(page({ stopped: true }), app)).toEqual({
      kind: "notRunning",
    });
    expect(pageStatus(page(), app)?.kind).toBe("ready");
    // Its app answers again elsewhere: what the page said before no longer counts.
    expect(pageStatus(page({ stopped: true, load: load({ failed: [request] }) }), { ...app, running: true })).toEqual({
      kind: "stopped",
    });
    const starting = page({ stopped: true, starting: "api" });
    expect(pageStatus(starting, { ...app, running: true })).toEqual({
      kind: "starting",
    });
  });

  it("sends Google's sign-in out", () => {
    expect(pageStatus(page({ url: "https://accounts.google.com/signin" }), undefined)).toEqual({ kind: "signIn" });
  });

  it("writes a load's time", () => {
    expect([20, 840, 1100, 9_949, 9_960, 12_400].map(loadSeconds)).toEqual(["0.1", "0.8", "1.1", "9.9", "10", "12"]);
  });

  it("knows the same page by its address", () => {
    expect(samePage("https://a.dev", "https://a.dev/")).toBe(true);
    expect(samePage("https://a.dev/", "https://a.dev/#x")).toBe(false);
    expect(samePage("", "")).toBe(false);
  });
});

describe("browser model", () => {
  it("turns typed addresses into URLs", () => {
    expect(addressToUrl("localhost:5173")).toBe("http://localhost:5173");
    expect(addressToUrl("docs.stripe.com/webhooks")).toBe("https://docs.stripe.com/webhooks");
    expect(addressToUrl("https://localhost:57293/swagger")).toBe("https://localhost:57293/swagger");
    expect(addressToUrl("127.0.0.1:8080")).toBe("http://127.0.0.1:8080");
    expect(addressToUrl("about:blank")).toBe("about:blank");
    expect(addressToUrl("not a url")).toBeNull();
    expect(addressToUrl("intranet")).toBeNull();
    expect(addressToUrl("file:///etc/passwd")).toBeNull();
  });

  it("names pages by host and badges their security", () => {
    expect(hostLabel("https://localhost:57293/swagger")).toBe("localhost:57293");
    expect(hostLabel("about:blank")).toBe("");
    expect(displayUrl("https://localhost:57293/swagger/")).toBe("localhost:57293/swagger");
    expect(displayUrl("http://localhost:5173/orders")).toBe("localhost:5173/orders");
    expect(displayUrl("http://example.com/")).toBe("http://example.com");
    expect(securityBadge("https://localhost:57293")).toBe("devCert");
    expect(securityBadge("https://docs.stripe.com")).toBe("secure");
    expect(securityBadge("http://example.com")).toBe("insecure");
    expect(securityBadge("http://localhost:5173")).toBeNull();
  });

  it("finds the project's ports and the run configuration serving a URL", () => {
    const configs = [
      { id: "api", url: "https://localhost:57293/swagger" },
      { id: "web", url: "http://localhost:5173" },
      { id: "remote", url: "https://example.com" },
    ];
    expect(projectPorts(configs.map((c) => c.url))).toEqual([5173, 57293]);
    expect(configFor(configs, "https://localhost:57293/health")?.id).toBe("api");
    expect(configFor(configs, "http://127.0.0.1:5173/")?.id).toBe("web");
    expect(configFor(configs, "http://localhost:57293")).toBeUndefined();
  });

  it("centres a chosen page size in the pane", () => {
    expect(pageRect({ width: 1000, height: 600 }, null)).toEqual({ x: 0, y: 0, width: 1000, height: 600 });
    expect(pageRect({ width: 1000, height: 600 }, { width: 390, height: 844 })).toEqual({
      x: 305,
      y: 0,
      width: 390,
      height: 600,
    });
  });

  it("detects overlap", () => {
    const pane = { left: 0, top: 0, right: 100, bottom: 100 };
    expect(intersects(pane, { left: 90, top: 90, right: 120, bottom: 120 })).toBe(true);
    expect(intersects(pane, { left: 100, top: 0, right: 120, bottom: 50 })).toBe(false);
    expect(intersects(pane, { left: 10, top: 10, right: 10, bottom: 10 })).toBe(false);
  });

  it("reads CSS colours", () => {
    expect(cssColorToRgb("#d97757")?.map((v) => Math.round(v * 255))).toEqual([217, 119, 87]);
    expect(cssColorToRgb("#fff")).toEqual([1, 1, 1]);
    expect(cssColorToRgb("rgb(217, 119, 87)")?.map((v) => Math.round(v * 255))).toEqual([217, 119, 87]);
    expect(cssColorToRgb("color-mix(in srgb, red, blue)")).toBeNull();
  });

  it("shortens same-origin request URLs", () => {
    expect(shortUrl("https://localhost:1/api/x?y=1", "https://localhost:1/swagger")).toBe("/api/x?y=1");
    expect(shortUrl("https://cdn.example.com/a.js", "https://localhost:1/")).toBe("https://cdn.example.com/a.js");
  });

  it("answers browser_console and browser_network", () => {
    const at = new Date(2026, 0, 1, 18, 42, 7).getTime();
    const console: ConsoleEntry[] = [
      { id: 1, timeMs: at, level: "debug", text: "noise" },
      { id: 2, timeMs: at, level: "log", text: "[HMR] connected" },
      { id: 3, timeMs: at, level: "error", text: "boom" },
    ];
    expect(consoleResult(console, undefined, 50)).toEqual({
      summary: "Console · 2 messages, 1 error",
      lines: "18:42:07 log: [HMR] connected\n18:42:07 error: boom",
    });
    expect(consoleResult(console, "error", 50).lines).toBe("18:42:07 error: boom");
    const requests: NetworkEntry[] = [
      {
        id: 1,
        method: "POST",
        url: "https://localhost:1/api",
        status: 202,
        startedMs: 0,
        durationMs: 48,
        traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
        error: null,
        via: "fetch",
        requestHeaders: [],
        responseHeaders: [],
        contentType: null,
        size: null,
        hasPayload: false,
        hasBody: false,
      },
      {
        id: 2,
        method: "GET",
        url: "https://localhost:1/x",
        status: null,
        startedMs: 0,
        durationMs: null,
        traceId: null,
        error: "The request failed",
        via: "xhr",
        requestHeaders: [],
        responseHeaders: [],
        contentType: null,
        size: null,
        hasPayload: false,
        hasBody: false,
      },
    ];
    expect(networkResult(requests, 50)).toEqual({
      summary: "Requests · 2, 1 failed",
      lines:
        "POST https://localhost:1/api 202 48 ms trace 4bf92f3577b34da6a3ce929d0e0e4736\nGET https://localhost:1/x failed The request failed",
    });
  });

  it("tells Claude why a site was declined", () => {
    expect(declinedMessage("docs.stripe.com", "use the local docs")).toBe(
      "The user didn't allow opening docs.stripe.com: use the local docs",
    );
    expect(declinedMessage("x.com", undefined)).toContain("ask them");
  });
});

describe("the tab row", () => {
  const others = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`);

  it("shows every tab with its title while they fit", () => {
    expect(rowLayout(900, 2, others(3))).toEqual({ narrow: false, shown: others(3), overflow: [] });
  });

  it("at 400px shrinks tabs to their icons and moves the rest into the menu, never past the row", () => {
    // 400px pane: less the padding, history buttons, Claude's control and the menu button.
    const width = 400 - 16 - 92 - 8 - 44;
    const layout = rowLayout(width, 0, others(5));
    expect(layout.narrow).toBe(true);
    expect(layout.shown.length + layout.overflow.length).toBe(5);
    expect(layout.overflow.length).toBeGreaterThan(0);
    const used = ROW.selectedNarrow + ROW.gap + layout.shown.length * (ROW.tabIcon + ROW.gap) + ROW.newTab + ROW.gap;
    expect(used).toBeLessThanOrEqual(width);
  });

  it("keeps the pinned tabs and the selected one whatever the width", () => {
    expect(rowLayout(120, 3, others(4))).toEqual({ narrow: true, shown: [], overflow: others(4) });
  });
});

describe("tab rules", () => {
  const tab = (key: string, pinned = false, claudes = false) => ({ key, pinned, claudes });

  it("sleep: what Claude is done with, then the page out of sight the longest, a pinned one last", () => {
    const page = (key: string, seen: number, pinned = false, done = false) => ({ key, seen, pinned, done });
    expect(pageToRest([page("t1", 1, true), page("t2", 3), page("t3", 2)])).toBe("t3");
    expect(pageToRest([page("t2", 3), page("t4", 9, false, true)])).toBe("t4");
    expect(pageToRest([page("t1", 1, true)])).toBe("t1");
    expect(pageToRest([])).toBeNull();
    expect(PAGE_CAP).toBe(12);
  });

  it("⌘W closes the selected tab, skipping pinned ones", () => {
    const row = [tab("p1", true), tab("p2", true), tab("t1"), tab("t2")];
    expect(tabToClose(row, "t2")).toBe("t2");
    expect(tabToClose(row, "p1")).toBe("t1");
    expect(tabToClose([tab("p1", true)], "p1")).toBeNull();
  });

  it("shows the right neighbour after a close, else the left", () => {
    expect(tabAfterClose(["a", "b", "c"], "b", "b")).toBe("c");
    expect(tabAfterClose(["a", "b", "c"], "c", "c")).toBe("b");
    expect(tabAfterClose(["a", "b", "c"], "c", "a")).toBe("a");
    expect(tabAfterClose(["a"], "a", "a")).toBeNull();
  });

  it("reads Claude's step only when it is a sane done/total", () => {
    expect(stepOf("3/6")).toBe("3/6");
    expect(stepOf(" 2 of 5 ")).toBe("2/5");
    expect(stepOf("7/6")).toBeNull();
    expect(stepOf("soon")).toBeNull();
    expect(stepOf(3)).toBeNull();
  });
});

describe("saved tabs", () => {
  it("come back as addresses, pinned first, a pinned tab never Claude's", () => {
    const saved = parseSavedTabs(
      JSON.stringify({
        tabs: [
          { url: "http://localhost:3001/orders", title: "Orders", pinned: false, claudes: true },
          { url: "https://docs.stripe.com/webhooks", title: "Webhooks", pinned: true, claudes: true },
        ],
        selected: 1,
        recent: [{ url: "http://localhost:3001/", title: "Storefront" }],
      }),
    )!;
    expect(saved.tabs.map((t) => [t.url, t.pinned, t.claudes])).toEqual([
      ["https://docs.stripe.com/webhooks", true, false],
      ["http://localhost:3001/orders", false, true],
    ]);
    expect(saved.selected).toBe(1);
    expect(saved.recent).toHaveLength(1);
  });

  it("all come back, however many there are", () => {
    const tabs = Array.from({ length: 30 }, (_, i) => ({ url: `http://localhost:${5000 + i}/`, title: "" }));
    expect(parseSavedTabs(JSON.stringify({ tabs, selected: 20 }))).toMatchObject({ selected: 20 });
    expect(parseSavedTabs(JSON.stringify({ tabs }))!.tabs).toHaveLength(30);
  });

  it("ignore what isn't a saved tab set", () => {
    expect(parseSavedTabs(null)).toBeNull();
    expect(parseSavedTabs("{")).toBeNull();
    expect(parseSavedTabs('{"tabs":"no"}')).toBeNull();
    expect(parseSavedTabs('{"tabs":[{"title":"no address"}]}')!.tabs).toEqual([]);
  });
});

describe("what chats do in the browser", () => {
  const using = (taskId: string | null, doing: string | null) => ({ taskId, doing });

  it("names each chat by the tab it acts in, with the browser's tab count", () => {
    const tabs = [
      { url: "http://localhost:3001/orders", agent: null },
      { url: "http://localhost:3001/", agent: using("a", null) },
      { url: "http://localhost:3001/login", agent: using("a", "typing into Email") },
      { url: "https://docs.stripe.com/", agent: using(null, "reading") },
    ];
    expect([...chatActivity(tabs, new Map())]).toEqual([
      ["a", { doing: "typing into Email", address: "localhost:3001/login", tabs: 4 }],
    ]);
  });

  it("keeps a chat's last action between two of them, and forgets a chat that left", () => {
    const said = new Map<string, string>();
    chatActivity([{ url: "http://localhost:3002/cart", agent: using("b", "clicking Add to cart") }], said);
    const between = chatActivity([{ url: "http://localhost:3002/cart", agent: using("b", null) }], said);
    expect(between.get("b")?.doing).toBe("clicking Add to cart");
    expect(chatActivity([{ url: "http://localhost:3002/cart", agent: null }], said).size).toBe(0);
    expect(said.size).toBe(0);
  });
});

it("reads the clock of a test server from the last request that names it", () => {
  const request = (...requestHeaders: [string, string][]) => ({ requestHeaders }) as NetworkEntry;
  expect(testClock([request(["Accept", "*/*"])])).toBeNull();
  expect(
    testClock([request(["X-Test-Clock", "12:30"]), request(["x-test-clock", "22:30"]), request(["X-Clockwork", "1"])]),
  ).toBe("22:30");
});
