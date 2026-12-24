/** Which request of a file a run's step was, after the file changed since. Pure. */
import type { Check, FlowStep } from "./flowParts";
import type { HttpStep } from "./httpFile";
import { readHttp } from "./source/model";

const prints = new WeakMap<object, string>();

/** What the API gets of a step, and the scripts that make it: its answer is about nothing else. */
export function printOf(step: FlowStep): string {
  let print = prints.get(step);
  if (print === undefined) {
    const above = step.preamble.map((l) => l.trim()).filter((l) => l && !/^(?:#|\/\/)/.test(l));
    print = JSON.stringify([step.method, step.url, step.headers, step.body.trim(), step.as, step.after ?? [], above]);
    prints.set(step, print);
  }
  return print;
}

let known: { text: string; steps: readonly HttpStep[] }[] = [];

/** The steps of a run's text. The last few texts are kept: every render asks. */
export function stepsSent(text: string): readonly HttpStep[] {
  const at = known.find((k) => k.text === text);
  if (at) return at.steps;
  const { steps } = readHttp(text).file;
  known = [{ text, steps }, ...known].slice(0, 12);
  return steps;
}

/** Per step of `now`, the step of `sent` it was; null for one that is new since. */
export function placesIn(sent: readonly HttpStep[], now: readonly FlowStep[]): (HttpStep | null)[] {
  const left = new Set(sent);
  const out: (HttpStep | null)[] = now.map(() => null);
  const take = (is: (was: HttpStep, step: FlowStep, i: number) => boolean) =>
    now.forEach((step, i) => {
      if (out[i]) return;
      for (const was of left)
        if (is(was, step, i)) {
          out[i] = was;
          left.delete(was);
          return;
        }
    });
  const same = (was: HttpStep, step: FlowStep) => printOf(was) === printOf(step);
  take((was, step, i) => sent[i] === was && same(was, step));
  take(same);
  // Edited since: by its name, else by its place.
  take((was, step) => was.method === step.method && ((!!was.id && was.id === step.id) || was.title === step.title));
  take((was, step, i) => was.method === step.method && sent[i] === was);
  return out;
}

const sameCheck = (a: Check & { name?: string }, b: Check & { name?: string }) =>
  a.name === b.name && a.subject === b.subject && a.op === b.op && a.value === b.value;

/** Per check of `now`, its place among those of `sent`; -1 for one written or changed since. */
export function checksIn(
  sent: readonly (Check & { name?: string })[],
  now: readonly (Check & { name?: string })[],
): number[] {
  const left = new Set(sent.keys());
  return now.map((c) => {
    const at = [...left].find((i) => sameCheck(sent[i]!, c));
    if (at === undefined) return -1;
    left.delete(at);
    return at;
  });
}
