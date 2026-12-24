/**
 * A flow is a `.http` file: requests sent in order, each with its checks and the values it passes
 * to later ones. The form edits the file's own text, so the file stays the only copy: steps the
 * user or an agent wrote by hand keep every line the form doesn't know.
 *
 * ```text
 * # @flow Complete a todo
 * # @as Member
 *
 * ### Create todo
 * # @name createTodo
 * # @needs signIn
 * POST {{host}}/api/v1/todos
 * …
 * > {%
 * client.test("Status is 201", function () { client.assert(response.status === 201); });
 * client.global.set("todoId", response.body.id);
 * %}
 * ```
 */
import { applyEdits, changeStep, insertAt, moveStepTo, removeStep, rewriteStep } from "./httpEdit";
import { parseHttp } from "./httpFile";
import type { Flow, FlowStep } from "./flowParts";

export * from "./flowParts";

/** A flow without the places of its parts. */
export function parseFlow(text: string): Flow {
  const { title, as, head, steps } = parseHttp(text);
  return { title, as, head, steps: steps.map(plainStep) };
}

const plainStep = (s: ReturnType<typeof parseHttp>["steps"][number]): FlowStep => ({
  title: s.title,
  id: s.id,
  needs: s.needs,
  as: s.as,
  method: s.method,
  url: s.url,
  headers: s.headers,
  body: s.body,
  checks: s.checks.map(({ subject, op, value }) => ({ subject, op, value })),
  passes: s.passes.map(({ from, name }) => ({ from, name })),
  script: s.script,
  preamble: s.preamble,
  after: s.after,
  line: s.line,
  requestLine: s.requestLine,
  endLine: s.endLine,
  request: s.request,
});

/** `text` with step `index` changed to `step`, the rest of the file untouched; `null` removes the step. */
export function replaceStep(text: string, index: number, step: FlowStep | null): string {
  const file = parseHttp(text);
  if (!file.steps[index]) return text;
  const edits = step ? (changeStep(file, index, step) ?? rewriteStep(file, index, step)) : removeStep(file, index);
  return applyEdits(text, edits);
}

/** `text` with `step` before step `index` (at the end when there is none). */
export const insertStep = (text: string, index: number, step: FlowStep): string =>
  applyEdits(text, insertAt(parseHttp(text), index, step));

/** `text` with step `from` moved to where step `to` is. */
export const moveStep = (text: string, from: number, to: number): string =>
  applyEdits(text, moveStepTo(parseHttp(text), from, to));

/** `complete-a-todo` for "Complete a todo": a flow's file name. */
export const slug = (title: string) =>
  title
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "") || "flow";

/** `Complete a todo` for `complete-a-todo.http`. */
export function titleOfFile(path: string): string {
  const name = path
    .slice(path.lastIndexOf("/") + 1)
    .replace(/\.(?:http|rest)$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}
