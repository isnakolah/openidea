/** What Claude is given before it writes flows, so it doesn't search or guess. */
import type { EndpointEntry } from "@/workbench/contributions";
import { clip, fenced, masked } from "./claude";
import { currentCoverage, entries, useApi, type ApiFile } from "./project";
import { endpointOf, routeName } from "./cover";
import { groupOf, paramOf, sourceOf } from "./needs";
import { answersOf, fieldsOf, needsSignIn, operationOf } from "./openapi";
import { lastResult, useRuns } from "./runs";

export function describeEndpoint(e: EndpointEntry) {
  const { openapi, flows, profiles } = useApi.getState();
  const op = operationOf(openapi, e.method, e.url);
  const needs = e.url
    .split("/")
    .filter(Boolean)
    .flatMap((part, i) => {
      const name = paramOf(part);
      if (!name) return [];
      const source = sourceOf(e.url, i, entries(), openapi);
      return [
        source
          ? `${name} from ${routeName(source.endpoint)} (${source.from})`
          : `${name}: not known, ask or pass values`,
      ];
    });
  const fields = openapi && op ? fieldsOf(openapi, op).filter((f) => f.in !== "path") : [];
  const signIn = openapi && op ? needsSignIn(openapi, op) : null;
  return {
    endpoint: routeName(e),
    handler: `${e.handler ?? e.methodName} (${e.rel}:${e.line + 1})`,
    ...(signIn === null ? {} : { signIn }),
    ...(fields.length
      ? {
          fields: fields.map((f) => ({
            name: f.name,
            in: f.in,
            required: f.required,
            example: f.example,
            ...(f.choices.length ? { choices: f.choices } : {}),
          })),
        }
      : {}),
    ...(openapi && op
      ? {
          answers: answersOf(openapi, op).map((a) => ({
            status: a.status,
            ...(a.codes.length ? { codes: a.codes } : {}),
          })),
        }
      : {}),
    ...(needs.length ? { needs } : {}),
    flows: (currentCoverage().byRoute.get(routeName(e)) ?? []).map((p) => flows.find((f) => f.path === p)?.title ?? p),
    ...(profiles.length ? {} : { note: "No sign-in profile is set up." }),
  };
}

/** Endpoints described in full; the rest are a `list_endpoints` away. */
const DESCRIBED = 12;
/** Examples that are not text: `true`, `42`, `["a"]`. */
const PLAIN = /^(?:true|false|null|-?\d+(?:\.\d+)?|[[{][^]*)$/;

function lines(e: EndpointEntry): string {
  const d = describeEndpoint(e);
  const fields = d.fields?.map((f) => {
    const example =
      f.example === undefined || f.example === ""
        ? ""
        : ` = ${PLAIN.test(String(f.example)) ? f.example : JSON.stringify(f.example)}`;
    return `${f.name}${example} (${f.in}${f.required ? ", required" : ""}${f.choices ? `, one of ${f.choices.join("/")}` : ""})`;
  });
  return [
    `- ${d.endpoint}, handled by ${d.handler}${d.signIn === undefined ? "" : d.signIn ? ", signed in" : ", no sign-in"}`,
    fields && `  fields: ${fields.join("; ")}`,
    d.answers?.length && `  answers: ${d.answers.map((a) => [a.status, ...(a.codes ?? [])].join(" ")).join("; ")}`,
    d.needs && `  needs: ${d.needs.join("; ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** The project's flow most like what is asked: about the same things, passing, and thorough. */
export function similarFlow(list: readonly EndpointEntry[]): ApiFile | null {
  const groups = new Set(list.map(groupOf));
  const { flows } = useApi.getState();
  const results = useRuns.getState().flows;
  const all = entries();
  const score = (f: ApiFile) => {
    const { steps } = f.flow;
    const related = steps.filter((s) => {
      const e = endpointOf(all, s.method, s.url);
      return e && groups.has(groupOf(e));
    }).length;
    const checks = steps.reduce((n, s) => n + s.checks.length, 0);
    return (
      (lastResult(results, f)?.passed ? 4 : 0) +
      (3 * related) / Math.max(1, steps.length) +
      Math.min(3, checks / Math.max(1, steps.length))
    );
  };
  const good = flows.filter((f) => f.flow.steps.length > 1 && lastResult(results, f)?.passed !== false);
  return good.toSorted((a, b) => score(b) - score(a))[0] ?? null;
}

/** Fields with valid examples, error codes, what each needs first, and a flow to write like. */
export function brief(list: readonly EndpointEntry[]): string {
  const covered = currentCoverage().byRoute;
  const open = list.filter((e) => !covered.has(routeName(e)));
  const about = open.length ? open : list;
  const more = about.length - DESCRIBED;
  const like = similarFlow(about);
  return [
    about.length > 0 && `What each takes and answers:\n${about.slice(0, DESCRIBED).map(lines).join("\n")}`,
    more > 0 && `${more} more are not described here: list_endpoints with a \`query\` tells the same about them.`,
    like &&
      `A flow of this project to write like, "${like.title}" (${like.rel}):\n${fenced(clip(masked(like.text), 4000), "http")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
