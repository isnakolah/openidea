import { describe, expect, it } from "vitest";
import type { NetworkEntry } from "../model";
import type { BrowserTab } from "../store";
import { jsonDocumentOf } from "./JsonDocument";

const doc = (patch: Partial<NetworkEntry>): NetworkEntry => ({
  id: 1,
  method: "GET",
  url: "https://localhost:5500/api/v1/dishes?page=1",
  status: 200,
  startedMs: 0,
  durationMs: 10,
  traceId: null,
  error: null,
  via: "document",
  requestHeaders: [],
  responseHeaders: [],
  contentType: "application/json",
  size: 312,
  hasPayload: false,
  hasBody: true,
  ...patch,
});

const tab = (network: NetworkEntry[], patch: Partial<BrowserTab> = {}) =>
  ({ url: "https://localhost:5500/api/v1/dishes?page=1", loading: false, network, ...patch }) as BrowserTab;

describe("jsonDocumentOf", () => {
  it("is the page's own JSON document load", () => {
    const d = doc({});
    expect(jsonDocumentOf(tab([d, { ...d, id: 2, via: "fetch", url: "x" }]))).toBe(d);
    expect(jsonDocumentOf(tab([doc({ contentType: "application/problem+json" })]))?.id).toBe(1);
  });

  it("isn't an HTML page, a load in progress, an older page or a document without kept text", () => {
    expect(jsonDocumentOf(tab([doc({ contentType: "text/html" })]))).toBeNull();
    expect(jsonDocumentOf(tab([doc({})], { loading: true }))).toBeNull();
    expect(
      jsonDocumentOf(tab([doc({}), doc({ id: 2, url: "https://localhost:5500/", contentType: "text/html" })])),
    ).toBeNull();
    expect(jsonDocumentOf(tab([doc({ hasBody: false })]))).toBeNull();
    expect(jsonDocumentOf(undefined)).toBeNull();
  });
});
