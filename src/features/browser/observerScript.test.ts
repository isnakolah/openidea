import { readFileSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The page-world observer (`ide-browser/src/js/observer.js`): what it posts for fetch and XHR
 * requests (headers, text bodies) and for the document's own load.
 */
const OBSERVER = readFileSync(
  resolvePath(import.meta.dirname, "../../../crates/ide-browser/src/js/observer.js"),
  "utf8",
);

type Message = Record<string, unknown> & { kind: string };

let posted: Message[] = [];
const nativeFetch = window.fetch;

function install(fetchImpl: typeof fetch) {
  posted = [];
  Object.assign(window, {
    fetch: fetchImpl,
    webkit: { messageHandlers: { openideaBrowser: { postMessage: (json: string) => posted.push(JSON.parse(json)) } } },
  });
  // The script guards against a second run with a non-configurable flag: a fresh window per test.
  new Function(
    OBSERVER.replace("if (window.__openideaObserved) return;", "").replace(
      'Object.defineProperty(window, "__openideaObserved", { value: true });',
      "",
    ),
  )();
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("observer script", () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => {
    window.fetch = nativeFetch;
  });

  it("reports fetch headers, payload, response headers and a text body", async () => {
    const seen: RequestInit[] = [];
    install((async (_input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(init ?? {});
      return new Response('{"id":"s1"}', {
        status: 201,
        headers: { "content-type": "application/json", "x-request-id": "r1" },
      });
    }) as typeof fetch);
    const response = await window.fetch("/api/v1/orders", {
      method: "post",
      headers: { "Content-Type": "application/json", Authorization: "Bearer secret" },
      body: '{"name":"a"}',
    });
    expect(await response.json()).toEqual({ id: "s1" });
    await flush();
    await flush();
    const request = posted.find((m) => m.kind === "request")!;
    expect(request).toMatchObject({ method: "POST", via: "fetch", body: '{"name":"a"}' });
    const names = (request.headers as [string, string][]).map(([n]) => n);
    expect(names).toEqual(expect.arrayContaining(["content-type", "authorization", "traceparent"]));
    expect(new Headers(seen[0]!.headers).get("traceparent")).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
    const done = posted.find((m) => m.kind === "response")!;
    expect(done).toMatchObject({ status: 201, contentType: "application/json" });
    expect(done.headers).toEqual(expect.arrayContaining([["x-request-id", "r1"]]));
    const body = posted.find((m) => m.kind === "body")!;
    expect(body).toMatchObject({ id: request.id, text: '{"id":"s1"}', size: 11 });
  });

  it("marks a request the page gave up", async () => {
    install((async () => {
      throw new DOMException("Fetch is aborted", "AbortError");
    }) as typeof fetch);
    await expect(window.fetch("/a")).rejects.toThrow();
    await flush();
    expect(posted.find((m) => m.kind === "response")).toMatchObject({
      aborted: true,
    });
  });

  it("reports streams as they open and close", () => {
    class FakeSource extends EventTarget {
      static readonly OPEN = 1;
      readyState = 1;
      constructor(readonly url: string) {
        super();
      }
    }
    vi.stubGlobal("EventSource", FakeSource);
    install(nativeFetch);
    const source = new window.EventSource("/events") as unknown as FakeSource;
    expect(source).toBeInstanceOf(FakeSource);
    expect(window.EventSource.OPEN).toBe(1);
    // Lost and trying again is still open; closed isn't.
    source.dispatchEvent(new Event("error"));
    expect(posted.filter((m) => m.kind === "stream").map((m) => m.open)).toEqual([true]);
    source.readyState = 2;
    source.dispatchEvent(new Event("error"));
    expect(posted.filter((m) => m.kind === "stream").map((m) => m.open)).toEqual([true, false]);
    vi.unstubAllGlobals();
  });

  it("does not read binary or streamed responses", async () => {
    install(
      (async () =>
        new Response("data: x\n\n", { status: 200, headers: { "content-type": "text/event-stream" } })) as typeof fetch,
    );
    await window.fetch("/events");
    await flush();
    expect(posted.some((m) => m.kind === "body")).toBe(false);
  });

  it("reports XHR headers set by the page and its response text", async () => {
    const proto = XMLHttpRequest.prototype;
    const before = { send: proto.send, open: proto.open, setRequestHeader: proto.setRequestHeader };
    proto.open = function () {};
    proto.setRequestHeader = function () {};
    proto.send = function (this: XMLHttpRequest) {
      Object.defineProperty(this, "status", { value: 200 });
      Object.defineProperty(this, "responseText", { value: "ok" });
      this.getResponseHeader = (name: string) => (name.toLowerCase() === "content-type" ? "text/plain" : null);
      this.getAllResponseHeaders = () => "content-type: text/plain\r\nx-a: 1\r\n";
      this.dispatchEvent(new Event("loadend"));
    };
    install(nativeFetch);
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", "/api/v1/things/1");
    xhr.setRequestHeader("X-Csrf", "t");
    xhr.send("payload");
    Object.assign(proto, before);
    const request = posted.find((m) => m.kind === "request")!;
    expect(request).toMatchObject({ method: "PUT", via: "xhr", body: "payload" });
    expect((request.headers as [string, string][])[0]).toEqual(["X-Csrf", "t"]);
    expect(posted.find((m) => m.kind === "response")).toMatchObject({
      status: 200,
      contentType: "text/plain",
      headers: [
        ["content-type", "text/plain"],
        ["x-a", "1"],
      ],
    });
    expect(posted.find((m) => m.kind === "body")).toMatchObject({ text: "ok" });
  });

  it("reports the document's load with a JSON document's text", () => {
    install(nativeFetch);
    Object.defineProperty(document, "contentType", { value: "application/json", configurable: true });
    document.body.innerText = '{"dishes":[]}';
    document.dispatchEvent(new Event("DOMContentLoaded"));
    const doc = posted.find((m) => m.kind === "document")!;
    expect(doc).toMatchObject({ contentType: "application/json", url: window.location.href });
    expect(typeof doc.text).toBe("string");
    Object.defineProperty(document, "contentType", { value: "text/html", configurable: true });
  });
});
