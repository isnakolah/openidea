/**
 * The agents' chat for a conversation another feature keeps: the same replies, bubbles, question form
 * and message box, over that feature's own record. The agents feature draws it; the record's feature
 * says what is in it.
 */
import type { ComponentType, ReactNode } from "react";
import { create } from "zustand";

export type TalkLine =
  | { kind: "you" | "them"; id: string; text: string; atMs: number | null; below?: ReactNode }
  /** A question that was settled, with the answer given. */
  | { kind: "answered"; id: string; question: string; answer: string };

export interface TalkOption {
  id: string;
  label: string;
  detail: string | null;
  recommended: boolean;
}

export interface TalkQuestion {
  /** A changed question has another id: what was picked for the old one is not its answer. */
  id: string;
  text: string;
  options: readonly TalkOption[];
  /** How many more wait after this one. */
  more: number;
  /** Rejects with why it was not taken. Other answers are written in the message box. */
  answer(option: string): Promise<void>;
}

export interface TalkSent {
  text: string;
  /** Files added beside the text, by absolute path. */
  files: readonly string[];
  images: readonly { name: string | null; mimeType: string; data: string }[];
}

export interface TalkProps {
  /** Keeps the draft and the place read; one per conversation. */
  id: string;
  /** Where `@` looks for files. */
  root: string;
  lines: readonly TalkLine[];
  /** What is being done now, in plain words. */
  working: { text: string; sinceMs: number | null } | null;
  question: TalkQuestion | null;
  placeholder: string;
  /** Why nothing can be sent now; writing still works. */
  off: string | null;
  /** A line to bring into view; `turn` makes asking twice count. */
  show?: { id: string; turn: number } | null;
  /** News that is not a message, at its place in time: after what was said up to `atMs`. */
  news?: { atMs: number; node: ReactNode };
  /** False keeps the draft: nothing was sent. */
  send(message: TalkSent): Promise<boolean>;
}

interface TalkView {
  Talk: ComponentType<TalkProps>;
  /** Puts `text` before what is already written in conversation `id`, and the caret after it. */
  write(id: string, text: string): void;
}

export const useTalkView = create<{ view: TalkView | null }>(() => ({ view: null }));

export function provideTalk(view: TalkView): () => void {
  useTalkView.setState({ view });
  return () => useTalkView.setState((s) => (s.view === view ? { view: null } : s));
}

export const writeInTalk = (id: string, text = "") => useTalkView.getState().view?.write(id, text);
