/**
 * Which .NET project a file belongs to and which loopback ports it serves on: the nearest
 * `.csproj` above the file, `Properties/launchSettings.json`'s `applicationUrl`s and the web run
 * configurations started from that project. Pure helpers; `routeIndex` feeds them files.
 */

/** A `.csproj` and its folder (absolute, `/`-separated). */
export interface ProjectRef {
  /** The file name without `.csproj`: `Ra.CertificationManager.Web`. */
  name: string;
  csproj: string;
  dir: string;
}

const norm = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "");
const dirOf = (path: string) => norm(path).slice(0, Math.max(0, norm(path).lastIndexOf("/")));

export function projectRef(csproj: string): ProjectRef {
  const path = norm(csproj);
  const file = path.slice(path.lastIndexOf("/") + 1);
  return { name: file.replace(/\.csproj$/i, ""), csproj: path, dir: dirOf(path) };
}

/** The project of `path`: the `.csproj` in the deepest folder above it. */
export function projectOfPath(path: string, csprojs: readonly string[]): ProjectRef | null {
  const file = norm(path);
  let best: ProjectRef | null = null;
  for (const csproj of csprojs) {
    const ref = projectRef(csproj);
    if (file.startsWith(`${ref.dir}/`) && (!best || ref.dir.length > best.dir.length)) best = ref;
  }
  return best;
}

/** Whether `path` (a folder or file) is `project`'s folder or inside it. */
export function isInProject(path: string, project: ProjectRef): boolean {
  const p = norm(path);
  return p === project.dir || p.startsWith(`${project.dir}/`) || p === project.csproj;
}

const LOOPBACK = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0|\*|\+|(?:[\w-]+\.)*localhost)$/i;

/** The port of a loopback URL (`https://localhost:5501`), or null. Wildcard hosts (`http://*:80`) count. */
export function loopbackPort(url: string): number | null {
  const m = /^(https?):\/\/([^/:]+|\[[^\]]+\])(?::(\d+))?/i.exec(url.trim());
  if (!m || !LOOPBACK.test(m[2]!)) return null;
  if (m[3]) return Number(m[3]);
  return m[1]!.toLowerCase() === "https" ? 443 : 80;
}

/** The loopback ports of every profile's `applicationUrl` in a `launchSettings.json`. */
export function launchSettingsPorts(json: string): number[] {
  let parsed: unknown;
  try {
    // launchSettings.json may start with a byte order mark.
    parsed = JSON.parse(json.replace(/^﻿/, ""));
  } catch {
    return [];
  }
  const profiles = (parsed as { profiles?: Record<string, { applicationUrl?: unknown }> } | null)?.profiles;
  const ports = new Set<number>();
  for (const profile of Object.values(profiles ?? {})) {
    const urls = typeof profile?.applicationUrl === "string" ? profile.applicationUrl : "";
    for (const url of urls.split(";")) {
      const port = loopbackPort(url);
      if (port) ports.add(port);
    }
  }
  return [...ports].sort((a, b) => a - b);
}

/** A run configuration as far as it tells which project it starts. */
export interface RunTarget {
  name: string;
  cwd: string | null;
  args: readonly string[];
}

/** Whether `run` starts `project`: run in its folder, or naming its `.csproj` or folder in the arguments. */
export function runStartsProject(run: RunTarget, project: ProjectRef): boolean {
  if (run.cwd && isInProject(run.cwd, project)) return true;
  const lower = project.name.toLowerCase();
  const csprojFile = `${lower}.csproj`;
  const dirName = project.dir.slice(project.dir.lastIndexOf("/") + 1).toLowerCase();
  return run.args.some((arg) => {
    const a = norm(arg).toLowerCase();
    return a.endsWith(csprojFile) || a === dirName || a.endsWith(`/${dirName}`) || a.endsWith(`/${lower}`);
  });
}
