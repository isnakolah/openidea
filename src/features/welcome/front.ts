/** The front page's content: read once the highlight rests on a project, given up when it moves on. */
import { useCallback, useEffect, useState } from "react";
import {
  call,
  commands,
  isCancelled,
  isErrorKind,
  nextRequestId,
  type FrontFactory,
  type ProjectFront,
  type RecentProject,
} from "@/platform/ipc";
import { parseRemoteLocation } from "@/platform/remote";
import { readProjectFront } from "./frontClient";

/** Moving through the list with the arrows reads nothing on the way. */
export const REST_MS = 120;
const KEPT = 30;

export type FrontStatus = "loading" | "ready" | "failed" | "missing" | "remote";

/** What was read last, shown at once when the highlight comes back while it is read again. */
const kept = new Map<string, ProjectFront>();

function keep(path: string, front: ProjectFront) {
  kept.delete(path);
  kept.set(path, front);
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
}

export const forgetFronts = () => kept.clear();

interface Read {
  path: string;
  front: ProjectFront | null;
  failed: "failed" | "missing" | null;
}

export interface Front {
  status: FrontStatus;
  front: ProjectFront | null;
  retry(): void;
  /** The factory after an answer, without reading everything again. */
  setFactory(factory: FrontFactory): void;
}

/** `version`: read again when it changes (what the list knows of the project's factory). */
export function useFront(project: Pick<RecentProject, "path" | "missing">, version: string): Front {
  const { path, missing } = project;
  const skip = parseRemoteLocation(path) ? "remote" : missing ? "missing" : null;
  const [read, setRead] = useState<Read | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (skip) return;
    let request: ReturnType<typeof nextRequestId> | null = null;
    let over = false;
    const timer = setTimeout(() => {
      request = nextRequestId();
      readProjectFront(path, request)
        .then((front) => {
          if (over) return;
          keep(path, front);
          setRead({ path, front, failed: null });
        })
        .catch((e: unknown) => {
          if (over || isCancelled(e)) return;
          const gone = isErrorKind(e, "notFound");
          if (gone) kept.delete(path);
          setRead({ path, front: gone ? null : (kept.get(path) ?? null), failed: gone ? "missing" : "failed" });
        })
        .finally(() => {
          request = null;
        });
    }, REST_MS);
    return () => {
      over = true;
      clearTimeout(timer);
      if (request !== null) void commands.cancelRequest(request).catch(() => undefined);
    };
  }, [path, skip, version, attempt]);

  const retry = useCallback(() => {
    setRead(null);
    setAttempt((n) => n + 1);
  }, []);
  const setFactory = useCallback(
    (factory: FrontFactory) => {
      const front = kept.get(path);
      if (!front) return;
      const next = { ...front, factory };
      keep(path, next);
      setRead({ path, front: next, failed: null });
    },
    [path],
  );

  if (skip) return { status: skip, front: null, retry, setFactory };
  const own = read?.path === path ? read : null;
  const front = own ? own.front : (kept.get(path) ?? null);
  // What was read before stays on screen when reading it again failed.
  const status = own?.failed === "missing" ? "missing" : front ? "ready" : own?.failed ? "failed" : "loading";
  return { status, front, retry, setFactory };
}

/**
 * Whether the person trusts the project, asked once it matters: only a trusted factory takes an answer from here.
 * `null` while it is not known.
 */
export function useTrusted(path: string, asked: boolean): boolean | null {
  const [seen, setSeen] = useState<{ path: string; trusted: boolean } | null>(null);
  useEffect(() => {
    if (!asked) return;
    let over = false;
    void call(commands.projectTrustStatus(path))
      .then((status) => status.trusted)
      // Opening the project works either way, and asks.
      .catch(() => false)
      .then((trusted) => !over && setSeen({ path, trusted }));
    return () => {
      over = true;
    };
  }, [path, asked]);
  return seen?.path === path ? seen.trusted : null;
}
