/** What the form of a file and of an endpoint have in common: the text, what it did, and how it is sent. */
import type { HttpExchange } from "@/platform/ipc";
import type { FlowStep } from "../flowFile";
import type { StepRun } from "../flowRun";
import type { Edits } from "../httpEdit";
import type { HttpFile } from "../httpFile";
import type { ApiFile } from "../project";
import type { Known } from "./Values";

export interface StepsDoc {
  /** Names the places Claude answers at. */
  place: string;
  path: string;
  file: HttpFile;
  asFile: ApiFile;
  /** By step. */
  results: readonly (StepRun | null)[];
  exchanges: Readonly<Record<string, HttpExchange>>;
  sending: boolean;
  /** Writes what `make` gives, as one step of undo; false when it can't be written in the file. */
  edit: (make: (file: HttpFile) => Edits) => boolean;
  undo: () => void;
  redo: () => void;
  /** `only` and `from` are steps. */
  run: (options?: { only?: number; from?: number }) => void;
  known: (at: number) => Known;
  /** Sent signed in, as far as anyone chose. */
  signedIn: (step: FlowStep) => boolean;
  showSource: (at: number) => void;
  /** Why a step can't be debugged here; null when it can. */
  noDebug: string | null;
}

/** What the last press on a value wrote, to show it where it went. */
export interface Written {
  step: number;
  kind: "check" | "pass";
  index: number;
}
