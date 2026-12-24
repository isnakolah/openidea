/** The name and the folder the person chose for a new project, kept while they look at another kind of it. */
import { create } from "zustand";

interface Place {
  /** As typed; `null` while each kind suggests its own. */
  name: string | null;
  /** The parent folder; `null` while each kind starts from its own. */
  location: string | null;
}

const NOWHERE: Place = { name: null, location: null };

export const usePlace = create<Place>(() => NOWHERE);
export const setPlace = (place: Partial<Place>) => usePlace.setState(place);
export const forgetPlace = () => usePlace.setState(NOWHERE);

/** `dir` with `name` in it, with the separator `dir` has. */
export function pathIn(dir: string, name: string): string {
  const parent = dir.trim();
  const separator = parent.includes("\\") && !parent.includes("/") ? "\\" : "/";
  return /[/\\]$/.test(parent) ? `${parent}${name.trim()}` : `${parent}${separator}${name.trim()}`;
}
