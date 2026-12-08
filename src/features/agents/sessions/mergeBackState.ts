/** Which session's Merge Back card is open: at most one, in that session's conversation. */
import { create } from "zustand";

export const useMergeBack = create<{ task: string | null }>(() => ({ task: null }));

export const openMergeBack = (task: string) => useMergeBack.setState({ task });

export const closeMergeBack = () => useMergeBack.setState({ task: null });
