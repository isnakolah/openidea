/**
 * `http/api.json`: how this project's API is reached, saved with the project so the team and
 * Claude use the same setup. Rust reads the address, environment, certificate and sign-in parts
 * (`ide_http::sign_in::Setup`); the rest is the window's.
 */

/** A request of a file by its `# @name`. */
export interface RequestRef {
  /** Relative to the folder of `api.json`; `auth.http` without one. */
  file?: string;
  request: string;
  variables?: Record<string, string>;
}

export interface Profile {
  signIn?: RequestRef;
  refresh?: RequestRef;
  /** Where the answer has the token: `accessToken`, `data.token`. */
  token?: string;
  refreshToken?: string;
  expiresIn?: string;
  cookies?: boolean;
  value?: string;
  header?: string;
  prefix?: string;
}

export type AgentRule = "test" | "flow" | "remind";
export type PersonRule = "commit" | "editor" | "off";

export interface ApiSetup {
  environment?: string;
  address?: string;
  allowUntrustedLocalhost?: boolean;
  defaultProfile?: string;
  profiles?: Record<string, Profile>;
  /** The OpenAPI document: a file relative to this one, or a path of the running API. */
  openapi?: string;
  /**
   * The routes, when the IDE can't read them from the code: `openapi` for the document's, or a
   * list of `GET /orders`, with where each is handled when known.
   */
  endpoints?: "openapi" | (string | { route: string; handler?: string })[];
  /** The run configuration that starts the API, by name. */
  runConfiguration?: string;
  /** False keeps the IDE from reading the API's SQL and log. */
  trace?: boolean;
  /** The data source the API writes to, by name. */
  database?: string;
  tests?: {
    /** A test that shows how the project writes them, relative to this file. */
    example?: string;
    /** Where new ones go. */
    folder?: string;
  };
  flows?: string;
  upkeep?: { agents?: AgentRule; people?: PersonRule };
  /** `GET /health`: endpoints someone said need no flow. */
  withoutFlow?: string[];
  /** Expected statuses of "run as everyone": `GET /todos` → profile → status. */
  everyone?: Record<string, Record<string, number>>;
}

export const SETUP_FILE = "api.json";
export const FOLDER = "http";
export const SIGNED_OUT = "none";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The setup in `text`; null when it isn't one (the file is left alone then). */
export function readSetup(text: string): ApiSetup | null {
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? (value as ApiSetup) : null;
  } catch {
    return null;
  }
}

/** `text` with `change` applied: keys this version doesn't know stay, removed ones go. */
export function changeSetup(text: string | null, change: Partial<ApiSetup>): string {
  const setup: Record<string, unknown> = { ...(text ? readSetup(text) : {}) };
  for (const [key, value] of Object.entries(change)) {
    if (value === undefined) delete setup[key];
    else setup[key] = value;
  }
  return `${JSON.stringify(setup, null, 2)}\n`;
}

export const agentRule = (s: ApiSetup | null): AgentRule => s?.upkeep?.agents ?? "test";
export const personRule = (s: ApiSetup | null): PersonRule => s?.upkeep?.people ?? "commit";

/** Addresses of this machine: creating data there needs no question. */
export function isLocal(address: string | null): boolean {
  if (!address) return true;
  try {
    const { hostname } = new URL(address);
    return (
      hostname === "localhost" || hostname.endsWith(".localhost") || /^127\.|^\[::1\]$|^0\.0\.0\.0$/.test(hostname)
    );
  } catch {
    return false;
  }
}

/** `localhost:57293`, as the host line shows an address. */
export function hostLabel(address: string | null): string {
  return (address ?? "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

/** `path` from the folder `dir`: `../contracts/openapi.json`. */
export function relativeFrom(dir: string, path: string): string {
  const from = dir.split("/").filter(Boolean);
  const to = path.split("/").filter(Boolean);
  let same = 0;
  while (same < from.length && same < to.length - 1 && from[same] === to[same]) same++;
  return [...from.slice(same).map(() => ".."), ...to.slice(same)].join("/");
}

/** `rel` resolved against the folder `dir`. */
export function resolveFrom(dir: string, rel: string): string {
  if (rel.startsWith("/")) return rel;
  const parts = dir.split("/");
  for (const part of rel.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}
