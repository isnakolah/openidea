/** The variables a request can read at a place in the file, with what they were last. Pure. */
import { tx } from "@/platform/i18n";
import type { StepRun } from "../flowRun";
import type { HttpFile } from "../httpFile";
import { HIDDEN, isSecretName } from "../values";
import type { EnvironmentValue } from "./environment";

export interface Known {
  name: string;
  /** Null while nothing gave it one. */
  value: string | null;
  /** "Create an order", "http-client environment". */
  from: string;
}

/** Text for each call, and made anew for each request. */
export const MADE = ["$uuid", "$timestamp", "$isoTimestamp", "$randomInt"] as const;

/**
 * `step`: the request that reads, -1 above the first. The nearest first: what the requests before
 * it pass on, the file's own, the environment's, and the project's address as `host`.
 */
export function scopeAt(
  file: HttpFile,
  step: number,
  results: readonly (StepRun | null)[],
  environment: Readonly<Record<string, EnvironmentValue>> = {},
  address: string | null = null,
): Known[] {
  const out = new Map<string, Known>();
  const add = (name: string, value: string | null, from: string, secret = false) => {
    if (!out.has(name))
      out.set(name, { name, value: value !== null && (secret || isSecretName(name)) ? HIDDEN : value, from });
  };
  for (let i = Math.min(step - 1, file.steps.length - 1); i >= 0; i--) {
    const s = file.steps[i]!;
    for (const { name } of s.sets) {
      const saved = results[i]?.result?.saved.find((v) => v.name === name);
      const pass = s.passes.find((p) => p.name === name);
      add(name, saved?.value ?? null, s.title, !!saved?.secret || (!!pass && isSecretName(pass.from)));
    }
  }
  // Its own script sets what the request itself reads, when it stands above it.
  const own = file.steps[step];
  for (const { name, line } of own?.sets ?? [])
    if (line < own!.requestLine) {
      const used = results[step]?.result?.uses.find((v) => v.name === name);
      add(name, used?.value ?? null, own!.title, !!used?.secret);
    }
  for (const v of [...file.variables].reverse()) add(v.name, v.value, tx("this file"));
  for (const [name, v] of Object.entries(environment)) add(name, v.value, tx("the environment"), v.secret);
  add("host", address, tx("the API's address"));
  return [...out.values()];
}
