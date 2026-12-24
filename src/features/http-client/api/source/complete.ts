/** Completion in `.http` text: requests of the project, methods, headers, variables, tags and checks. */
import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { searchEndpoints } from "@/workbench/contributions";
import { completionTarget } from "../../endpoints";
import { useEndpoints } from "../../endpointsWindow/store";
import { headerCompletion, headerTarget } from "../../headers";
import { METHODS } from "../../scriptScan";
import { endpointOf, routeName, type Route } from "../cover";
import type { StepRun } from "../flowRun";
import { stepAt, type HttpFile, type HttpStep } from "../httpFile";
import { nameOf, paramOf, variableOf } from "../needs";
import { operationOf, type OpenApi } from "../openapi";
import { useApi } from "../project";
import { jsonOf } from "../results";
import { SIGNED_OUT } from "../setup";
import { isSecretName } from "../values";
import { useEnvironmentValues } from "./environment";
import { fileOf } from "./model";
import type { SourceHost } from "./host";
import { MADE, scopeAt, type Known } from "./scope";

type Option = Completion & { typeText?: string; icon?: string | null };

export interface Around {
  file: HttpFile;
  results: readonly (StepRun | null)[];
  endpoints: readonly Route[];
  doc: OpenApi | null;
  scope: (step: number) => Known[];
  profiles: readonly string[];
  /** The last answer's body, by step. */
  answer: (step: number) => unknown;
}

const oneLine = (text: string, max = 40) => {
  const line = text.replace(/\s+/g, " ");
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

/** `/orders/{id}` as a request asks for it, with what `typed` already says in place; null when it doesn't fit. */
export function fitPath(typed: string, url: string): string | null {
  const parts = url.split("/");
  const given = typed.split("/");
  if (given.length > parts.length) return null;
  let at = -1;
  const out = parts.map((part, i) => {
    const param = paramOf(part) !== null;
    if (part) at++;
    const own = param ? `{{${variableOf(url, at)}}}` : part;
    const has = given[i];
    if (has === undefined) return own;
    if (i === given.length - 1) return own.toLowerCase().startsWith(has.toLowerCase()) ? own : null;
    return has === part ? part : param && has ? has : null;
  });
  return out.includes(null) ? null : out.join("/");
}

const titles = new WeakMap<Route, string>();

/** "Remove an order": the API's own words when its document has them. */
function about(e: Route, around: Around): string {
  const summary = operationOf(around.doc, e.method, e.url)?.raw.summary;
  if (typeof summary === "string" && summary.trim()) return oneLine(summary.trim(), 60);
  let title = titles.get(e);
  if (title === undefined) {
    // Its name depends on what is below it only.
    const below = around.endpoints.filter((o) => o.url.startsWith(e.url));
    titles.set(e, (title = nameOf(e, below).title));
  }
  return title;
}

const usedRoutes = (around: Around) =>
  new Set(
    around.file.steps.flatMap((s) => {
      const e = endpointOf(around.endpoints, s.method, s.url);
      return e ? [routeName(e)] : [];
    }),
  );

/** Whether a request line can stand where `before` ends its last line. */
const requestFits = (before: string) => {
  const line = before.slice(0, before.lastIndexOf("\n") + 1);
  return completionTarget(`${line}GET /`, line.length + 5) !== null;
};

function requests(text: string, pos: number, explicit: boolean, around: Around): CompletionResult | null {
  const before = text.slice(0, pos);
  const start = before.lastIndexOf("\n") + 1;
  const line = before.slice(start);
  // The path of an address that is there.
  const target = /^\s*[A-Z]+\s+\S/.test(line) ? completionTarget(text, pos) : null;
  const seen = new Set<string>();
  if (target && (target.prefix || !/\s$/.test(line))) {
    const options = around.endpoints.flatMap((e): Option[] => {
      if (e.method !== target.method && (e.method !== "*" || target.isCustom)) return [];
      const label = fitPath(target.prefix, e.url);
      if (label === null || seen.has(label)) return [];
      seen.add(label);
      return [{ label, typeText: about(e, around), icon: null, type: "url" }];
    });
    return options.length ? { from: target.from, options } : null;
  }
  // A whole request, from its method or from a part of its path.
  const typed = /^\s*([A-Za-z]*(?:\s+[^\s{/]*)?)$/.exec(line)?.[1];
  if (typed === undefined || (!typed && !explicit) || !requestFits(before)) return null;
  const from = pos - typed.length;
  const used = usedRoutes(around);
  const method = /^([A-Z]+)\s/.exec(typed)?.[1];
  const whole = around.endpoints.flatMap((e): Option[] => {
    const verb = e.method === "*" ? (method ?? "GET") : e.method;
    const label = `${verb} {{host}}${fitPath("", e.url) ?? e.url}`;
    if (seen.has(label)) return [];
    seen.add(label);
    // What the file does not ask yet comes first.
    return [{ label, typeText: about(e, around), icon: null, type: "url", boost: used.has(routeName(e)) ? 0 : 5 }];
  });
  const methods = /\s/.test(typed)
    ? []
    : METHODS.map((m): Option => ({ label: m, apply: `${m} `, icon: null, type: "keyword", boost: -5 }));
  const options = [...whole, ...methods];
  return options.length ? { from, options } : null;
}

/** Takes the place of a name, and leaves the caret behind the braces, there or not yet. */
const applyVariable = (view: EditorView, option: Completion, from: number, to: number) => {
  const after = /^[\w.$-]*[ \t]*(\}{0,2})/.exec(view.state.sliceDoc(to, to + 200))!;
  const end = to + (after[1] ? after[0].length : 0);
  const insert = `${option.label}}}`;
  view.dispatch({
    changes: { from, to: end, insert },
    selection: { anchor: from + insert.length },
    userEvent: "input.complete",
  });
};

function variables(line: string, pos: number, step: number, around: Around): CompletionResult | null {
  const typed = /\{\{[ \t]*([\w.$-]*)$/.exec(line)?.[1];
  if (typed === undefined) return null;
  const known = around.scope(step).map((v, i): Option => ({
    label: v.name,
    detail: v.value === null ? undefined : oneLine(v.value),
    typeText: v.from,
    icon: null,
    type: "variable",
    apply: applyVariable,
    boost: Math.max(0, 40 - i),
  }));
  const made = MADE.map((label): Option => ({
    label,
    typeText: tx("made for each request"),
    icon: null,
    type: "constant",
    apply: applyVariable,
    boost: -20,
  }));
  return { from: pos - typed.length, options: [...known, ...made], validFor: /^[\w.$-]*$/ };
}

function tags(line: string, pos: number, step: number, around: Around): CompletionResult | null {
  const tag = /^\s*(?:#|\/\/)\s*@(\w*)$/.exec(line)?.[1];
  if (tag !== undefined) {
    const options: Option[] = [
      ["name", tx("what other requests call it")] as const,
      ["needs", tx("requests that run first")] as const,
      ["as", tx("the sign-in profile")] as const,
      ...(around.file.title === null ? [["flow", tx("makes the file a flow")] as const] : []),
    ].map(([label, typeText]) => ({ label, typeText, apply: `${label} `, icon: null, type: "keyword" }));
    return { from: pos - tag.length, options, validFor: /^\w*$/ };
  }
  const needs = /^\s*(?:#|\/\/)\s*@needs[ \t=]+(?:.*[\s,])?#?([^\s,#]*)$/.exec(line)?.[1];
  if (needs !== undefined) {
    const options = around.file.steps.flatMap((s, i): Option[] =>
      s.id && i !== step
        ? [{ label: s.id, typeText: s.title, icon: null, type: "function", boost: i < step ? 5 : 0 }]
        : [],
    );
    return options.length ? { from: pos - needs.length, options } : null;
  }
  const as = /^\s*(?:#|\/\/)\s*@as[ \t=]+(.*)$/.exec(line)?.[1];
  if (as === undefined) return null;
  const options = [
    ...around.profiles.map((label): Option => ({ label, icon: null, type: "class" })),
    { label: SIGNED_OUT, typeText: tx("signed out"), icon: null, type: "keyword" },
  ];
  return { from: pos - as.length, options };
}

/** The fields of the last answer after `response.body.`, else the words a check is made of. */
function script(line: string, pos: number, step: number, around: Around): CompletionResult | null {
  const word = /[A-Za-z_$][\w$]*(?:\.[\w$]+|\[\d+\])*\.?$/.exec(line)?.[0];
  if (!word) return null;
  const path = /^response\.body((?:\.[\w$]+|\[\d+\])*)\.([\w$]*)$/.exec(word);
  if (path) {
    let at = around.answer(step);
    for (const part of path[1]!.split(/[.[\]]/).filter(Boolean))
      at = typeof at === "object" && at !== null ? (at as Record<string, unknown>)[part] : undefined;
    if (typeof at !== "object" || at === null || Array.isArray(at)) return null;
    const options = Object.entries(at)
      .filter(([name]) => /^[A-Za-z_$][\w$]*$/.test(name))
      .map(([label, value]): Option => ({
        label,
        detail: isSecretName(label) ? undefined : oneLine(JSON.stringify(value) ?? "", 30),
        icon: null,
        type: "property",
      }));
    return options.length ? { from: pos - path[2]!.length, options, validFor: /^[\w$]*$/ } : null;
  }
  const typed = /^[\w$.]*$/.test(word) ? word : null;
  if (!typed) return null;
  const words: [string, string, string?][] = [
    ["client.test", 'client.test("", () => client.assert());', tx("a check")],
    ["client.assert", "client.assert()"],
    ["client.global.set", 'client.global.set("", response.body);', tx("passes a value on")],
    ["client.global.get", 'client.global.get("")'],
    ["client.log", "client.log()"],
    ["response.status", "response.status"],
    ["response.body", "response.body"],
    ["response.headers.valueOf", 'response.headers.valueOf("")'],
  ];
  return {
    from: pos - typed.length,
    options: words.map(([label, insert, typeText]): Option => ({
      label,
      typeText,
      icon: null,
      type: "function",
      apply: (view, _option, from, to) => {
        // The caret goes where the first thing is still missing.
        const gap = insert.search(/""|\(\)(?! =>)/);
        view.dispatch({
          changes: { from, to, insert },
          selection: { anchor: from + (gap < 0 ? insert.length : gap + 1) },
          userEvent: "input.complete",
        });
      },
    })),
    validFor: /^[\w$.]*$/,
  };
}

/** Values the file already gives that header, before the usual ones. */
function headers(context: CompletionContext, around: Around): CompletionResult | null {
  const usual = headerCompletion(context);
  const target = headerTarget(context.state.doc.toString(), context.pos);
  if (target?.kind !== "value") return usual;
  const name = target.name.toLowerCase();
  const own = new Set(
    around.file.steps.flatMap((s) =>
      s.headers.filter(([k, v]) => k.toLowerCase() === name && v.trim()).map(([, v]) => v),
    ),
  );
  own.delete(target.prefix);
  const options = [
    ...[...own].map((label): Option => ({ label, icon: null, type: "constant", boost: 5 })),
    ...(usual?.options.filter((o) => !own.has(o.label)) ?? []),
  ];
  return options.length ? { from: target.from, options } : null;
}

const inScript = (step: HttpStep | undefined, pos: number) =>
  !!step?.at.scripts.some((s) => s.inner.from <= pos && pos <= s.inner.to);

export function completeHttp(context: CompletionContext, around: Around): CompletionResult | null {
  const { state, pos } = context;
  const from = state.doc.lineAt(pos).from;
  const line = state.sliceDoc(from, pos);
  const step = stepAt(around.file, pos);
  const at = around.file.steps[step];
  if (inScript(at, pos)) return script(line, pos, step, around);
  const comment = tags(line, pos, step, around);
  if (comment || /^\s*(?:#|\/\/)/.test(line)) return comment;
  return (
    variables(line, pos, step < 0 && around.file.steps.length === 0 ? 0 : step, around) ??
    requests(state.doc.toString(), pos, context.explicit, around) ??
    headers(context, around)
  );
}

export function scopeOf(state: EditorState, host: SourceHost | null, step: number): Known[] {
  const file = fileOf(state);
  const environment = host?.path ? useEnvironmentValues.getState().byPath[host.path] : undefined;
  return scopeAt(file, step, host?.results(file.steps) ?? [], environment, useApi.getState().address);
}

/** `host` is null for text that is nowhere saved: it still knows the project's endpoints. */
export const httpCompletion =
  (host: SourceHost | null) =>
  async (context: CompletionContext): Promise<CompletionResult | null> => {
    const list = useEndpoints.getState();
    const root = useProject.getState().project?.root ?? null;
    const endpoints = list.loaded ? list.endpoints.map((e) => e.entry) : await searchEndpoints(root).catch(() => []);
    if (context.aborted) return null;
    const file = fileOf(context.state);
    const results = host?.results(file.steps) ?? [];
    const { openapi, setup } = useApi.getState();
    return completeHttp(context, {
      file,
      results,
      endpoints,
      doc: openapi,
      scope: (step) => scopeOf(context.state, host, step),
      profiles: Object.keys(setup?.profiles ?? {}),
      answer: (step) => {
        const id = results[step]?.result?.exchange;
        return id ? jsonOf(host?.exchanges()[id]?.response?.body) : undefined;
      },
    });
  };
