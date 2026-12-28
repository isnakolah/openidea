/**
 * How far a capture of the design book is that this window draws, and what came of the last one. The Browser
 * feature does the work and writes it; the factory's Design page shows it.
 */
import { create } from "zustand";
import type { DesignCaptured } from "@/bindings";

export interface DesignCaptureProgress {
  /** The job this window has, or null. */
  job: number | null;
  /** Screens that are finished, of all of them. `of` is 0 until the product answers. */
  done: number;
  of: number;
  /** The one that is drawn now, `page/frame`. */
  screen: string | null;
  last: DesignCaptured | null;
}

export const useDesignCapture = create<DesignCaptureProgress>(() => ({
  job: null,
  done: 0,
  of: 0,
  screen: null,
  last: null,
}));
