/** What a `{{name}}` stands for, on hover: its last value and what gives it. */
import { EditorState, type Extension } from "@codemirror/state";
import { hoverTooltip } from "@codemirror/view";
import { CONTRIBUTED_HOVER, type ContributedHover } from "@/editor/api";
import { tx } from "@/platform/i18n";
import { stepAt } from "../httpFile";
import { scopeOf } from "./complete";
import type { SourceHost } from "./host";
import { fileOf } from "./model";
import type { Known } from "./scope";
import styles from "./Source.module.css";

/** The `{{name}}` at `pos`, with its braces. */
export function referenceAt(state: EditorState, pos: number): { name: string; from: number; to: number } | null {
  const line = state.doc.lineAt(pos);
  for (const m of line.text.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) {
    const from = line.from + m.index;
    const to = from + m[0].length;
    if (from <= pos && pos <= to) return { name: m[1]!, from, to };
  }
  return null;
}

const nothing = (name: string): Known => ({ name, value: null, from: "" });

function known(state: EditorState, host: SourceHost | null, name: string, pos: number): Known {
  const step = stepAt(fileOf(state), pos);
  return scopeOf(state, host, step).find((v) => v.name === name) ?? nothing(name);
}

const says = (v: Known) =>
  v.from
    ? v.value === null
      ? tx`from ${v.from}, not run yet`
      : tx`from ${v.from}`
    : tx("Nothing gives it a value");

/** Backquotes of the value itself must not end the code. */
const code = (text: string) => {
  const ticks = "`".repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((t) => t.length)) + 1);
  return `${ticks} ${text} ${ticks}`;
};

export const variableHover = (host: SourceHost | null): Extension => {
  const hover: ContributedHover = (state, pos) => {
    const at = referenceAt(state, pos);
    if (!at) return null;
    const v = known(state, host, at.name, pos);
    const words = says(v).replace(/([\\`*_[\]<>])/g, "\\$1");
    const value = v.value === null ? "" : `${code(v.value.replace(/\s+/g, " ").slice(0, 400))}\n\n`;
    return { from: at.from, to: at.to, markdown: `${value}${words}` };
  };
  return EditorState.languageData.of(() => [{ [CONTRIBUTED_HOVER]: hover }]);
};

/** The same for an editor without the IDE's own hover. */
export const plainHover = (host: SourceHost | null): Extension =>
  hoverTooltip((view, pos) => {
    const at = referenceAt(view.state, pos);
    if (!at) return null;
    const v = known(view.state, host, at.name, pos);
    return {
      pos: at.from,
      end: at.to,
      above: true,
      create: () => {
        const dom = document.createElement("div");
        dom.className = styles.hover ?? "";
        if (v.value !== null) dom.append(Object.assign(document.createElement("code"), { textContent: v.value.slice(0, 400) }));
        dom.append(Object.assign(document.createElement("small"), { textContent: says(v) }));
        return { dom };
      },
    };
  });
