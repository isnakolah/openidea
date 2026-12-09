import { describe, expect, it } from "vitest";
import {
  addressToUrl,
  configFor,
  consoleResult,
  cssColorToRgb,
  declinedMessage,
  displayUrl,
  hostLabel,
  intersects,
  networkResult,
  pageRect,
  projectPorts,
  securityBadge,
  shortUrl,
  type ConsoleEntry,
  type NetworkEntry,
} from "./model";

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
    expect(displayUrl("http://localhost:5173")).toBe("http://localhost:5173");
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
