/**
 * Notes for yourself on the lines of Changes to push, before pushing: by session (or by repository
 * when no session opened the view), kept in this machine's storage and never pushed. "Send my
 * notes to the agent" puts them into the session's message field as `path:line — note` lines.
 */
import { create } from "zustand";

export interface SelfReviewNote {
  id: string;
  /** Absolute. */
  path: string;
  /** 0-based line of the working file. */
  line: number;
  text: string;
}

export interface NoteEditing {
  key: string;
  path: string;
  line: number;
}

interface SelfReviewState {
  byKey: ReadonlyMap<string, readonly SelfReviewNote[]>;
  editing: NoteEditing | null;
}

const STORAGE = "openidea.vcs.selfReviewNotes.v1";
const KEYS_CAP = 100;

function load(): Map<string, readonly SelfReviewNote[]> {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE) ?? "{}") as Record<string, SelfReviewNote[]>;
    return new Map(Object.entries(raw).filter(([, v]) => Array.isArray(v)));
  } catch {
    return new Map();
  }
}

export const useSelfReviewNotes = create<SelfReviewState>(() => ({ byKey: load(), editing: null }));

function save(byKey: ReadonlyMap<string, readonly SelfReviewNote[]>) {
  try {
    const entries = [...byKey].filter(([, v]) => v.length).slice(-KEYS_CAP);
    localStorage.setItem(STORAGE, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Without storage the notes last until the IDE closes.
  }
}

function update(key: string, fn: (notes: readonly SelfReviewNote[]) => readonly SelfReviewNote[]) {
  useSelfReviewNotes.setState((s) => {
    const byKey = new Map(s.byKey);
    const next = fn(s.byKey.get(key) ?? []);
    byKey.delete(key);
    if (next.length) byKey.set(key, next);
    save(byKey);
    return { byKey };
  });
}

/** The notes kept under `key` (a session, else a repository). */
export const notesOf = (key: string) => useSelfReviewNotes.getState().byKey.get(key) ?? [];

/** Writes the note on `path`:`line`; empty text removes it. */
export function setNote(key: string, path: string, line: number, text: string) {
  const trimmed = text.trim();
  update(key, (notes) => {
    const rest = notes.filter((n) => !(n.path === path && n.line === line));
    if (!trimmed) return rest;
    const id = notes.find((n) => n.path === path && n.line === line)?.id ?? `${Date.now().toString(36)}-${rest.length}`;
    return [...rest, { id, path, line, text: trimmed }].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  });
}

export function clearNotes(key: string) {
  update(key, () => []);
}

export function editNote(editing: NoteEditing | null) {
  useSelfReviewNotes.setState({ editing });
}

const relative = (root: string, path: string) => {
  const r = root.replace(/\/+$/, "");
  return path.startsWith(`${r}/`) ? path.slice(r.length + 1) : path;
};

/** The notes as the agent gets them: one `path:line — note` line each (1-based lines). */
export function notesPrompt(notes: readonly SelfReviewNote[], root: string): string {
  return notes.map((n) => `${relative(root, n.path)}:${n.line + 1} — ${n.text.replace(/\s*\n\s*/g, " ")}`).join("\n");
}
