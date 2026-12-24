/** Which models the agents of the team have here, and which the team names in vain. */
import { create } from "zustand";
import { tx } from "@/platform/i18n";
import type { FactoryModels, FactorySnapshot, ModelTrouble, RoleSetup } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { factoryClient } from "../client";

interface ModelsState {
  /** One for each agent of the team; `null` until the host has answered. */
  offers: readonly FactoryModels[] | null;
  asking: boolean;
  /** The last question was not answered. */
  failed: boolean;
}

const NOTHING: ModelsState = { offers: null, asking: false, failed: false };

export const useModels = create<ModelsState>(() => NOTHING);

/** The project the state is about. */
let about: string | null = null;
/** The refused models it was asked after. */
let after = "";
let turn = 0;

/** Asks which models there are. `again`: the person wants to know anew. */
export async function askModels(again = false): Promise<void> {
  const root = useProject.getState().project?.root ?? "";
  if (about !== root) useModels.setState(NOTHING);
  about = root;
  const mine = ++turn;
  useModels.setState({ asking: true });
  let to: Partial<ModelsState> = { failed: true };
  try {
    const offers = await factoryClient().models(again);
    to = { offers, failed: offers.some((o) => o.failed) };
  } catch {
    // A menu then has the models this version knows, and says so.
  }
  if (mine === turn) useModels.setState({ ...to, asking: false });
}

export const refusedIn = ({ modelTrouble }: Pick<FactorySnapshot, "modelTrouble">): string =>
  (modelTrouble ?? []).map((t) => `${t.role} ${t.model}`).join();

/** Asks once for each project, and again after a start was refused a model: the list was wrong then. */
export function wantModels(refused = after): void {
  const { offers, asking, failed } = useModels.getState();
  const here = about === (useProject.getState().project?.root ?? "");
  const wrong = refused !== after && refused !== "";
  after = refused;
  if (!here || wrong || (!offers && !asking && !failed)) void askModels();
}

/** "claude-haiku-5-5-20260301" and "claude-haiku-5-5" are one model. */
const plain = (id: string) => id.replace(/\[1m\]$/, "").replace(/-\d{8}$/, "");
export const sameModel = (a: string, b: string): boolean => plain(a) === plain(b);

/** Names that mean whichever model the agent takes for them today. */
const SHORT = new Set(["default", "fable", "opus", "sonnet", "haiku", "best", "opusplan"]);

const FAMILIES = ["haiku", "sonnet", "opus", "fable"];

/** Newest first, of one generation the most capable first; a name without one stands last. */
export function newestFirst(ids: readonly string[]): string[] {
  const rank = (id: string) => {
    const [, family = "", major, minor = "0"] = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?$/.exec(plain(id)) ?? [];
    return major ? Number(major) * 10_000 + Number(minor) * 10 + FAMILIES.indexOf(family) : -1;
  };
  return [...ids].sort((a, b) => rank(b) - rank(a));
}

/** The models of one agent, newest first; `null` while nobody knows. */
export function availableOf(offers: readonly FactoryModels[] | null, provider: string): string[] | null {
  const models = offers?.find((o) => o.provider === provider)?.models ?? [];
  return models.length > 0 ? newestFirst(models.map((m) => m.id)) : null;
}

/** `true` only for a model that is known not to be there. */
export function isMissing(offers: readonly FactoryModels[] | null, provider: string, model: string): boolean {
  if (!model || SHORT.has(plain(model))) return false;
  const there = availableOf(offers, provider);
  return there !== null && !there.some((id) => sameModel(id, model));
}

/** What the host was refused, and what the list says before anybody is refused. */
export function troubleOf(
  { team, modelTrouble }: { team: readonly RoleSetup[]; modelTrouble?: readonly ModelTrouble[] },
  offers: readonly FactoryModels[] | null,
): Pick<ModelTrouble, "role" | "model" | "instead">[] {
  return team.flatMap((r) => {
    if (r.count === 0) return [];
    const told = modelTrouble?.find((t) => t.role === r.role);
    if (told) return [told];
    if (!r.model || !isMissing(offers, r.provider, r.model)) return [];
    const instead = r.fallback.find((m) => !isMissing(offers, r.provider, m)) ?? null;
    return [{ role: r.role, model: r.model, instead }];
  });
}

/** The Lead can't answer until the person chooses another model for it. */
export const leadNeedsModel = ({ modelTrouble }: Pick<FactorySnapshot, "modelTrouble">): boolean =>
  !!modelTrouble?.some((t) => t.role === "lead" && t.instead === null);

export const NOT_AVAILABLE = "Not available for your account";
export const notAvailable = (): string => tx(NOT_AVAILABLE);
