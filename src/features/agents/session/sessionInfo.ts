/** Asks the session's meter to open its Session Info popover (from the Agents header's session menu). */
import { create } from "zustand";

export const useSessionInfoRequest = create<{ task: string | null; n: number }>(() => ({ task: null, n: 0 }));

export const showSessionInfo = (task: string) => useSessionInfoRequest.setState((s) => ({ task, n: s.n + 1 }));
