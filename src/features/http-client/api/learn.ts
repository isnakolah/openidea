/** A correction someone makes to a flow Claude wrote can become a rule every later flow follows. */
import { create } from "zustand";
import { readText, writeText } from "./files";
import { checkLabel, opTakesValue, parseFlow, type Check } from "./flowFile";
import { rulesOf } from "./good";
import { loadApi, rulesPath } from "./project";

const KEY = "openidea.api.claudeFlows.v1";
const MAX = 60;

const read = (): Record<string, string> => {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
};

/** Flows Claude wrote and someone kept, as they were kept, by path. */
export const useKeptFlows = create<{ text: Readonly<Record<string, string>> }>(() => ({ text: read() }));

const save = (text: Record<string, string>) => {
  useKeptFlows.setState({ text });
  globalThis.localStorage?.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(text).slice(-MAX))));
};
export const rememberKept = (path: string, text: string) => save({ ...useKeptFlows.getState().text, [path]: text });

export interface Lesson {
  /** What was added, `updatedAt is later than createdAt`. */
  added: string;
  /** The rule it would be. */
  rule: string;
  /** The step it was added to. */
  step: number;
}

const same = (a: Check, b: Check) => a.subject === b.subject && a.op === b.op && a.value === b.value;
/** A rule holds for other flows too, so it names fields and not this flow's values. */
const general = (c: Check) => !opTakesValue(c.op) || /^(?:\{\{[\w.]+\}\}|true|false|null)$/.test(c.value);

const phrase = (c: Check) => checkLabel(c).replace(/\{\{([\w.]+)\}\}/g, "$1");

const AFTER: Record<string, string> = {
  POST: "After creating something",
  PUT: "After every edit",
  PATCH: "After every edit",
  DELETE: "After deleting something",
};

/** What someone corrected in `text` that other flows should do as well; null when nothing is. */
export function lesson(kept: string, text: string, rules: string | null): Lesson | null {
  const before = parseFlow(kept).steps;
  const after = parseFlow(text).steps;
  for (const [i, step] of after.entries()) {
    const was = before.find((s) => s.id !== null && s.id === step.id) ?? before[i];
    if (!was || was.method !== step.method) continue;
    const check = step.checks.find((c) => c.subject !== "status" && general(c) && !was.checks.some((w) => same(w, c)));
    if (!check) continue;
    const changed = after.slice(0, i + 1).findLast((s) => s.method !== "GET")?.method ?? "GET";
    const rule = `${AFTER[changed] ?? "When reading something"}, check that ${phrase(check)}`;
    return rulesOf(rules).some((r) => r.toLowerCase() === rule.toLowerCase())
      ? null
      : { added: phrase(check), rule, step: i };
  }
  return null;
}

/** "Add as a Rule": kept in http/rules.md, which every chat reads. */
export async function addRule(rule: string, path: string, text: string): Promise<void> {
  const file = rulesPath();
  const now = (await readText(file)) ?? "# Rules for this project's API flows\n";
  await writeText(file, `${now.trimEnd()}\n- ${rule}\n`);
  rememberKept(path, text);
  await loadApi();
}

/** "Just This Once": the correction stays in this flow only. */
export const justThisOnce = (path: string, text: string) => rememberKept(path, text);
