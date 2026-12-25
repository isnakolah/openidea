/** What is at the path being typed. */
import { useEffect, useState } from "react";
import { call, callDesktop, commands, isTauri } from "@/platform/ipc";
import { isRemoteWindow } from "@/platform/remote";

const PAUSE_MS = 150;

const read = (path: string): Promise<string> =>
  isRemoteWindow() ? callDesktop<string>("fs_entry_kind", { path }) : call(commands.fsEntryKind(path));
const list = (path: string): Promise<unknown> =>
  isRemoteWindow() ? callDesktop("fs_read_dir", { path }) : call(commands.fsReadDir(path));

async function kindOf(path: string): Promise<"dir" | "file" | null> {
  const kind = await read(path);
  if (kind !== "symlink") return kind === "dir" || kind === "file" ? kind : null;
  return list(path).then(
    () => "dir",
    () => "file",
  );
}

/** `undefined` while it is looked up; `null` when nothing is there. */
export function useTypedPath(path: string | null): "dir" | "file" | null | undefined {
  const [seen, setSeen] = useState<{ path: string; kind: "dir" | "file" | null } | null>(null);
  useEffect(() => {
    if (path === null || !isTauri()) return;
    let over = false;
    const timer = setTimeout(() => {
      void kindOf(path)
        .catch(() => null)
        .then((kind) => {
          if (!over) setSeen({ path, kind });
        });
    }, PAUSE_MS);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [path]);
  if (path === null || !isTauri()) return null;
  return seen?.path === path ? seen.kind : undefined;
}
