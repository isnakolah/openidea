/** Line coverage of the chosen test run, for views that draw lines themselves (the Changes view of a task). */
import { create } from "zustand";
import type { FileCoverage } from "@/bindings";

/** The coverage of a file by its absolute path; `null` when no run is chosen. The coverage feature sets it. */
export const useLineCoverage = create<{ of: ((path: string) => FileCoverage | null) | null }>(() => ({ of: null }));
