import { describe, expect, it } from "vitest";
import { documentedEntries, listedEntry } from "./listed";
import { parseFlow } from "./flowFile";
import type { OpenApi } from "./openapi";
import { guessRefresh, guessSignIn, newProfile, plan, tokenPath, validFor, variableFor } from "./profiles";

const API = ["/auth/register", "/auth/login", "/auth/refresh", "/auth/logout", "/todos"].map((url) => ({
  method: "POST",
  url,
}));

const body = (properties: Record<string, unknown>) => ({
  content: { "application/json": { schema: { type: "object", required: Object.keys(properties), properties } } },
});
const text = { type: "string" };
const DOC = {
  openapi: "3.1.0",
  servers: [{ url: "https://api.test/v1/" }],
  paths: {
    "/auth/login": {
      post: {
        requestBody: body({ email: text, password: text }),
        responses: { "200": body({ accessToken: text, refreshToken: text, expiresIn: { type: "integer" } }) },
      },
    },
    "/auth/refresh": {
      post: { requestBody: body({ refresh_token: text }), responses: { "200": body({ accessToken: text }) } },
    },
    "/orders/{id}": { get: { tags: ["Orders"], operationId: "getOrder", responses: {} } },
  },
} as unknown as OpenApi;

describe("guessing a sign-in", () => {
  it("finds the sign-in, not registering or refreshing", () => {
    expect(guessSignIn(API, DOC)?.url).toBe("/auth/login");
    expect(guessSignIn(API, null)?.url).toBe("/auth/login");
    expect(guessRefresh(API)?.url).toBe("/auth/refresh");
    expect(guessSignIn([{ method: "POST", url: "/todos" }], null)).toBeNull();
  });
  it("reads where the token is", () => {
    expect(tokenPath(DOC, API[1]!, /^access_?token$/i)).toBe("accessToken");
    expect(tokenPath(DOC, API[4]!, /token/i)).toBeNull();
  });
  it("starts a profile from what it found", () => {
    expect(newProfile("Member", API, DOC)).toMatchObject({
      signIn: "POST /auth/login",
      refresh: "POST /auth/refresh",
      fields: { email: "", password: "" },
      token: "accessToken",
    });
  });
});

describe("saving profiles", () => {
  const member = { ...newProfile("Member", API, DOC), fields: { email: "member@example.test", password: "s3cret" } };
  const made = plan([member], "", API, DOC);

  it("keeps the password out of the setup, the request file and the shared variables", () => {
    expect(made.secret).toEqual({ memberPassword: "s3cret" });
    expect(made.open).toEqual({ memberEmail: "member@example.test" });
    expect(JSON.stringify(made.profiles) + made.auth + JSON.stringify(made.open)).not.toContain("s3cret");
  });

  it("writes one sign-in request that every profile uses", () => {
    const two = plan([member, { ...member, name: "Other org" }], "", API, DOC);
    const { steps } = parseFlow(two.auth);
    expect(steps.map((s) => s.id)).toEqual(["signIn", "refresh"]);
    expect(steps[0]!.body).toContain("{{password}}");
    expect(two.profiles["Other org"]!.signIn).toEqual({
      request: "signIn",
      variables: { email: "{{otherOrgEmail}}", password: "{{otherOrgPassword}}" },
    });
  });

  it("sends the refresh token under the API's own field name", () => {
    expect(parseFlow(made.auth).steps[1]!.body).toContain('"refresh_token": "{{refreshToken}}"');
    expect(made.profiles.Member).toMatchObject({
      refreshToken: "refreshToken",
      expiresIn: "expiresIn",
      refresh: { request: "refresh" },
    });
  });

  it("leaves a sign-in someone wrote alone", () => {
    const own =
      '### My sign-in\n# @name mine\nPOST {{host}}/auth/login\n\n{"email": "{{email}}", "password": "{{password}}"}\n';
    const { auth, profiles } = plan([{ ...member, refresh: null }], own, API, DOC);
    expect(auth).toBe(own);
    expect(profiles.Member!.signIn!.request).toBe("mine");
  });

  it("supports a fixed key in a header of its own", () => {
    const key = plan([{ ...newProfile("Key", [], null), sendAs: "X-Api-Key:", value: "abc" }], "", [], null);
    expect(key.profiles.Key).toEqual({ header: "X-Api-Key", prefix: "", value: "{{keyKey}}" });
    expect(key.secret).toEqual({ keyKey: "abc" });
  });
});

it("names a profile's variables", () => {
  expect(variableFor("Other org", "password")).toBe("otherOrgPassword");
  expect(variableFor("2FA user", "user_name")).toBe("p2faUserUserName");
});

it("says how long a token lasts", () => {
  expect(validFor({ name: "a", signedIn: true, expiresMs: 15 * 60_000, error: null }, 0)).toBe("Valid for 15 min");
});

describe("endpoints without code", () => {
  it("reads a listed route and its handler", () => {
    expect(
      listedEntry({ route: "GET /orders/:id", handler: "src/orders.py:31" }, "/p", "/p/http/api.json", 4),
    ).toMatchObject({
      method: "GET",
      url: "/orders/{id}",
      path: "/p/src/orders.py",
      line: 30,
    });
    expect(listedEntry("POST /orders", "/p", "/p/http/api.json", 4)).toMatchObject({
      path: "/p/http/api.json",
      line: 4,
    });
    expect(listedEntry("nonsense", "/p", "", 0)).toBeNull();
  });
  it("lists a document's operations under its server's path", () => {
    const list = documentedEntries(DOC, "/p", "/p/openapi.json", '{\n"/orders/{id}": 1}');
    expect(list.find((e) => e.methodName === "getOrder")).toMatchObject({
      url: "/v1/orders/{id}",
      controller: "Orders",
      line: 1,
    });
  });
});
