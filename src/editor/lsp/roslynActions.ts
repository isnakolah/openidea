/**
 * Roslyn leaves its nested code actions ("Suppress or configure issues": suppressions and
 * `.editorconfig` severities) to the client. Their entries are listed under their group's title
 * and each is resolved and applied like any code action.
 *
 * It leaves the scope of a "Fix All" to the client too: the scopes the fix offers are listed (Fix in
 * File, Fix in Project, Fix in Solution, …), and the chosen one is fixed through `codeAction/resolveFixAll`
 * as a background task that can be cancelled, then applied as one undo step.
 */
import type { EditorView } from "@codemirror/view";
import { commands, IpcError, nextRequestId, type CodeAction } from "@/platform/ipc";
import { tx } from "@/platform/i18n";
import { removeTask, upsertTask } from "@/workbench/tasks";
import { showHint } from "./hint";
import { applyCodeAction } from "./intentions";
import { docOf, lspRequest, reportLspError } from "./lsp";
import { caretAnchor, openPopup } from "./popupStore";

export const ROSLYN_NESTED_COMMAND = "roslyn.client.nestedCodeAction";
export const ROSLYN_FIX_ALL_COMMAND = "roslyn.client.fixAllCodeAction";

/** Roslyn's Fix All scopes (`FixAllFlavors`), widest last, as Rider names them. */
const FIX_ALL_SCOPES: Record<string, string> = {
  ContainingMember: "Fix in Containing Member",
  ContainingType: "Fix in Containing Type",
  Document: "Fix in File",
  Project: "Fix in Project",
  Solution: "Fix in Solution",
};
const SCOPE_ORDER = ["ContainingMember", "ContainingType", "Document", "Project", "Solution"];

interface FixAllData {
  FixAllFlavors?: string[];
  UniqueIdentifier?: string;
}

interface NestedAction {
  title: string;
  kind?: string;
  data?: { CodeActionPath?: string[] };
  command?: { title: string; command: string; arguments?: unknown[] };
}

export async function chooseRoslynAction(
  view: EditorView,
  args: readonly unknown[],
  parent: CodeAction,
): Promise<boolean> {
  const nested = (args[0] as { NestedCodeActions?: NestedAction[] } | undefined)?.NestedCodeActions;
  const entries = nested;
  if (!entries?.length) return false;
  openPopup({
    kind: "list",
    anchor: caretAnchor(view, view.state.selection.main.head),
    title: parent.title,
    themeClasses: view.themeClasses,
    items: entries.map((entry, i) => {
      // The path is the parent's title, the group's, then the entry's own.
      const group = entry.data?.CodeActionPath?.slice(1, -1).join(" › ") ?? "";
      return {
        id: `roslyn:${i}`,
        label: entry.title,
        section: { id: group, label: group },
        run: () =>
          entry.command?.command === ROSLYN_FIX_ALL_COMMAND
            ? void chooseFixAllScope(view, entry.command.arguments ?? [], { ...parent, title: entry.title })
            : applyCodeAction(view, {
                ...parent,
                title: entry.title,
                kind: entry.kind ?? parent.kind,
                data: (entry.data ?? null) as CodeAction["data"],
                edit: null,
                command: entry.command
                  ? { ...entry.command, arguments: (entry.command.arguments ?? []) as string[] }
                  : null,
              }),
      };
    }),
  });
  return true;
}

/** Lists the scopes of a Fix All (`roslyn.client.fixAllCodeAction`'s argument) to choose from. */
export async function chooseFixAllScope(
  view: EditorView,
  args: readonly unknown[],
  action: CodeAction,
): Promise<boolean> {
  const data = args[0] as FixAllData | undefined;
  const scopes = SCOPE_ORDER.filter((s) => data?.FixAllFlavors?.includes(s));
  if (!data || !scopes.length) return false;
  openPopup({
    kind: "list",
    anchor: caretAnchor(view, view.state.selection.main.head),
    title: action.title,
    themeClasses: view.themeClasses,
    items: scopes.map((scope) => ({
      id: `fixAll:${scope}`,
      label: tx(FIX_ALL_SCOPES[scope]!),
      run: () => fixAll(view, action, data, scope),
    })),
  });
  return true;
}

async function fixAll(view: EditorView, action: CodeAction, data: FixAllData, scope: string) {
  const doc = docOf(view);
  if (!doc) return;
  const request = nextRequestId();
  const task = `roslyn.fixAll.${request}`;
  upsertTask({
    id: task,
    title: tx("Fix All"),
    message: action.title,
    fraction: null,
    done: false,
    cancel: () => void commands.cancelRequest(request),
  });
  let fixed: CodeAction;
  try {
    fixed = await lspRequest(() =>
      commands.lspFixAll(
        request,
        doc.doc,
        {
          ...action,
          title: data.UniqueIdentifier ?? action.title,
          data: data as CodeAction["data"],
          edit: null,
          command: null,
        },
        scope,
      ),
    );
  } catch (e) {
    if (!(e instanceof IpcError && e.kind === "cancelled")) reportLspError(view, e, true);
    return;
  } finally {
    removeTask(task);
  }
  if (!fixed.edit?.files.length) {
    showHint(view, "Nothing to fix");
    return;
  }
  await applyCodeAction(view, fixed);
}
