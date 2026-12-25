/** Sending the requests of a `.http` file as its editor shows it, and what the runs say about it now. */
import { isCancelled, type HttpRunCheck, type HttpStepResult } from "@/platform/ipc";
import {
  copyAsCurl,
  effectiveEnvironment,
  effectiveEnvironmentSource,
  ensureEnvironmentsLoaded,
  notifySendFailed,
  refreshHistory,
} from "../store";
import { readText } from "./files";
import type { HttpStep } from "./httpFile";
import { httpDoc } from "./httpDoc";
import { useApi } from "./project";
import { startRun, stopRun, type Run } from "./runs";
import { profileFor } from "./send";
import { checksIn, placesIn, printOf, stepsSent } from "./sent";
import { readHttp } from "./source/model";

/** Sends requests of `text` by the numbers the backend counts with. A run that can't start says why. */
export async function runRequests(
  path: string,
  text: string,
  { only = null, from = null }: { only?: number | null; from?: number | null } = {},
): Promise<void> {
  try {
    await ensureEnvironmentsLoaded(path);
    const envDir = effectiveEnvironmentSource(path);
    const { file } = readHttp(text);
    await startRun(path, {
      path,
      text,
      only,
      from,
      env: effectiveEnvironment(path, undefined, envDir),
      envDir,
      profile: profileFor(path),
      address: useApi.getState().address,
      title: only === null ? file.title : (file.steps.find((s) => s.request === only)?.title ?? null),
    });
  } catch (e) {
    if (!isCancelled(e)) notifySendFailed(e);
  } finally {
    void refreshHistory();
  }
}

/** Steps, not requests; the whole file without either. Sends the text as it is shown, saved or not. */
export async function runHttp(path: string, { only, from }: { only?: number; from?: number } = {}): Promise<void> {
  const text = httpDoc(path)?.text ?? (await readText(path));
  if (text === null) return;
  const { steps } = readHttp(text).file;
  const request = (step: number | undefined) => (step === undefined ? null : steps[step]?.request);
  const [one, first] = [request(only), request(from)];
  if (one !== undefined && first !== undefined) await runRequests(path, text, { only: one, from: first });
}

export const stopHttp = (path: string): void => stopRun(path);

export async function copyStepAsCurl(path: string, step: number): Promise<void> {
  const doc = httpDoc(path);
  const at = doc?.file.steps[step];
  if (at) await copyAsCurl(path, doc.text, at.request);
}

/** What `step` of `text` was when `run` sent it; null when the run is another's or the step is new. */
export function stepThen(run: Pick<Run, "text">, step: HttpStep, text: string): HttpStep | null {
  if (run.text === undefined) return null;
  const { steps } = readHttp(text).file;
  // An endpoint's page reads its own draft: the step is found by its number.
  const at = steps.findIndex((s) => s.request === step.request);
  return at < 0 ? null : (placesIn(stepsSent(run.text), steps)[at] ?? null);
}

/** That request changed since `run`: its answer is about another one. */
export function stepIsStale(run: Pick<Run, "text">, step: HttpStep, text: string): boolean {
  if (run.text === undefined || run.text === text) return false;
  const then = stepThen(run, step, text);
  return !then || printOf(then) !== printOf(step);
}

/** Per check of the step, how it went; null for one that did not run. `then`: the step as it was sent. */
export function checkResults(
  step: Pick<HttpStep, "checks">,
  result: Pick<HttpStepResult, "checks">,
  then: Pick<HttpStep, "checks"> | null = null,
): (HttpRunCheck | null)[] {
  const used = new Map<string, number>();
  const byPlace = (then ?? step).checks.map(({ name }) => {
    const nth = used.get(name) ?? 0;
    used.set(name, nth + 1);
    return result.checks.filter((c) => c.name === name)[nth] ?? null;
  });
  return then ? checksIn(then.checks, step.checks).map((at) => byPlace[at] ?? null) : byPlace;
}
