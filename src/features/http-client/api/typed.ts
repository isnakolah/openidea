/** What someone typed to add a request: an address, or words for Claude. Pure but for the endpoints it looks in. */
import type { EndpointEntry } from "@/workbench/contributions";
import { changedPart } from "./files";
import { withEndpoint } from "./create";
import { emptyStep, parseFlow, type FlowStep } from "./flowFile";
import { addStep, applyEdits, type Edits } from "./httpEdit";
import { parseHttp, type HttpFile } from "./httpFile";

const METHODS = "GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS";

/** `POST /orders`, `/orders`, `https://…`: a request as typed; null for words. */
export function typedRequest(text: string): { method: string; url: string } | null {
  const m = new RegExp(String.raw`^\s*(?:(${METHODS})\s+)?((?:/|https?://|\{\{)\S*)\s*$`, "i").exec(text);
  return m ? { method: (m[1] ?? "GET").toUpperCase(), url: m[2]! } : null;
}

export function stepTyped({ method, url }: { method: string; url: string }): FlowStep {
  const path = url.replace(/[?#].*$/, "");
  return emptyStep({ title: [method, path].join(" "), method, url: url.startsWith("/") ? `{{host}}${url}` : url });
}

/** The request in Claude's answer; null when it has none. */
export function stepAnswered(answer: string): FlowStep | null {
  const text = /```[\w-]*\n([\s\S]*?)```/.exec(answer)?.[1] ?? answer;
  const step = parseFlow(text).steps[0];
  if (!step?.url || !/^(?:\/|https?:\/\/|\{\{)/.test(step.url)) return null;
  return { ...step, url: step.url.startsWith("/") ? `{{host}}${step.url}` : step.url, preamble: [], script: "" };
}

/** `entry` after step `after`, with what it needs first; `at` is where it ends up. */
export function addEndpoint(file: HttpFile, entry: EndpointEntry, after: number): { edits: Edits; at: number } {
  const made = withEndpoint(file.text, entry, after);
  const count = parseFlow(made.text).steps.length - file.steps.length;
  const steps = parseFlow(made.text).steps.slice(made.at - count + 1, made.at + 1);
  let now = file;
  for (const [i, step] of steps.entries()) {
    const edits = addStep(now, step, after + i);
    if (!edits) return { edits: null, at: after };
    now = parseHttp(applyEdits(now.text, edits));
  }
  return { edits: [changedPart(file.text, now.text)], at: made.at };
}
