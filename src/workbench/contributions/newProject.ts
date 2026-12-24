/**
 * What New Project can start from besides the templates: a factory, a repository, another machine. Each feature
 * contributes its own; the window lists them, and Welcome shows the same form on its right side.
 */
import type { ComponentType } from "react";
import { create } from "zustand";
import { commands, type GeneratorInfo } from "@/platform/ipc";

export interface ProjectKind {
  id: string;
  /** Its heading in the list. */
  group: string;
  label: string;
  icon: string;
  /** Lower first; a group stands where its first kind does. */
  order: number;
  /** What finds it in the search besides its name and group. */
  keywords?: readonly string[];
  /** Looked at when the window opens; left out, it is always offered. */
  offered?: () => boolean | Promise<boolean>;
  /** The form. It tells its window the buttons with `usePaneFrame`. */
  component: ComponentType;
}

export const FACTORY_KIND = "factory";
export const REPOSITORY_KIND = "repository.url";
export const SUBVERSION_KIND = "repository.subversion";
export const REMOTE_KIND = "remote.ssh";

export const useProjectKinds = create<{ kinds: ReadonlyMap<string, ProjectKind> }>(() => ({ kinds: new Map() }));

export function registerProjectKind(kind: ProjectKind): () => void {
  useProjectKinds.setState((s) => ({ kinds: new Map(s.kinds).set(kind.id, kind) }));
  return () =>
    useProjectKinds.setState((s) => {
      if (s.kinds.get(kind.id) !== kind) return s;
      const kinds = new Map(s.kinds);
      kinds.delete(kind.id);
      return { kinds };
    });
}

export const projectKindList = (kinds: ReadonlyMap<string, ProjectKind>): ProjectKind[] =>
  [...kinds.values()].toSorted((a, b) => a.order - b.order || a.label.localeCompare(b.label));

/** The argument of `file.newProject`. */
export interface NewProjectRequest {
  /** A template's id. */
  generator?: string;
  /** A kind's id. */
  kind?: string;
  /** What was typed elsewhere: a sentence, or a repository's address. */
  text?: string;
}

export function readProjectRequest(arg: unknown): NewProjectRequest {
  if (!arg || typeof arg !== "object") return {};
  const { generator, kind, text } = arg as Record<string, unknown>;
  const said = typeof text === "string" ? text.trim() : "";
  return {
    ...(typeof generator === "string" && generator && { generator }),
    ...(typeof kind === "string" && kind && { kind }),
    ...(said && { text: said }),
  };
}

const REPOSITORY_URL = /^(?:[a-z][a-z+]*:\/\/\S+|[\w.-]+@[\w.-]+:\S+)$/i;

/** The kind a request opens on; `null` when it names a template, or a kind that is not here. */
export function requestedKind(request: NewProjectRequest, kinds: ReadonlyMap<string, ProjectKind>): string | null {
  const { generator, kind, text } = request;
  if (generator) return null;
  const url = text !== undefined && REPOSITORY_URL.test(text);
  const wanted = kind ?? (!url ? FACTORY_KIND : /^svn/i.test(text) ? SUBVERSION_KIND : REPOSITORY_KIND);
  return kinds.has(wanted) ? wanted : null;
}

/** The templates of the host. `preset`: given by a sample, which no host answers for. */
export const useGenerators = create<{ list: readonly GeneratorInfo[]; error: string | null; preset: boolean }>(() => ({
  list: [],
  error: null,
  preset: false,
}));

/** Read again each time the window opens: a plugin may have brought another. */
export async function loadGenerators(): Promise<void> {
  if (useGenerators.getState().preset) return;
  try {
    useGenerators.setState({ list: await commands.scaffoldCatalog(), error: null });
  } catch (e) {
    useGenerators.setState({ error: e instanceof Error ? e.message : String(e) });
  }
}
