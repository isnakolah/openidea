/**
 * Sign-in profiles as the dialog edits them. A sign-in is one of the project's own requests in
 * `auth.http`; who signs in goes to `http-client.env.json`, the password to the private one.
 */
import { tx } from "@/platform/i18n";
import { call, commands, nextRequestId, type HttpProfileState } from "@/platform/ipc";
import type { EndpointEntry } from "@/workbench/contributions";
import { routeName, type Route } from "./cover";
import { readText, writeText } from "./files";
import { parseFlow, printStep } from "./flowFile";
import { readBody } from "./form";
import { stepFor } from "./needs";
import { fieldsOf, flatten, operationOf, resolve, successStatus, type OpenApi } from "./openapi";
import { entries, loadApi, refreshProfiles, saveSetup, useApi } from "./project";
import { isSecretColumn } from "./rows";
import { isLocal, type Profile } from "./setup";

/** A profile in the dialog. */
export interface ProfileForm {
  /** The name it was saved under; null for a new one. */
  was: string | null;
  name: string;
  /** Route names of the endpoints that sign in and refresh. */
  signIn: string | null;
  refresh: string | null;
  fields: Record<string, string>;
  token: string;
  /** `Authorization: Bearer`. */
  sendAs: string;
  /** A fixed value (an API key) instead of signing in. */
  value: string;
  rest: Profile;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The endpoint that signs in: one that takes a password, else one named like it. */
export function guessSignIn<E extends Route>(endpoints: readonly E[], doc: OpenApi | null): E | null {
  const posts = endpoints.filter(
    (e) => e.method === "POST" && !/refresh|logout|sign-?out|register|reset|forgot|change/i.test(e.url),
  );
  const named = posts.filter((e) => /(?:log-?in|sign-?in|token|session|authenticate)s?\/?$/i.test(e.url));
  const takes = (e: E) => {
    const op = operationOf(doc, e.method, e.url);
    return !!doc && !!op && fieldsOf(doc, op).some((f) => /pass(?:word|code)?$/i.test(f.name));
  };
  return named.find(takes) ?? named[0] ?? posts.find(takes) ?? null;
}

export const guessRefresh = <E extends Route>(endpoints: readonly E[]): E | null =>
  endpoints.find((e) => e.method === "POST" && /refresh(?:-?token)?\/?$/i.test(e.url)) ?? null;

/** Where an answer has what matches `name`: `accessToken`, `data.token`. */
export function tokenPath(doc: OpenApi | null, e: Route, name: RegExp): string | null {
  const op = operationOf(doc, e.method, e.url);
  if (!doc || !op || !isObject(op.raw.responses)) return null;
  const answer = resolve(doc, op.raw.responses[String(successStatus(doc, op) ?? "")]);
  const content = isObject(answer.content) ? Object.values(answer.content)[0] : null;
  const find = (node: unknown, depth: number): string | null => {
    const properties = flatten(doc, node).properties;
    if (!isObject(properties)) return null;
    const own = Object.keys(properties).find((k) => name.test(k));
    if (own) return own;
    if (depth > 1) return null;
    for (const [key, value] of Object.entries(properties)) {
      const inner = find(value, depth + 1);
      if (inner) return `${key}.${inner}`;
    }
    return null;
  };
  return find(isObject(content) ? content.schema : answer.schema, 0);
}

const ACCESS = /^(?:access_?token|id_?token|jwt|token|bearer)$/i;

/** What someone fills in to sign in: the fields of the sign-in request, a token field left out. */
export function signInFields(e: Route, doc: OpenApi | null): string[] {
  const op = operationOf(doc, e.method, e.url);
  const known =
    doc && op
      ? fieldsOf(doc, op)
          .filter((f) => f.in === "body" && f.required && f.name)
          .map((f) => f.name)
      : [];
  return known.length ? known : ["email", "password"];
}

export function newProfile(
  name: string,
  endpoints: readonly Route[] = entries(),
  doc = useApi.getState().openapi,
): ProfileForm {
  const signIn = guessSignIn(endpoints, doc);
  const refresh = guessRefresh(endpoints);
  return {
    was: null,
    name,
    signIn: signIn && routeName(signIn),
    refresh: refresh && routeName(refresh),
    fields: signIn ? Object.fromEntries(signInFields(signIn, doc).map((f) => [f, ""])) : {},
    token: (signIn && tokenPath(doc, signIn, ACCESS)) ?? "accessToken",
    sendAs: "Authorization: Bearer",
    value: "",
    rest: {},
  };
}

const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** `memberPassword`: a profile's own variable for a field. */
export function variableFor(profile: string, field: string): string {
  const words = profile
    .normalize("NFKD")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const name = words.map((w, i) => (i ? upper(w.toLowerCase()) : w.toLowerCase())).join("") || "profile";
  return `${/^\d/.test(name) ? `p${name}` : name}${upper(field.replace(/[\W_]+([A-Za-z0-9])?/g, (_, c: string | undefined) => (c ?? "").toUpperCase()))}`;
}

type Env = Record<string, Record<string, unknown>>;
const readEnv = (text: string | null): Env => {
  try {
    const v: unknown = JSON.parse(text ?? "{}");
    return isObject(v) ? (v as Env) : {};
  } catch {
    throw new Error(tx("An http-client environment file isn't valid JSON. Fix it first."));
  }
};

const PUBLIC = "http-client.env.json";
const PRIVATE = "http-client.private.env.json";

async function envs(dir: string): Promise<{ open: Env; secret: Env }> {
  const [open, secret] = await Promise.all([readText(`${dir}/${PUBLIC}`), readText(`${dir}/${PRIVATE}`)]);
  return { open: readEnv(open), secret: readEnv(secret) };
}

/** The saved profiles, with the values their variables have. */
export async function readForms(): Promise<ProfileForm[]> {
  const { setup, dir, files } = useApi.getState();
  const { open, secret } = await envs(dir);
  const env = setup?.environment ?? "dev";
  const values: Record<string, unknown> = { ...open[env], ...secret[env] };
  const auth = files.find((f) => f.path === `${dir}/auth.http`);
  const all = entries();
  const route = (request: string | undefined) => {
    const step = auth?.flow.steps.find((s) => s.id === request);
    const e =
      step &&
      all.find((x) => x.method === step.method && step.url.replace(/^\{\{host\}\}/, "").replace(/\?.*$/, "") === x.url);
    return e ? routeName(e) : null;
  };
  return Object.entries(setup?.profiles ?? {}).map(([name, p]) => ({
    was: name,
    name,
    signIn: route(p.signIn?.request),
    refresh: route(p.refresh?.request),
    fields: Object.fromEntries(
      Object.entries(p.signIn?.variables ?? {}).map(([field, v]) => {
        const variable = /^\{\{(.+)\}\}$/.exec(v)?.[1];
        return [field, variable ? String(values[variable] ?? "") : v];
      }),
    ),
    token: p.token ?? "accessToken",
    sendAs: `${p.header ?? "Authorization"}: ${(p.prefix ?? "Bearer ").trim()}`.trim(),
    value: p.value ? String(values[/^\{\{(.+)\}\}$/.exec(p.value)?.[1] ?? ""] ?? "") : "",
    rest: p,
  }));
}

/** `auth.http` with the request `e`; its body takes `{{field}}`s. Returns the file and the request's name. */
export function withSignIn(
  text: string,
  e: EndpointEntry | Route,
  kind: "signIn" | "refresh",
  /** Body fields and the variable each takes. */
  fields: Readonly<Record<string, string>>,
  endpoints: readonly Route[],
  doc: OpenApi | null,
): { text: string; id: string } {
  const flow = parseFlow(text);
  const path = `{{host}}${e.url}`;
  const own = flow.steps.find((s) => s.method === e.method && s.url === path && s.id);
  const step = stepFor(e, endpoints, doc);
  const body = { ...readBody(step.body) };
  for (const [f, variable] of Object.entries(fields)) body[f] = `{{${variable}}}`;
  if (own?.id && Object.values(fields).every((v) => own.body.includes(`{{${v}}}`))) return { text, id: own.id };
  let id: string = kind;
  for (let n = 2; flow.steps.some((s) => s.id === id); n++) id = `${kind}${n}`;
  const made = {
    ...step,
    id,
    title: kind === "signIn" ? "Sign in" : "Refresh the token",
    as: null,
    needs: [],
    checks: [],
    body: JSON.stringify(body, null, 2),
  };
  if (!made.headers.some(([k]) => /^content-type$/i.test(k)))
    made.headers = [["Content-Type", "application/json"], ...made.headers];
  return { text: `${text.trimEnd()}${text.trim() ? "\n\n" : ""}${printStep(made)}\n`, id };
}

/** The setup's profiles, the variables they read and `auth.http`, for what the dialog holds. Pure. */
export function plan(
  forms: readonly ProfileForm[],
  auth: string,
  endpoints: readonly Route[],
  doc: OpenApi | null,
): { profiles: Record<string, Profile>; open: Record<string, string>; secret: Record<string, string>; auth: string } {
  const out = {
    profiles: {} as Record<string, Profile>,
    open: {} as Record<string, string>,
    secret: {} as Record<string, string>,
    auth,
  };
  for (const f of forms) {
    const name = f.name.trim();
    if (!name) continue;
    const [header, prefix = ""] = f.sendAs.split(/:\s*/, 2);
    const profile: Profile = { ...f.rest };
    delete profile.header;
    delete profile.prefix;
    if (header && header.toLowerCase() !== "authorization") profile.header = header.trim();
    if (prefix.trim() !== "Bearer") profile.prefix = prefix.trim() ? `${prefix.trim()} ` : "";
    const signIn = endpoints.find((e) => routeName(e) === f.signIn);
    if (!signIn) {
      delete profile.signIn;
      delete profile.refresh;
      if (f.value) {
        const key = variableFor(name, "key");
        out.secret[key] = f.value;
        profile.value = `{{${key}}}`;
      }
      out.profiles[name] = profile;
      continue;
    }
    delete profile.value;
    const made = withSignIn(
      out.auth,
      signIn,
      "signIn",
      Object.fromEntries(Object.keys(f.fields).map((k) => [k, k])),
      endpoints,
      doc,
    );
    out.auth = made.text;
    const variables: Record<string, string> = {};
    for (const [field, value] of Object.entries(f.fields)) {
      const key = variableFor(name, field);
      variables[field] = `{{${key}}}`;
      (isSecretColumn(field) ? out.secret : out.open)[key] = value;
    }
    profile.signIn = { request: made.id, variables };
    profile.token = f.token.trim() || "accessToken";
    profile.refreshToken ??= tokenPath(doc, signIn, /^refresh_?token$/i) ?? undefined;
    profile.expiresIn ??= tokenPath(doc, signIn, /^expires_?in$/i) ?? undefined;
    const refresh = endpoints.find((e) => routeName(e) === f.refresh);
    if (refresh) {
      const op = operationOf(doc, refresh.method, refresh.url);
      const takes =
        (doc && op ? fieldsOf(doc, op).find((x) => x.in === "body" && /refresh/i.test(x.name))?.name : null) ??
        "refreshToken";
      const again = withSignIn(out.auth, refresh, "refresh", { [takes]: "refreshToken" }, endpoints, doc);
      out.auth = again.text;
      profile.refresh = { request: again.id };
    } else delete profile.refresh;
    out.profiles[name] = profile;
  }
  return out;
}

const ignores = (text: string) =>
  text
    .split("\n")
    .some((l) =>
      /^\s*(?:\*\*\/|\/|\*)?(?:http\/)?(?:http-client\.private\.env\.json|\*\.private\.env\.json)\s*$/.test(l),
    );

export async function saveForms(forms: readonly ProfileForm[]): Promise<void> {
  const { dir, setup, openapi, files, root, address } = useApi.getState();
  const path = `${dir}/auth.http`;
  const made = plan(forms, files.find((f) => f.path === path)?.text ?? "", entries(), openapi);
  const { open, secret } = await envs(dir);
  const env = setup?.environment ?? "dev";
  // Other tools that run these files need the address too; here the running API's own comes first.
  if (address && isLocal(address) && !open[env]?.host && Object.keys(made.profiles).length) made.open.host = address;
  // The password must never be in Git: the ignore rule goes in before the file does.
  if (root && Object.keys(made.secret).length) {
    const ignore = (await readText(`${root}/.gitignore`)) ?? "";
    if (!ignores(ignore))
      await writeText(`${root}/.gitignore`, `${ignore.trimEnd()}${ignore.trim() ? "\n" : ""}${PRIVATE}\n`);
  }
  const json = (v: Env) => `${JSON.stringify(v, null, 2)}\n`;
  await writeText(path, made.auth);
  if (Object.keys(made.open).length)
    await writeText(`${dir}/${PUBLIC}`, json({ ...open, [env]: { ...open[env], ...made.open } }));
  if (Object.keys(made.secret).length)
    await writeText(`${dir}/${PRIVATE}`, json({ ...secret, [env]: { ...secret[env], ...made.secret } }));
  const names = Object.keys(made.profiles);
  await saveSetup({
    environment:
      setup?.environment ?? (Object.keys(made.open).length || Object.keys(made.secret).length ? env : undefined),
    profiles: made.profiles,
    defaultProfile: setup?.defaultProfile && names.includes(setup.defaultProfile) ? setup.defaultProfile : names[0],
  });
  await loadApi();
}

/** Signs in now; the profile's state after it. */
export async function testSignIn(name: string): Promise<HttpProfileState | null> {
  const { dir, address } = useApi.getState();
  await call(commands.httpSignIn(nextRequestId(), `${dir}/auth.http`, null, address, name, false));
  await refreshProfiles();
  return useApi.getState().profiles.find((p) => p.name === name) ?? null;
}

/** "Valid for 15 min". */
export function validFor(state: HttpProfileState | null, now = Date.now()): string {
  if (!state?.expiresMs) return tx("Signed in");
  const minutes = Math.round((state.expiresMs - now) / 60_000);
  return minutes < 1
    ? tx("Valid for less than a minute")
    : minutes < 120
      ? tx`Valid for ${minutes} min`
      : tx`Valid for ${Math.round(minutes / 60)} hours`;
}
