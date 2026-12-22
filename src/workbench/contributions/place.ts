/**
 * A place: one editor tab that many kinds share. Opening an input the place takes shows it there
 * instead of in a tab of its own; what it showed before stays mounted behind it, so going back is
 * instant and nothing starts over.
 */
import type { ComponentType, ReactNode } from "react";
import { create } from "zustand";
import type { EditorInput } from "./editor";

export interface EditorPlace {
  id: string;
  /** Whether `input` is shown in this place. */
  takes(input: EditorInput): boolean;
  /** Drawn around what the place shows (its views, its last row). */
  frame: ComponentType<{ input: EditorInput; children: ReactNode }>;
  title(input: EditorInput): string;
  icon(input: EditorInput): string;
  trailing?(input: EditorInput): ReactNode;
  /** Width of its tab in px, the same whatever it shows. */
  width?: number;
  /** At the right end of the tab row while its tab is in front, in place of Split and Tab Actions. */
  actions?: ComponentType<{ input: EditorInput }>;
}

export const useEditorPlaces = create<{ places: readonly EditorPlace[] }>(() => ({ places: [] }));

export function registerEditorPlace(place: EditorPlace): () => void {
  useEditorPlaces.setState((s) => ({ places: [...s.places, place] }));
  return () => useEditorPlaces.setState((s) => ({ places: s.places.filter((p) => p !== place) }));
}

export const placeOf = (input: EditorInput): EditorPlace | undefined =>
  useEditorPlaces.getState().places.find((p) => p.takes(input));
