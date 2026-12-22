/** What a call that runs something came to, and the page a browser call was on, read from its answer. Pure. */
import { toolRun } from "../timeline";
import type { ToolEntry } from "../follow/model";
import type { Step } from "../follow/steps";

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

function json(text: string | null): Json | null {
  if (!text?.trimStart().startsWith("{")) return null;
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** One problem of a build: "src/A.cs:12: error text". */
function problemLine(p: Json): string {
  const place = text(p.file) && (typeof p.line === "number" ? `${text(p.file)}:${p.line}: ` : `${text(p.file)}: `);
  return [`${place}${text(p.message)}`, text(p.description)].filter(Boolean).join("\n");
}

export interface Result {
  command: string;
  output: string;
  exitCode: number | null;
  state: "running" | "done" | "failed";
  /** How long it took, once it ended and its times are known. */
  took: number | null;
}

function answerOf(call: ToolEntry): Pick<Result, "output" | "exitCode"> & { failed: boolean } {
  const value = json(call.output);
  if (!value) {
    const { output, exitCode } = toolRun(call);
    return { output, exitCode, failed: exitCode !== null && exitCode !== 0 };
  }
  const exitCode = typeof value.exitCode === "number" ? value.exitCode : null;
  const problems = Array.isArray(value.problems) ? value.problems.filter(isObject).map(problemLine) : [];
  const said = [text(value.output), problems.join("\n"), text(value.error), text(value.detail)].filter(Boolean);
  // An answer that is only facts is shown as it came, one to a line.
  const facts = "output" in value || "problems" in value ? "" : JSON.stringify(value, null, 2);
  return {
    output: said.join("\n") || facts,
    exitCode,
    failed: value.isSuccess === false || !!text(value.error) || (exitCode !== null && exitCode !== 0),
  };
}

/** What `step` ran and what came of it: its first call starts it, the later ones wait for it. */
export function resultOf(step: Step): Result {
  const first = step.calls[0]!;
  const last = step.calls.at(-1)!;
  const answers = step.calls.filter((c) => c.output).map(answerOf);
  const answer = answers.at(-1);
  const { startedMs } = first;
  const { endedMs } = last;
  return {
    command: first.command ?? toolRun(first).command ?? first.title,
    output: answers
      .map((a) => a.output)
      .filter(Boolean)
      .join("\n"),
    exitCode: answer?.exitCode ?? null,
    state: step.running ? "running" : answer?.failed ? "failed" : "done",
    took: step.running || startedMs == null || endedMs == null ? null : Math.max(0, endedMs - startedMs),
  };
}

const ADDRESS = /\bhttps?:\/\/[^\s"'<>)\]]+/;

/** The page the step is on: the address its newest call names; null when none does. */
export function addressOf(step: Step): string | null {
  for (const call of [...step.calls].reverse()) {
    const url = text(json(call.output)?.url) || ADDRESS.exec(call.output ?? "")?.[0] || ADDRESS.exec(call.title)?.[0];
    if (url) return url;
  }
  return null;
}

/** The newest picture the step's calls brought back. */
export const pictureOf = (step: Step) => step.calls.findLast((c) => c.images?.length)?.images?.at(-1) ?? null;
