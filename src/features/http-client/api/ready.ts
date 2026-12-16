/** What the IDE knows about the project's API, part by part: the API Setup tab. */
import { tx } from "@/platform/i18n";
import type { EndpointEntry } from "@/workbench/contributions";
import type { HttpProfileState } from "@/platform/ipc";
import { hostLabel, type ApiSetup } from "./setup";

export type PartId = "endpoints" | "address" | "openapi" | "signIn" | "reload" | "trace" | "database" | "tests";
/** `warn`: one step away. `off`: not set up, and nothing is wrong with that. */
export type PartState = "ok" | "warn" | "off";

export interface Part {
  id: PartId;
  title: string;
  state: PartState;
  found: string;
  from: string;
  /** What the row's button does. */
  action: string;
}

/** How a request's SQL and log are found: from the running API, or why not. */
export type TraceState = "on" | "restart" | "elsewhere" | "unsupported" | "unknown";

export interface Known {
  endpoints: readonly Pick<EndpointEntry, "framework">[];
  setup: ApiSetup | null;
  address: string | null;
  config: { name: string; running: boolean } | null;
  openapiFrom: string | null;
  profiles: readonly HttpProfileState[];
  /** The sign-in the project has, when no profile uses it yet: `POST /auth/login`. */
  signIn: string | null;
  token: string | null;
  reload: string | null;
  trace: TraceState;
  example: string | null;
  exampleKind: string | null;
}

const most = (names: readonly (string | undefined)[]) => {
  const count = new Map<string, number>();
  for (const n of names) if (n) count.set(n, (count.get(n) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
};

export function parts(k: Known): Part[] {
  const n = k.endpoints.length;
  const framework = most(k.endpoints.map((e) => e.framework));
  const names = Object.keys(k.setup?.profiles ?? {});
  const refused = k.profiles.find((p) => p.error);
  const traced: Record<TraceState, Pick<Part, "state" | "found" | "from" | "action">> = {
    on: { state: "ok", found: tx("Each request's queries and log"), from: tx("the running API"), action: "Change" },
    restart: {
      state: "warn",
      found: tx("Restart the API once to turn it on"),
      from: tx("no change to your code"),
      action: "Restart",
    },
    elsewhere: {
      state: "warn",
      found: tx("Start the API from here to see them"),
      from: tx("started somewhere else"),
      action: "Restart from Here",
    },
    unsupported: {
      state: "off",
      found: tx("Needs a small change in the API"),
      from: tx("its log must name each request"),
      action: "Set Up",
    },
    unknown: { state: "off", found: tx("Send a request to find out"), from: "", action: "Look Again" },
  };
  return [
    {
      id: "endpoints",
      title: "Endpoints",
      state: n ? "ok" : "warn",
      found: n ? (framework ? tx`${n} in ${framework} code` : `${n}`) : tx("None found"),
      from: n
        ? k.setup?.endpoints === "openapi"
          ? tx("OpenAPI document")
          : k.setup?.endpoints
            ? "http/api.json"
            : tx("your code")
        : "",
      action: n ? "Change" : "Choose",
    },
    {
      id: "address",
      title: "Address",
      state: k.address ? "ok" : "warn",
      found: k.address ? k.address.replace(/\/$/, "") : tx("Where the API answers"),
      from: k.setup?.address ? "http/api.json" : (k.config?.name ?? (k.address ? tx("your code") : "")),
      action: k.address ? "Change" : "Choose",
    },
    {
      id: "openapi",
      title: "Forms and checks",
      state: k.openapiFrom ? "ok" : "off",
      found: k.openapiFrom ?? tx("Fields come from your last requests"),
      from: k.openapiFrom ? tx("OpenAPI document") : tx("no OpenAPI document"),
      action: k.openapiFrom ? "Change" : "Choose",
    },
    {
      id: "signIn",
      title: "Sign-in",
      state: refused ? "warn" : names.length ? "ok" : "off",
      found: refused
        ? tx`${refused.name} can't sign in`
        : names.length
          ? [k.signIn, k.token].filter(Boolean).join(", ") || names.join(", ")
          : k.signIn
            ? tx`${k.signIn} needs an account`
            : tx("Only needed when the API asks who you are"),
      from: names.length ? (names.length === 1 ? tx("1 profile") : tx`${names.length} profiles`) : "",
      action: names.length ? "Change" : "Set Up",
    },
    {
      id: "reload",
      title: "Reload on change",
      state: k.reload ? "ok" : "off",
      found: k.reload ?? tx("Restart the API after a change"),
      from: k.config ? tx("run configuration") : "",
      action: k.config ? "Change" : "Choose",
    },
    { id: "trace", title: "SQL and trace", ...traced[k.trace] },
    {
      id: "database",
      title: "Database changes",
      state: k.setup?.database ? "ok" : "off",
      found: k.setup?.database ?? tx("Choose the API's database"),
      from: k.setup?.database ? tx("data source") : tx("needs a connection"),
      action: k.setup?.database ? "Change" : "Connect",
    },
    {
      id: "tests",
      title: "Tests",
      state: k.example ? "ok" : "off",
      // The folder it is in names it; where the tests are doesn't.
      found: k.example?.split("/").slice(-2).join("/") ?? tx("Choose a test to use as the example"),
      from: k.exampleKind ? tx`${k.exampleKind}, used as the example` : "",
      action: k.example ? "Change" : "Choose",
    },
  ];
}

export const apiName = (config: { name: string } | null, address: string | null): string =>
  config?.name.replace(/:\s*https?$/i, "") ?? (hostLabel(address) || tx("This project's API"));

/** The framework of a test file, for the setup's "used as the example". */
export function testKind(path: string, text: string): string | null {
  if (/\.cs$/.test(path))
    return /\[(?:Fact|Theory)\b/.test(text)
      ? "xUnit"
      : /\[Test(?:Case)?\b/.test(text)
        ? "NUnit"
        : /\[TestMethod\b/.test(text)
          ? "MSTest"
          : null;
  if (/\.(?:java|kt)$/.test(path))
    return /org\.junit\.jupiter/.test(text) ? "JUnit 5" : /org\.junit/.test(text) ? "JUnit 4" : null;
  if (/\.py$/.test(path)) return /\bunittest\b/.test(text) ? "unittest" : "pytest";
  if (/\.[jt]sx?$/.test(path))
    return /from ["']vitest["']/.test(text) ? "Vitest" : /\bdescribe\(|\btest\(|\bit\(/.test(text) ? "Jest" : null;
  if (/\.php$/.test(path)) return "PHPUnit";
  return null;
}
