/** The environments of a request file as menu rows. */
import type { MenuItem } from "@/ui";
import {
  activeEnvironmentSource,
  effectiveEnvironment,
  loadEnvironments,
  openEnvironmentFile,
  setEnvironment,
  setEnvironmentSource,
  useHttpClient,
} from "../store";

export function environmentItems(path: string): MenuItem[] {
  const { environmentSources, environments, envSourceByFile } = useHttpClient.getState();
  const sources = environmentSources[path] ?? [];
  const source = activeEnvironmentSource(sources, envSourceByFile[path]);
  const names = source?.environments ?? environments[path] ?? [];
  const chosen = effectiveEnvironment(path);
  return [
    ...(names.length
      ? ([
          { kind: "header", label: "Environment" },
          { id: "env:", label: "No Environment", checked: !chosen, run: () => setEnvironment(path, null) },
          ...names.map((name): MenuItem => ({
            id: `env:${name}`,
            label: name,
            verbatim: true,
            checked: name === chosen,
            run: () => setEnvironment(path, name),
          })),
        ] satisfies MenuItem[])
      : []),
    ...(sources.length > 1
      ? ([
          { kind: "header", label: "Environment file" },
          ...sources.map((s): MenuItem => ({
            id: `source:${s.dir}`,
            label: s.label,
            verbatim: true,
            checked: s.dir === source?.dir,
            run: () => setEnvironmentSource(path, s.dir),
          })),
        ] satisfies MenuItem[])
      : []),
    ...(names.length ? [{ kind: "separator" } as const] : []),
    { id: "reload", label: "Reload Environments", icon: "refresh", run: () => void loadEnvironments(path) },
    {
      id: "public",
      label: "Add Environment to Public File",
      run: () => void openEnvironmentFile(path, false),
    },
    {
      id: "private",
      label: "Add Environment to Private File",
      run: () => void openEnvironmentFile(path, true),
    },
  ];
}
