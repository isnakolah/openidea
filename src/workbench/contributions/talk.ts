/**
 * The agents' chat for a conversation another feature keeps: the same stream and message box, over
 * that feature's own record. The agents feature draws them; the record's feature draws its messages.
 */
import type { ComponentType, ReactNode } from "react";
import { create } from "zustand";

export type TalkLine =
  /** `text`: what the message box offers again of what you wrote. */
  | { kind: "you" | "them"; id: string; text: string; atMs: number | null; node: ReactNode }
  /** A question that was settled, with the answer given. */
  | { kind: "answered"; id: string; question: string; answer: string };

export interface TalkSent {
  text: string;
  /** Files added beside the text, by absolute path. */
  files: readonly string[];
  images: readonly { name: string | null; mimeType: string; data: string }[];
}

/** Somebody `@` calls: `@name` goes into the message. */
export interface TalkPerson {
  name: string;
  /** Who that is, beside the name. */
  detail?: string;
  icon?: string;
}

export interface TalkProps {
  /** Keeps the draft and the place read; one per conversation. */
  id: string;
  /** Where `@` looks for files. */
  root: string;
  lines: readonly TalkLine[];
  /** What is being done now, in plain words. */
  working: { text: string; sinceMs: number | null } | null;
  placeholder: string;
  /** Why nothing can be sent now; writing still works. */
  off: string | null;
  /** A line to bring into view; `turn` makes asking twice count. */
  show?: { id: string; turn: number } | null;
  /** News that is not a message, at its place in time: after what was said up to `atMs`. */
  news?: { atMs: number; node: ReactNode };
  /** After the last line, whatever was said. */
  after?: ReactNode;
  /** Between the conversation and the message box: it stays in view. */
  dock?: ReactNode;
  /** In the message box, over the text: what the message is about. */
  above?: ReactNode;
  /** Whom `@` can name besides files; keep the array between renders. */
  people?: readonly TalkPerson[];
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
