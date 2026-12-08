/**
 * Comments on documents and code: select text in a rendered Markdown / MDX view (or use the
 * "+", Comment mode, the context menu), or Comment… in a code editor or diff. A comment that
 * starts with `@Claude` goes to Claude, who answers in the thread (`comment_reply`); any other
 * comment stays a plain note on the text. Threads are kept per project outside the repository.
 */
import { activeEditor, editorsFor, registerEditorContribution } from "@/editor/api";
import { registerActions } from "@/platform/actions";
import { useProject } from "@/platform/project";
import { hasIcon } from "@/ui";
import {
  maybeEditorService,
  registerMenuGroup,
  registerRenderedDocumentLayer,
  registerToolWindow,
  toolWindowService,
} from "@/workbench/contributions";
import { receiveReply, sendToClaude, type ReplyRequest } from "./claude";
import { codeCommentsExtensions, openCodeComposer } from "./codeEditor";
import { drafts } from "./model";
import { RenderedCommentsLayer, renderedView } from "./RenderedLayer";
import { flushComments, loadProjectComments, setActive, setCommentMode, threadById, useComments } from "./store";
import { CommentsToolWindow, RenderedCommentsToolbar } from "./ToolWindow";

/** When a rendered view (Markdown / MDX preview, Claude's documents) has the focus; its keys apply then. */
export const RENDERED_VIEW_FOCUS = "renderedViewFocus";

type ViewArg = { tabId?: string } | undefined;
type LinesArg = { path?: string; line?: number; endLine?: number } | undefined;

function viewOf(arg: unknown): string | null {
  const tabId = (arg as ViewArg)?.tabId;
  return tabId ?? useComments.getState().focusedView;
}

function addComment(arg: unknown): void {
  const lines = arg as LinesArg;
  if (lines?.path !== undefined && lines.line !== undefined) {
    const view = editorsFor(lines.path)[0]?.view ?? activeEditor()?.view;
    if (!view) return;
    openCodeComposer(
      view,
      lines.path,
      Math.min(lines.line, lines.endLine ?? lines.line),
      Math.max(lines.line, lines.endLine ?? lines.line),
    );
    return;
  }
  renderedView(viewOf(arg))?.add();
}

function step(arg: unknown, dir: 1 | -1): void {
  if (renderedView(viewOf(arg))?.step(dir)) return;
  toolWindowService().show("comments");
}

async function reveal(id: string): Promise<void> {
  const t = threadById(id);
  if (!t) return;
  setActive(id);
  const line = t.target.kind === "line" ? t.target.end : undefined;
  await maybeEditorService()?.openFile(t.path, line === undefined ? {} : { selection: { line, col: 0 } });
}

export function activate(): () => void {
  const unsubscribeProject = useProject.subscribe((s, prev) => {
    const root = s.project?.root ?? null;
    if (root !== (prev.project?.root ?? null)) void loadProjectComments(root);
  });
  void loadProjectComments(useProject.getState().project?.root ?? null);
  const flush = () => void flushComments();
  window.addEventListener("beforeunload", flush);

  const disposers = [
    registerRenderedDocumentLayer({ id: "comments", Layer: RenderedCommentsLayer, Toolbar: RenderedCommentsToolbar }),
    registerEditorContribution({ id: "comments.code", order: 130, embedded: true, extensions: codeCommentsExtensions }),
    registerToolWindow({
      id: "comments",
      title: "Comments",
      icon: hasIcon("toolwindow-comments") ? "toolwindow-comments" : "list",
      anchor: "right",
      order: 60,
      stripe: "onUse",
      component: CommentsToolWindow,
    }),
    registerMenuGroup({
      id: "comments.editor",
      menus: ["editor"],
      order: 40,
      items: (_menu, ctx) =>
        ctx.paths.length === 1 && ctx.line !== undefined
          ? [
              {
                kind: "action",
                action: "comments.add",
                arg: { path: ctx.paths[0], line: ctx.line, endLine: ctx.endLine },
              },
            ]
          : [],
    }),
    registerActions([
      {
        id: "comments.add",
        title: "Comment…",
        category: "Comments",
        icon: "comment-add",
        when: "projectOpen",
        keyWhen: RENDERED_VIEW_FOCUS,
        run: ({ arg }) => addComment(arg),
      },
      {
        id: "comments.next",
        title: "Next Comment",
        category: "Comments",
        when: "projectOpen",
        keyWhen: RENDERED_VIEW_FOCUS,
        run: ({ arg }) => step(arg, 1),
      },
      {
        id: "comments.previous",
        title: "Previous Comment",
        category: "Comments",
        when: "projectOpen",
        keyWhen: RENDERED_VIEW_FOCUS,
        run: ({ arg }) => step(arg, -1),
      },
      {
        id: "comments.showAll",
        title: "Show All Comments",
        category: "Comments",
        icon: "toolwindow-comments",
        when: "projectOpen",
        run: () => toolWindowService().show("comments", true),
      },
      {
        id: "comments.toggleMode",
        title: "Comment Mode",
        category: "Comments",
        icon: "comment-add",
        when: "projectOpen",
        keyWhen: RENDERED_VIEW_FOCUS,
        toggled: () => {
          const view = useComments.getState().focusedView;
          return !!view && useComments.getState().modeTabs.includes(view);
        },
        run: ({ arg }) => {
          const view = viewOf(arg);
          if (view) setCommentMode(view, !useComments.getState().modeTabs.includes(view));
        },
      },
      {
        id: "comments.sendDrafts",
        title: "Send Comment Drafts to Claude",
        category: "Comments",
        when: "projectOpen",
        enabled: () => drafts(useComments.getState().threads).length > 0,
        run: async () => {
          await sendToClaude(drafts(useComments.getState().threads).map((t) => t.id));
        },
      },
      {
        id: "comments.reveal",
        title: "Show Comment",
        hidden: true,
        run: ({ arg }) => {
          const id = (arg as { id?: string } | undefined)?.id;
          if (id) return reveal(id);
        },
      },
      {
        // Claude's `comment_reply` (MCP): the reply lands in its thread.
        id: "comments.mcpReply",
        title: "Post Claude's Reply in a Comment Thread",
        hidden: true,
        run: ({ arg }) => receiveReply(arg as ReplyRequest),
      },
    ]),
  ];
  return () => {
    unsubscribeProject();
    window.removeEventListener("beforeunload", flush);
    void flushComments();
    for (const d of disposers) d();
  };
}
