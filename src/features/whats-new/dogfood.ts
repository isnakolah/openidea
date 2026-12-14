/**
 * A local dogfood build's What's New: the commits since the build installed before it, which
 * `pnpm dogfood:local` bakes in (scripts/dogfoodNotes.ts). Other builds have none.
 */
export interface DogfoodBuild {
  /** The commit it was built from, short. */
  commit: string;
  /** Markdown; empty when there was no earlier install to compare with. */
  notes: string;
}

export function parseDogfoodBuild(raw: string | undefined): DogfoodBuild | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<DogfoodBuild>;
    if (typeof value.commit !== "string" || !value.commit) return null;
    return { commit: value.commit, notes: typeof value.notes === "string" ? value.notes : "" };
  } catch {
    return null;
  }
}

export function dogfoodBuild(): DogfoodBuild | null {
  return parseDogfoodBuild(import.meta.env.VITE_DOGFOOD_BUILD);
}
