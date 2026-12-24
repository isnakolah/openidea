/** What was typed in the Factory view and is not saved, by project: it stays until it is saved or discarded. */
import { create } from "zustand";
import type { Limits } from "@/platform/ipc";
import { useFactory } from "../store";
import { draftOf, type LimitsDraft } from "./limits";
import type { SectionId } from "./sections";
import { draftFrom, type Sent, type TeamDraft, type Terms } from "./teamDraft";

/** A field that somebody else changed while it was being changed here. */
export interface Both {
  at: string;
  /** What it is now, as a sentence. */
  said: string;
  /** What its field shows for that; `undefined` where the field is gone. */
  has: unknown;
}

interface Form {
  /** Not decided yet: nothing is saved over these. */
  both: readonly Both[];
  /** The section was left and opened again: Cancel is called Discard then. */
  left: boolean;
}

export interface LimitsForm extends Form {
  /** What the factory had when the fields were filled. */
  base: Limits;
  draft: LimitsDraft;
  refused: boolean;
}

export interface TeamForm extends Form {
  /** What is saved already moves in here. */
  base: Terms;
  /** What it had when the editing began: Undo goes back to it. */
  first: Terms;
  draft: TeamDraft;
  /** The last try to save, when a part of it was refused. */
  sent: Sent | null;
}

export interface WordingForm {
  /** The words of the rule when the editing began. */
  base: string;
  text: string;
  left: boolean;
}

export interface Drafts {
  limits: LimitsForm | null;
  team: TeamForm | null;
  /** By rule. */
  wording: Readonly<Record<string, WordingForm>>;
}

const NOTHING: Drafts = { limits: null, team: null, wording: {} };

const useAll = create<Readonly<Record<string, Drafts>>>(() => ({}));

/** What is being sent now; a second press does nothing. */
export const useSaving = create<{ limits: boolean; team: boolean }>(() => ({ limits: false, team: false }));

const projectNow = () => useFactory.getState().factory?.projectId ?? "";

export const draftsOf = (project = projectNow()): Drafts => useAll.getState()[project] ?? NOTHING;

export function useDrafts<T>(pick: (drafts: Drafts) => T): T {
  const project = useFactory((s) => s.factory?.projectId ?? "");
  return useAll((s) => pick(s[project] ?? NOTHING));
}

export function keepDraft<K extends keyof Drafts>(what: K, form: Drafts[K], project = projectNow()): void {
  useAll.setState((s) => ({ [project]: { ...(s[project] ?? NOTHING), [what]: form } }));
}

export const dropDrafts = (project = projectNow()): void => useAll.setState({ [project]: NOTHING });

export function keepWording(rule: string, form: WordingForm | null, project = projectNow()): void {
  const { [rule]: _, ...others } = draftsOf(project).wording;
  keepDraft("wording", form ? { ...others, [rule]: form } : others, project);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export const limitsChanged = ({ base, draft }: LimitsForm): boolean => !same(draft, draftOf(base));

export const teamChanged = ({ base, draft, sent }: TeamForm): boolean =>
  (sent?.done.length ?? 0) > 0 || !same(draft, draftFrom(base));

export const wordingChanged = ({ base, text }: WordingForm): boolean => text.trim() !== base.trim();

/** The sections with something that would be lost. */
export function changedSections({ limits, team, wording }: Drafts): SectionId[] {
  const changed: SectionId[] = [];
  if (Object.values(wording).some(wordingChanged)) changed.push("health");
  if (limits && limitsChanged(limits)) changed.push("limits");
  if (team && teamChanged(team)) changed.push("team");
  return changed;
}

/** The page of `what` goes out of sight: fields nobody touched close, the others wait to be saved or discarded. */
export function leaveDraft(what: keyof Drafts): void {
  // The project it belongs to can be gone by now.
  useAll.setState((all) =>
    Object.fromEntries(
      Object.entries(all).map(([project, drafts]) => {
        const { limits, team, wording } = drafts;
        if (what === "limits")
          return [project, { ...drafts, limits: limits && limitsChanged(limits) ? { ...limits, left: true } : null }];
        if (what === "team")
          return [project, { ...drafts, team: team && teamChanged(team) ? { ...team, left: true } : null }];
        const left = Object.entries(wording).flatMap(([rule, form]) =>
          wordingChanged(form) ? [[rule, { ...form, left: true }] as const] : [],
        );
        return [project, { ...drafts, wording: Object.fromEntries(left) }];
      }),
    ),
  );
}
