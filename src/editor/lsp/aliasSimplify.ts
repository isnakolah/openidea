/**
 * Roslyn's "Name can be simplified" (IDE0001, IDE0002) on the target of a using alias,
 * `using Outcome = Outcome<A, B>;`: the only simpler name it finds is the alias itself, so it
 * fades the whole target and its fix leaves `using Outcome = Outcome;`. The IDE shows neither.
 */
import type { Text } from "@codemirror/state";
import type { CodeAction, Diagnostic } from "@/bindings";

const SIMPLIFY_CODES = new Set(["IDE0001", "IDE0002"]);
const SIMPLIFY_TITLE = /^Simplify (name|member access)\b/i;
/** A using alias up to its `=`, from the start of the statement. */
const ALIAS_HEAD = /^\s*(?:global\s+)?using\s+(?:static\s+)?@?\w+\s*=/;
/** How far back an alias's statement may start: aliases of long generic types span lines. */
const LOOK_BACK = 4000;

/** Whether `pos` is inside the target of a `using X = …;` alias in `doc`. */
export function inAliasTarget(doc: Text, pos: number): boolean {
  const from = Math.max(0, pos - LOOK_BACK);
  const before = doc.sliceString(from, pos);
  const start = Math.max(before.lastIndexOf(";"), before.lastIndexOf("{"), before.lastIndexOf("}"));
  if (start < 0 && from > 0) return false;
  return ALIAS_HEAD.test(before.slice(start + 1));
}

/** Roslyn's simplify-name hint on an alias target. */
export function isAliasSimplify(doc: Text, d: Pick<Diagnostic, "code">, from: number): boolean {
  return !!d.code && SIMPLIFY_CODES.has(d.code) && inAliasTarget(doc, from);
}

/** `actions` at `from` without Roslyn's simplify-name fix when `from` is on an alias target. */
export function withoutAliasSimplify(doc: Text, from: number, actions: CodeAction[]): CodeAction[] {
  if (!actions.some((a) => SIMPLIFY_TITLE.test(a.title))) return actions;
  if (!inAliasTarget(doc, from)) return actions;
  return actions.filter(
    (a) => !SIMPLIFY_TITLE.test(a.title) && !a.diagnostics?.some((d) => d.code && SIMPLIFY_CODES.has(d.code)),
  );
}
