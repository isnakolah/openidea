import { forEachDiagnostic } from "@codemirror/lint";
import type { EditorView } from "@codemirror/view";
import { activeEditor, intentionProviders, registerEditorContribution, type TextEditorHandle } from "@/editor/api";
import { registerActions, type Action } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { registerOverlay } from "@/workbench/contributions";
import { InlineAskOverlay } from "./InlineAsk";
import { useInlineAsk, type AskContext } from "./model";

/** The selected lines of `view` (the caret's line without a selection), their problems and where to open. */
export function askContext(path: string, view: EditorView): AskContext {
  const { state } = view;
  const sel = state.selection.main;
  const first = state.doc.lineAt(sel.from);
  // A selection ending at a line start does not include that line.
  const endLine = state.doc.lineAt(sel.to);
  const last =
    sel.to > sel.from && endLine.from === sel.to ? state.doc.line(Math.max(first.number, endLine.number - 1)) : endLine;
  const problems: string[] = [];
  forEachDiagnostic(state, (d, from, to) => {
    if (from <= last.to && to >= first.from) problems.push(`${d.severity}: ${d.message}`);
  });
  const coords = view.coordsAtPos(Math.min(sel.to, last.to)) ?? view.coordsAtPos(first.from);
  const rect = view.dom.getBoundingClientRect();
  return {
    path,
    lines: { from: first.number, to: last.number },
    problems,
    anchor: coords
      ? { x: Math.max(coords.left, rect.left), y: coords.bottom + 4 }
      : { x: rect.left + 40, y: rect.top + 40 },
  };
}

function openFor(handle: TextEditorHandle | null | undefined, initial = "") {
  if (!handle) return;
  useInlineAsk.getState().open(askContext(handle.ctx.path, handle.view), initial);
}

const actions: Action[] = [
  {
    id: "agents.askAboutSelection",
    title: "Ask Agent About Selection",
    description: "Asks an agent about the selected lines, with their problems, right in the editor.",
    category: "Agents",
    icon: "toolwindow-agents",
    when: "editorFocus",
    keywords: ["agent", "ask", "inline", "explain", "question", "selection"],
    run: () => openFor(activeEditor()),
  },
  {
    id: "agents.askToFix",
    title: "Ask Agent to Fix",
    category: "Agents",
    icon: "toolwindow-agents",
    when: "editorFocus",
    hidden: true,
    run: () => openFor(activeEditor(), tx`Fix the problem on these lines.`),
  },
];

/** ⌥↵ offers Ask Agent to Fix on a line with an error or warning. */
function hasProblemOnCaretLine(view: EditorView): boolean {
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  let found = false;
  forEachDiagnostic(view.state, (d, from, to) => {
    if ((d.severity === "error" || d.severity === "warning") && from <= line.to && to >= line.from) found = true;
  });
  return found;
}

export function activateInlineAsk(): () => void {
  const disposers = [
    registerActions(actions),
    registerOverlay({ id: "agents.inlineAsk", component: InlineAskOverlay }),
    registerEditorContribution({
      id: "agents.askToFix",
      order: 90,
      extensions: () =>
        intentionProviders.of((view) =>
          hasProblemOnCaretLine(view)
            ? [
                {
                  id: "agents.askToFix",
                  label: tx`Ask Agent to Fix`,
                  icon: "toolwindow-agents",
                  run: () => {
                    const handle = activeEditor();
                    if (handle?.view === view) openFor(handle, tx`Fix the problem on these lines.`);
                  },
                },
              ]
            : [],
        ),
    }),
  ];
  return () => disposers.forEach((d) => d());
}
