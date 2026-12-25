/** The project's `.http` files that aren't flows: anywhere in it, not only in the API folder. */
import { create } from "zustand";
import { call, commands, onIdeEvent } from "@/platform/ipc";
import { ipcPath } from "@/platform/paths";
import { tx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { writeText } from "./files";
import { openFlow } from "./open";
import { useApi } from "./project";

const MOST = 1_000;
const REQUESTS = /\.(?:http|rest)$/i;

export const useRequestFiles = create<{ root: string | null; paths: readonly string[] }>(() => ({
  root: null,
  paths: [],
}));

let seq = 0;

export async function loadRequestFiles(): Promise<void> {
  const root = useProject.getState().project?.root;
  const mine = ++seq;
  if (!root) return useRequestFiles.setState({ root: null, paths: [] });
  const found = await Promise.all(
    [".http", ".rest"].map((name) =>
      call(commands.findFiles(name, MOST)).then(
        (l) => l ?? [],
        () => [],
      ),
    ),
  );
  if (mine !== seq) return;
  const paths = new Set(found.flat().map((f) => ipcPath(String(f.path))));
  useRequestFiles.setState({ root, paths: [...paths].filter((p) => REQUESTS.test(p)).toSorted() });
}

/** Reads them, and again when one is added or removed. */
export function watchRequestFiles(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  void loadRequestFiles();
  const off = onIdeEvent("fsChanged", (e) => {
    if (![...e.created, ...e.removed].some((p) => REQUESTS.test(String(p)))) return;
    clearTimeout(timer);
    timer = setTimeout(() => void loadRequestFiles(), 250);
  });
  return () => {
    clearTimeout(timer);
    off();
  };
}

/** A file with one request to change, in the API folder. */
export async function newRequestFile(): Promise<void> {
  const taken = new Set([...useRequestFiles.getState().paths, ...useApi.getState().files.map((f) => f.path)]);
  const { dir } = useApi.getState();
  const folder = dir || `${ipcPath(useProject.getState().project!.root)}/http`;
  let path = `${folder}/requests.http`;
  for (let n = 2; taken.has(path); n++) path = `${folder}/requests-${n}.http`;
  await writeText(path, `### ${tx("New request")}\nGET {{host}}/\n`);
  await loadRequestFiles();
  openFlow(path, { view: "form" });
}
