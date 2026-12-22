/** What the Team tool window shows: everyone, or one person. */
import { create } from "zustand";

interface TeamView {
  /** The person whose page is open. */
  member: string | null;
  /** The row whose details are open in the list. */
  open: string | null;
  /** Groups folded or unfolded by hand. */
  folded: Readonly<Record<string, boolean>>;
}

export const useTeamView = create<TeamView>(() => ({ member: null, open: null, folded: {} }));
