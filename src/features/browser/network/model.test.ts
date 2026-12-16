import { describe, expect, it } from "vitest";
import { logError, requestFinishedMs, sqlCommands } from "@/platform/serverLog";
import type { NetworkEntry } from "../model";
import {
  agentDraft,
  b2cInfo,
  classify,
  configRole,
  curlOf,
  decodeTx,
  displayPath,
  filterEntries,
  hostPattern,
  httpFileOf,
  redactHeaders,
  replayHeaders,
  slowRemote,
  timeSplit,
} from "./model";

const entry = (patch: Partial<NetworkEntry> = {}): NetworkEntry => ({
  id: 1,
  method: "POST",
  url: "http://localhost:5173/api/v1/scopes",
  status: 500,
  startedMs: 0,
  durationMs: 1210,
  traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
  error: null,
  via: "fetch",
  requestHeaders: [
    ["Content-Type", "application/json"],
    ["Authorization", "Bearer eyJsecret"],
    ["Cookie", "session=abc"],
    ["traceparent", "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01"],
  ],
  responseHeaders: [],
  contentType: "application/json",
  size: 120,
  hasPayload: true,
  hasBody: true,
  ...patch,
});

const PAGE = "http://localhost:5173/organizations/1/scopes/new";
const B2C =
  "https://identity.ciam-np.ra.org/identity.ciam-np.ra.org/B2C_1A_signin_and_migrate/SelfAsserted/DisplayControlAction/vbeta/emailVerificationControl/SendCode?tx=StateProperties=eyJUSUQiOiJhYmMifQ&p=B2C_1A_signin_and_migrate";

describe("network model", () => {
  it("classifies local, telemetry, B2C and other requests", () => {
    expect(classify(entry(), PAGE)).toEqual({ kind: "local" });
    expect(classify(entry({ url: "https://dc.services.visualstudio.com/v2/track" }), PAGE)).toEqual({
      kind: "telemetry",
      label: "App Insights",
    });
    expect(classify(entry({ url: B2C }), PAGE)).toEqual({ kind: "b2c", page: false });
    expect(classify(entry({ url: "https://contoso.b2clogin.com/x/oauth2/v2.0/authorize" }), PAGE).kind).toBe("b2c");
    expect(
      classify(entry({ url: "https://straciamnonprodhtml.blob.core.windows.net/html/signup_email.html" }), B2C),
    ).toEqual({ kind: "b2c", page: true });
    expect(classify(entry({ url: "https://api.github.com/x" }), PAGE)).toEqual({ kind: "remote" });
  });

  it("reads a B2C request's tenant, policy, step and tx", () => {
    const info = b2cInfo(B2C)!;
    expect(info).toMatchObject({
      host: "identity.ciam-np.ra.org",
      tenant: "identity.ciam-np.ra.org",
      customDomain: true,
      policy: "B2C_1A_signin_and_migrate",
      step: "SelfAsserted → emailVerificationControl · SendCode",
      tx: "StateProperties=eyJUSUQiOiJhYmMifQ",
    });
    expect(decodeTx(info.tx!)).toBe('{\n  "TID": "abc"\n}');
    expect(decodeTx("garbage")).toBeNull();
    const login = b2cInfo("https://contoso.b2clogin.com/contoso.onmicrosoft.com/B2C_1_signin/oauth2/v2.0/authorize")!;
    expect(login).toMatchObject({ tenant: "contoso.onmicrosoft.com", customDomain: false, policy: "B2C_1_signin" });
    expect(b2cInfo("https://example.com/a")).toBeNull();
  });

  it("shows paths of the page's own origin and hosts of others", () => {
    expect(displayPath("http://localhost:5173/api/v1/scopes?x=1", PAGE)).toBe("/api/v1/scopes?x=1");
    expect(displayPath("https://dc.services.visualstudio.com/v2/track", PAGE)).toBe(
      "dc.services.visualstudio.com/v2/track",
    );
  });

  it("redacts credentials when copying", () => {
    expect(redactHeaders([["authorization", "Bearer x"]])).toEqual([["authorization", "<redacted>"]]);
    const curl = curlOf(entry(), '{"name":"it\'s"}');
    expect(curl).toContain("-X POST");
    expect(curl).toContain("'Authorization: <redacted>'");
    expect(curl).toContain("'Cookie: <redacted>'");
    expect(curl).not.toContain("eyJsecret");
    expect(curl).toContain(`--data-raw '{"name":"it'\\''s"}'`);
    expect(curlOf(entry({ method: "GET", requestHeaders: [] }), null)).toBe(
      "curl \\\n  'http://localhost:5173/api/v1/scopes'",
    );
    const http = httpFileOf(entry(), "{}", "POST /api/v1/scopes");
    expect(http).toBe(
      "### POST /api/v1/scopes\nPOST http://localhost:5173/api/v1/scopes\nContent-Type: application/json\nAuthorization: <redacted>\nCookie: <redacted>\n\n{}\n",
    );
    expect(replayHeaders(entry().requestHeaders).map(([n]) => n)).toEqual(["Content-Type", "Authorization"]);
  });

  it("filters by text, kind and telemetry", () => {
    const list = [
      entry({ id: 1 }),
      entry({ id: 2, url: "https://dc.services.visualstudio.com/v2/track", status: 200, traceId: null }),
      entry({ id: 3, via: "document", url: "http://localhost:5173/", method: "GET", status: 200, traceId: null }),
    ];
    const ids = (f: Parameters<typeof filterEntries>[1]) => filterEntries(list, f, PAGE).map((e) => e.id);
    expect(ids({ query: "", kind: "all", hideTelemetry: false })).toEqual([1, 2, 3]);
    expect(ids({ query: "", kind: "all", hideTelemetry: true })).toEqual([1, 3]);
    expect(ids({ query: "", kind: "fetch", hideTelemetry: false })).toEqual([1, 2]);
    expect(ids({ query: "", kind: "document", hideTelemetry: false })).toEqual([3]);
    expect(ids({ query: "500", kind: "all", hideTelemetry: false })).toEqual([1]);
    expect(ids({ query: "scopes", kind: "all", hideTelemetry: false })).toEqual([1]);
    expect(ids({ query: "4bf92f35", kind: "all", hideTelemetry: false })).toEqual([1]);
  });

  it("reads SQL commands, errors and times from server logs", () => {
    const api = [
      "info: Microsoft.EntityFrameworkCore.Database.Command[20101] TraceId:4bf92f35 Executed DbCommand (12ms) [Parameters=[@p0='?'], CommandType='Text', CommandTimeout='30']",
      "      INSERT INTO [Scopes] ([Id])",
      "      VALUES (@p0);",
      "info: Microsoft.EntityFrameworkCore.Database.Command[20101] Executed DbCommand (3.5ms) [Parameters=[]]",
      "      SELECT 1",
      "fail: Microsoft.AspNetCore.Diagnostics.ExceptionHandlerMiddleware[1] TraceId:4bf92f35 An unhandled exception has occurred.",
      "      System.InvalidOperationException: The scope has no round",
      "         at Ra.Scopes.ScopeExtensions.ToRound(Scope scope) in /src/api/ScopeExtensions.cs:line 492",
      "         at Ra.CreateOrganizationScopeUseCase.ExecuteAsync(RaGuid id) in /src/api/CreateOrganizationScopeUseCase.cs:line 40",
      "info: Microsoft.AspNetCore.Hosting.Diagnostics[2] Request finished HTTP/1.1 POST http://localhost:5501/api/v1/organizations/1/scopes - 500 - 1180.2ms",
    ];
    const sql = sqlCommands(api);
    expect(sql.map((c) => c.ms)).toEqual([12, 3.5]);
    expect(sql[0]!.text).toContain("INSERT INTO [Scopes] ([Id])\nVALUES (@p0);");
    const error = logError(api)!;
    expect(error.message).toContain("System.InvalidOperationException: The scope has no round");
    expect(error.frames[0]).toEqual({
      symbol: "Ra.Scopes.ScopeExtensions.ToRound",
      path: "/src/api/ScopeExtensions.cs",
      line: 492,
    });
    expect(error.frames).toHaveLength(2);
    expect(logError(["info: fine"])).toBeNull();
    expect(requestFinishedMs(api)).toBe(1180.2);
    expect(requestFinishedMs(["Request finished in 88.4ms 200 application/json"])).toBe(88.4);
    const split = timeSplit(1210, [
      { label: "BFF", lines: [] },
      { label: "API", lines: api },
    ])!;
    expect(split.parts).toEqual([
      { label: "BFF", ms: expect.closeTo(29.8, 1) },
      { label: "API", ms: 1180.2 },
    ]);
    expect(split.sql).toBe(15.5);
    expect(timeSplit(1210, [{ label: "BFF", lines: [] }])).toBeNull();
    expect(
      timeSplit(1210, [
        { label: "BFF", lines: [] },
        { label: "API", lines: null },
      ]),
    ).toBeNull();
  });

  it("names the files that configure a host", () => {
    expect(new RegExp(hostPattern("identity.ciam-np.ra.org")).test("https://identity.ciam-np.ra.org/x")).toBe(true);
    expect(new RegExp(hostPattern("a.b")).test("axb")).toBe(false);
    expect(configRole("source/backend/api/Ra.CertificationManager.Api/appsettings.Development.json")).toBe("API");
    expect(configRole("source/backend/bff/Ra.CertificationManager.Web/appsettings.Development.json")).toBe("BFF");
    expect(configRole("variables/nonprod/container-app.tfvars")).toBe("Nonprod deploy");
    expect(configRole("deploy/main.tfvars")).toBe("Deploy");
  });

  it("drafts a message to the agent", () => {
    const text = agentDraft(entry(), {
      payload: '{"a":1}',
      response: '{"title":"boom"}',
      handledBy: ["BFF: BffScopeEndpoints.cs:182"],
      logs: ["fail: boom"],
      question: "Why does this request fail?",
    });
    expect(text.split("\n\n")[0]).toBe("Why does this request fail?");
    expect(text).toContain("POST http://localhost:5173/api/v1/scopes → 500 · 1210 ms · trace 4bf92f35");
    expect(text).toContain('```\n{"a":1}\n```');
    expect(text).toContain("BFF: BffScopeEndpoints.cs:182");
  });
});

describe("slowRemote", () => {
  const page = "https://identity.ciam-np.ra.org/identity.ciam-np.ra.org/B2C_1A_signin/x";
  const b2c = (id: number, startedMs: number, durationMs: number) =>
    entry({
      id,
      url: `https://identity.ciam-np.ra.org/identity.ciam-np.ra.org/B2C_1A_signin/SelfAsserted?n=${id}`,
      startedMs,
      durationMs,
    });
  it("says the time went to the remote host and counts its other calls", () => {
    const slow = b2c(1, 1000, 21_000);
    const list = [b2c(2, 0, 500), slow, b2c(3, 30_000, 800)];
    expect(slowRemote(slow, list, page)).toEqual({ ms: 21_000, host: "identity.ciam-np.ra.org", local: 0, others: 2 });
  });
  it("counts requests to your own app made while it waited", () => {
    const slow = b2c(1, 1000, 5000);
    const list = [slow, entry({ id: 2, startedMs: 2000 }), entry({ id: 3, startedMs: 9000 })];
    expect(slowRemote(slow, list, page)?.local).toBe(1);
  });
  it("says nothing of a quick request, telemetry or your own app", () => {
    expect(slowRemote(b2c(1, 0, 300), [], page)).toBeNull();
    const telemetry = entry({ url: "https://dc.services.visualstudio.com/v2/track", durationMs: 9000 });
    expect(slowRemote(telemetry, [], page)).toBeNull();
    expect(slowRemote(entry({ durationMs: 9000 }), [], page)).toBeNull();
  });
});
