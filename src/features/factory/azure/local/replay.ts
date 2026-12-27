/**
 * A request of an environment, rebuilt to send again to the app on this machine: its method, path
 * and query, and only headers that carry no credential. Authorization, cookies, API keys and
 * anything named like a secret are left out, and the person is told which.
 */
import type { AzReplayRequest } from "@/platform/ipc";
import { commandLine } from "../plans";

/** Headers that carry who the caller is. */
const CREDENTIAL_HEADERS =
  /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api-key|apikey|x-functions-key|ocp-apim-subscription-key|x-ms-client-principal|x-ms-token-.*)$/i;
/** A name that looks like it names a secret, as App Configuration masks it. */
export const SECRET_NAME =
  /secret|password|passwd|pwd|token|apikey|api_key|connectionstring|connection_string|sas|credential/i;
/** Query parameters that carry a credential (`sig` of a SAS, `code` of a function key). */
const SECRET_PARAMS = /^(sig|code|key|access_token|id_token)$/i;
/** A custom dimension named like a header the app may have logged: `X-OrganizationId`. */
const HEADER_LIKE = /^x-[a-z0-9-]+$/i;

/** Whether a header must not be sent again: it says who the caller is, or looks secret. */
export function isSecretHeader(name: string, value = ""): boolean {
  return (
    CREDENTIAL_HEADERS.test(name.trim()) ||
    SECRET_NAME.test(name) ||
    /^(bearer|basic)\s/i.test(value.trim()) ||
    /password=|pwd=|accountkey=|sharedaccesskey=|sig=|secret=/i.test(value)
  );
}

export interface Header {
  name: string;
  value: string;
}

export interface LocalRequest {
  method: string;
  url: string;
  headers: Header[];
  /** Headers and query parameters that were left out, by name. */
  left: string[];
}

/** `http://localhost:5080/` → `http://localhost:5080`. */
const baseOf = (base: string) => base.trim().replace(/\/+$/, "");

/**
 * The request as it is sent to `base`: the same path and query, headers only from dimensions named
 * like a header, and nothing that carries a credential.
 */
export function rebuildRequest(
  request: Pick<AzReplayRequest, "method" | "url" | "dimensions">,
  base: string,
): LocalRequest {
  const left: string[] = [];
  let path = "/";
  let query = "";
  try {
    const url = new URL(request.url);
    path = url.pathname || "/";
    const kept = new URLSearchParams();
    for (const [name, value] of url.searchParams) {
      if (SECRET_PARAMS.test(name) || SECRET_NAME.test(name) || value === "***") left.push(name);
      else kept.append(name, value);
    }
    const text = kept.toString();
    query = text ? `?${text}` : "";
  } catch {
    // Not a whole URL: a path as it was recorded.
    const at = request.url.indexOf("?");
    path = (at >= 0 ? request.url.slice(0, at) : request.url) || "/";
    if (!path.startsWith("/")) path = `/${path}`;
  }
  const headers: Header[] = [];
  for (const { key, value } of request.dimensions) {
    if (!HEADER_LIKE.test(key)) continue;
    if (isSecretHeader(key, value)) left.push(key);
    else headers.push({ name: key, value });
  }
  return { method: request.method.toUpperCase() || "GET", url: `${baseOf(base)}${path}${query}`, headers, left };
}

/** The request as a `.http` file of the IDE's HTTP Client. */
export function toHttpFile(request: LocalRequest, title: string): string {
  const lines = [`### ${title.replace(/\s+/g, " ").trim()}`, `${request.method} ${request.url}`];
  for (const h of request.headers) lines.push(`${h.name}: ${h.value}`);
  return `${lines.join("\n")}\n`;
}

/** `curl` with its arguments, and the line to show and copy. */
export function toCurl(request: LocalRequest): { program: "curl"; args: string[]; display: string } {
  const args = ["-sS", "-i", "-X", request.method];
  for (const h of request.headers) args.push("-H", `${h.name}: ${h.value}`);
  args.push(request.url);
  return { program: "curl", args, display: commandLine("curl", args) };
}

/** `ca-orders-np-eus-bff` → `bff`: the part of an app's name that says what it is. */
export const roleOfApp = (name: string): string => (name.split(/[-.]/).pop() ?? name).toLowerCase();
