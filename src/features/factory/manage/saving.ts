/** Saves or discards what was typed in the Factory view, from its page or when the tab or the project closes. */
import { tx } from "@/platform/i18n";
import type { FactorySnapshot, HealthRule, Limits } from "@/platform/ipc";
import { ask } from "@/workbench/messages";
import { now } from "../shared/format";
import { act, refused, useFactory } from "../store";
import { changeLimitsAndTell } from "./changeLimits";
import {
  changedSections,
  draftsOf,
  dropDrafts,
  keepDraft,
  keepWording,
  limitsChanged,
  teamChanged,
  useSaving,
  wordingChanged,
  type TeamForm,
} from "./drafts";
import { textOf } from "./health/ruleWords";
import { healthNow, say } from "./health/state";
import { readOnly } from "./healthNumbers";
import { readLimits } from "./limits";
import { mergeLimits, mergeTeam } from "./merge";
import type { SectionId } from "./sections";
import { leaveEdit, openSection } from "./state";
import { changes, isEmpty, readDraft, send, termsOf, type Terms } from "./teamDraft";

const LIMITS = ["cpuCores", "memoryGb", "diskGb", "builders", "testers", "quickTokens", "spendUsd"] as const;

/** Only what the person changed is saved, over what holds by then. `false`: it is still in the fields. */
export async function saveLimits(): Promise<boolean> {
  const { factory } = useFactory.getState();
  const form = draftsOf().limits;
  if (useSaving.getState().limits) return false;
  if (!form) {
    leaveEdit("limits");
    return true;
  }
  if (!factory || readOnly(factory)) return false;
  const { base, draft, both } = mergeLimits(form, factory.limits);
  const { limits: read } = readLimits(draft, base, now(), factory.host);
  if (!read || both.length > 0) return false;
  const changed = LIMITS.filter((f) => read[f] !== base[f]);
  if (changed.length > 0) {
    const to: Limits = Object.assign({ ...factory.limits }, ...changed.map((f) => ({ [f]: read[f] })));
    useSaving.setState({ limits: true });
    const saved = await changeLimitsAndTell(factory, to).finally(() => useSaving.setState({ limits: false }));
    const after = draftsOf(factory.projectId).limits;
    if (!saved) {
      if (after) keepDraft("limits", { ...after, refused: true }, factory.projectId);
      return false;
    }
    // Something more was typed meanwhile.
    if (after && after.draft !== form.draft) {
      keepDraft("limits", { ...after, base: to }, factory.projectId);
      return false;
    }
  }
  keepDraft("limits", null, factory.projectId);
  leaveEdit("limits");
  return true;
}

/** Says that it is saved; Undo puts the same settings back, the others stay as they are by then. */
function tellSaved(factory: FactorySnapshot, before: Terms, saved: Terms): void {
  say(tx("Saved. Work that runs finishes on the model it started with."), () => {
    void send(changes(saved, before), factory, true).then(({ refused: no }) => {
      if (no) refused("The factory did not take the change", no.why);
    });
  });
}

export async function saveTeam(): Promise<boolean> {
  const { factory } = useFactory.getState();
  const kept = draftsOf().team;
  if (useSaving.getState().team) return false;
  if (!kept) {
    leaveEdit("team");
    return true;
  }
  if (!factory || readOnly(factory)) return false;
  const form = mergeTeam(kept, termsOf(factory));
  const { terms } = readDraft(form.draft, form.base, now(), factory.host);
  if (!terms || form.both.length > 0) return false;
  const patch = changes(form.base, terms);
  if (isEmpty(patch)) {
    closeTeam();
    return true;
  }
  const { projectId } = factory;
  useSaving.setState({ team: true });
  const sent = await send(patch, factory).finally(() => useSaving.setState({ team: false }));
  const saved = { ...form.base };
  if (sent.done.includes("team")) saved.team = terms.team;
  if (sent.done.includes("delegation")) saved.delegation = terms.delegation;
  if (sent.done.includes("limits")) saved.limits = terms.limits;
  if (sent.done.includes("repositories")) saved.repositories = terms.repositories;
  if (sent.done.includes("kind")) saved.kind = terms.kind;
  if (sent.done.includes("branch")) saved.branch = terms.branch;
  const after = draftsOf(projectId).team;
  const typed = after && after.draft !== kept.draft ? after.draft : null;
  if (sent.refused || typed) {
    keepDraft("team", { ...form, base: saved, draft: typed ?? form.draft, sent }, projectId);
    return false;
  }
  keepDraft("team", null, projectId);
  leaveEdit("team");
  tellSaved(factory, form.first, saved);
  return true;
}

/** A save that was refused had saved something before, in this try or in an earlier one. */
const savedSome = ({ first, base }: TeamForm) => !isEmpty(changes(first, base));

/** Closes the fields of the team; what a refused save had saved before can still be taken back. */
function closeTeam(): void {
  const { factory } = useFactory.getState();
  const form = draftsOf().team;
  leaveEdit("team");
  if (form && factory && savedSome(form)) tellSaved(factory, form.first, form.base);
}

/** What was typed goes, and the notice about it brings it back. */
export function discardLimits(): void {
  const form = draftsOf().limits;
  if (useSaving.getState().limits) return;
  leaveEdit("limits");
  if (form && limitsChanged(form)) tellDiscarded("limits", () => keepDraft("limits", form));
}

export function discardTeam(): void {
  const form = draftsOf().team;
  if (useSaving.getState().team) return;
  closeTeam();
  if (form && !savedSome(form) && teamChanged(form)) tellDiscarded("team", () => keepDraft("team", form));
}

export function discardWording(rule: string): void {
  const form = draftsOf().wording[rule];
  keepWording(rule, null);
  if (form && wordingChanged(form)) tellDiscarded("health", () => keepWording(rule, form));
}

/** Esc closes fields nobody touched. What was typed goes only after a yes. */
async function leave(changed: boolean, discard: () => void): Promise<void> {
  if (changed) {
    const { button } = await ask({
      title: tx("Discard your changes?"),
      body: tx("What you typed here is not saved."),
      buttons: [
        { id: "cancel", label: "Keep Editing" },
        { id: "discard", label: "Discard" },
      ],
      focusCancel: true,
      icon: "warning",
    });
    if (button !== "discard") return;
  }
  discard();
}

export function leaveLimits(): Promise<void> {
  const form = draftsOf().limits;
  return leave(!!form && limitsChanged(form), discardLimits);
}

export function leaveTeam(): Promise<void> {
  const form = draftsOf().team;
  return leave(!!form && teamChanged(form), discardTeam);
}

export function leaveWording(rule: string): Promise<void> {
  const form = draftsOf().wording[rule];
  return leave(!!form && wordingChanged(form), () => discardWording(rule));
}

function tellDiscarded(section: SectionId, bringBack: () => void): void {
  const project = useFactory.getState().factory?.projectId;
  say(tx("Your changes are discarded."), () => {
    if (useFactory.getState().factory?.projectId !== project) return;
    bringBack();
    void openSection(section);
  });
}

/** `false`: the words stay in the field, refused or because the rule has other words by now. */
export async function saveWording(rule: Pick<HealthRule, "id">, known?: HealthRule): Promise<boolean> {
  const { id } = rule;
  const project = useFactory.getState().factory?.projectId;
  const form = draftsOf().wording[id];
  const text = form?.text.trim() ?? "";
  if (!form || !text || (known && textOf(known) !== form.base)) return false;
  if (!(await act({ type: "rewordRule", rule: id, text }))) return false;
  const after = draftsOf(project).wording[id];
  // Something more was typed meanwhile.
  const typed = after && after.text !== form.text;
  keepWording(id, typed ? { ...after, base: text } : null, project);
  say(tx("The new wording applies from the next task."), () => void act({ type: "undoWording", rule: id }));
  return !typed;
}

async function saveWordings(): Promise<boolean> {
  const { factory } = useFactory.getState();
  if (!factory || readOnly(factory)) return false;
  const rules = healthNow()?.rules;
  for (const [id, form] of Object.entries(draftsOf().wording)) {
    if (!wordingChanged(form)) continue;
    const known = rules?.find((r) => r.id === id);
    if (rules && !known) return false;
    // oxlint-disable-next-line no-await-in-loop -- one after the other: what is refused stops the rest
    if (!(await saveWording({ id }, known))) return false;
  }
  return true;
}

const SAVE: Partial<Record<SectionId, () => Promise<boolean>>> = {
  health: saveWordings,
  limits: saveLimits,
  team: saveTeam,
};

export const hasUnsaved = (): boolean => changedSections(draftsOf()).length > 0;

/** Saves every section, up to the first that can't be: that one opens and says why. */
export async function saveAll(): Promise<boolean> {
  for (const section of changedSections(draftsOf())) {
    // oxlint-disable-next-line no-await-in-loop -- one after the other
    if (await SAVE[section]?.()) continue;
    void openSection(section);
    return false;
  }
  return true;
}

export const discardAll = (): void => {
  dropDrafts();
  leaveEdit();
};
