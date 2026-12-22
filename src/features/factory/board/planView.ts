/** What the Plan tab shows: the plan, or how the work has gone. */
import { create } from "zustand";

export const usePlanView = create<{ view: "plan" | "retro" }>(() => ({ view: "plan" }));
