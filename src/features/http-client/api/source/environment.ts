/** What the environment files give a request file: names and values, for completion and hovers. */
import { create } from "zustand";
import { onEditorEvent } from "@/editor/api";
import { onIdeEvent } from "@/platform/ipc";
import {
  activeEnvironmentSource,
  effectiveEnvironment,
  isEnvironmentFile,
  loadEnvironments,
  useHttpClient,
} from "../../store";
import { readText } from "../files";
import { useApi } from "../project";
import { isSecretName } from "../values";

export interface EnvironmentValue {
  value: string;
  /** From the private file, or named like a secret: known, not shown. */
  secret: boolean;
}

export const useEnvironmentValues = create<{
  byPath: Readonly<Record<string, Readonly<Record<string, EnvironmentValue>>>>;
}>(() => ({ byPath: {} }));

const entries = (text: string | null, env: string): [string, unknown][] => {
  try {
    const all = JSON.parse(text ?? "{}") as Record<string, unknown> | null;
    const of = all?.[env];
    return typeof of === "object" && of !== null && !Array.isArray(of) ? Object.entries(of) : [];
  } catch {
    return [];
  }
};

/** In the order a request reads them: the chosen environment before `$shared`, private before public. */
export function environmentValues(
  publicText: string | null,
  privateText: string | null,
  env: string | null,
): Record<string, EnvironmentValue> {
  const out: Record<string, EnvironmentValue> = {};
  for (const name of [...(env ? [env] : []), "$shared"])
    for (const [text, secret] of [
      [privateText, true],
      [publicText, false],
    ] as const)
      for (const [key, value] of entries(text, name)) {
        if (Object.hasOwn(out, key) || value === null || typeof value === "object") continue;
        out[key] = { value: String(value), secret: secret || isSecretName(key) };
      }
  return out;
}

async function readValues(path: string): Promise<void> {
  const { environmentSources, envSourceByFile } = useHttpClient.getState();
  const dir = activeEnvironmentSource(environmentSources[path], envSourceByFile[path])?.dir;
  const env = effectiveEnvironment(path) ?? useApi.getState().setup?.environment ?? null;
  const file = (name: string) => (dir ? readText(`${dir}/${name}`) : Promise.resolve(null));
  const [shown, hidden] = await Promise.all([file("http-client.env.json"), file("http-client.private.env.json")]);
  const values = environmentValues(shown, hidden, env);
  useEnvironmentValues.setState((s) => ({ byPath: { ...s.byPath, [path]: values } }));
}

/** Keeps the environments of `path` and their values known while it is open. */
export function watchEnvironments(path: string): () => void {
  let live = true;
  const read = () => void (live && readValues(path).catch(() => {}));
  const load = () => void loadEnvironments(path).then(read);
  load();
  const offFiles = onIdeEvent("fsChanged", (e) => {
    if ([...e.created, ...e.modified, ...e.removed].some(isEnvironmentFile)) load();
  });
  const offSaves = onEditorEvent((e) => {
    if (e.type === "docSaved" && isEnvironmentFile(e.path)) load();
  });
  const offChoice = useHttpClient.subscribe((s, p) => {
    if (s.envByFile[path] !== p.envByFile[path] || s.envSourceByFile[path] !== p.envSourceByFile[path]) read();
  });
  return () => {
    live = false;
    offFiles();
    offSaves();
    offChoice();
  };
}
