/** Who is meant by a name. Apart from the reader of Markdown, which the standalone Settings window must not load. */
import { createContext, useContext } from "react";
import type { Member } from "@/platform/ipc";
import { useFactory } from "../store";

const NO_MEMBERS: readonly Member[] = [];

/** The people of the conversation around a part, for their names. */
export const People = createContext<readonly Member[]>(NO_MEMBERS);

/** The project's team, or who is in the conversation when it has none yet. */
export function useMembers(): readonly Member[] {
  const here = useContext(People);
  const all = useFactory((s) => s.factory?.members ?? NO_MEMBERS);
  return all.length ? all : here;
}
