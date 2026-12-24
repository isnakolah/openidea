/** Short names and lists, as the page writes them. */
import { t, tx, useI18n } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { duration } from "../../shared/format";

export const projectName = (): string => {
  const { project } = useProject.getState();
  return project?.displayName || project?.name || "";
};
export const useProjectName = (): string => useProject((s) => s.project?.displayName || s.project?.name || "");

/** "Make orders a Factory": the name of the command, wherever it is shown. */
export const makeTitle = (name: string): string => tx`Make ${name} a Factory`;

export const listed = (parts: readonly string[]): string => parts.join(t("factory.listComma"));

/** "C# and TypeScript", "C#, TypeScript and Go", in the language of the window. */
export const joined = (parts: readonly string[]): string =>
  new Intl.ListFormat(useI18n.getState().locale === "en" ? "en-GB" : useI18n.getState().locale).format(parts);

/** "Jira or Azure DevOps", for a sentence that says no. */
export const either = (parts: readonly string[]): string =>
  new Intl.ListFormat(useI18n.getState().locale === "en" ? "en-GB" : useI18n.getState().locale, {
    type: "disjunction",
  }).format(parts);

/** The first ones by name, and how many more there are: "Payments, deploy" and "1 more". */
export function firstOf(parts: readonly string[], shown = 2): { value: string; rest?: string } {
  const more = parts.length - shown;
  return more > 0
    ? { value: listed(parts.slice(0, shown)), rest: t("factory.setup.more", { count: more }) }
    : { value: listed(parts) };
}

/** `src/Orders.Payments/**` → "Payments", `deploy/**` → "deploy". */
export function nameOfPath(path: string): string {
  const parts = path.split("/").filter((part) => part && !/^\*+$/.test(part));
  const last = parts.at(-1) ?? path;
  // `Orders.Payments` is a project of Orders; `app.config` is a file.
  const own = /\.(\p{Lu}[\p{L}\d]*)$/u.exec(last)?.[1];
  return own ?? last;
}

export const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/** "41 s", and "3 min" for what takes longer. */
export const seconds = (ms: number): string =>
  ms < 120_000 ? tx`${Math.max(1, Math.round(ms / 1000))} s` : duration(ms);
