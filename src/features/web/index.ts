/**
 * Web browsers (IDEA's Open In › Browser and the editor's browser bar): HTML
 * and SVG files open in an installed browser through the built-in server, and
 * HTML files get a built-in preview beside the editor. ⌃⇧R in an HTML editor
 * opens the default browser, like IDEA's Run for HTML files. HTML files with
 * Django template tags offer the Django Template language.
 */
import { registerActions } from "@/platform/actions";
import { getContext } from "@/platform/context";
import { onFileTypesChange } from "@/platform/fileTypes";
import { onIdeEvent } from "@/platform/ipc";
import { basename } from "@/platform/project";
import { lazyComponent, type MenuItem } from "@/ui";
import {
  maybeEditorService,
  registerEditorBanner,
  registerMenuGroup,
  registerOverlay,
  registerTextEditorWrapper,
  useTextEditorWrappers,
} from "@/workbench/contributions";
import { FileApiConfirmHost } from "./FileApiConfirmDialog";
import { dropFileApiConfirm, enqueueFileApiConfirm, useFileApiConfirm } from "./fileApiConfirm";
import { activeEditor, registerEditorContribution, useEditorRegistry, type TextEditorHandle } from "@/editor/api";
import { djangoContentWatcher, djangoTemplateBanner } from "./djangoTemplates";
import {
  browserIcon,
  isHtmlPath,
  isWebPagePath,
  isWebPath,
  loadBrowsers,
  openInBrowser,
  togglePreview,
  useBrowsers,
  useWebPreview,
} from "./browsers";
import { tx } from "@/platform/i18n";
import { syncWebSettingsFromStorage } from "./settings";

interface OpenArg {
  path?: string;
  browser?: string;
}

function targetPath(arg: unknown): string | null {
  if (typeof arg === "string") return arg;
  const path = (arg as OpenArg | undefined)?.path ?? getContext().editorPath;
  return typeof path === "string" ? path : null;
}

async function showPreview(path: string) {
  await maybeEditorService()?.openFile(path, { focus: true });
  const editor = activeEditor();
  if (editor?.tabId && editor.ctx.path === path) togglePreview(editor.tabId, true);
}

/** How long a preview an agent asked for waits for the file's editor to mount. */
const EDITOR_MOUNT_MS = 3_000;

function editorOf(path: string): TextEditorHandle | undefined {
  return [...useEditorRegistry.getState().editors].find((e) => e.ctx.path === path && e.tabId);
}

/** `show_preview` of an agent: the file in its editor with the preview beside it, without taking focus. */
async function showPreviewQuietly(path: string): Promise<void> {
  const editors = maybeEditorService();
  if (!editors) throw new Error("No editor area in this window");
  await editors.openFile(path, { focus: false });
  const editor =
    editorOf(path) ??
    (await new Promise<TextEditorHandle | undefined>((resolve) => {
      const timer = setTimeout(() => {
        off();
        resolve(undefined);
      }, EDITOR_MOUNT_MS);
      const off = useEditorRegistry.subscribe(() => {
        const found = editorOf(path);
        if (!found) return;
        clearTimeout(timer);
        off();
        resolve(found);
      });
    }));
  if (!editor?.tabId) throw new Error("The file's editor did not open");
  togglePreview(editor.tabId, true);
}

/** The tab a preview button passes, or the focused HTML editor's. */
function previewTab(arg: unknown): string | undefined {
  if (typeof arg === "string") return arg;
  const editor = activeEditor();
  return editor && isHtmlPath(editor.ctx.path) ? editor.tabId : undefined;
}

function browserMenu(path: string): MenuItem {
  const html = isHtmlPath(path);
  return {
    label: "Browser",
    icon: "web",
    submenu: [
      { kind: "action", action: "web.openInBrowser", arg: { path }, label: "Default Browser" },
      { kind: "separator" },
      ...(html ? [{ label: "Built-in Preview", icon: "eye", run: () => void showPreview(path) }] : []),
      ...useBrowsers.getState().list.map((b): MenuItem => ({
        label: b.name,
        verbatim: true,
        icon: browserIcon(b.id),
        run: () => void openInBrowser(path, b.id),
      })),
    ],
  };
}

export function activate(): () => void {
  void loadBrowsers();
  const disposers = [
    syncWebSettingsFromStorage(),
    registerOverlay({ id: "web.fileApiConfirm", component: FileApiConfirmHost }),
    onIdeEvent("fileApiConfirm", (e) =>
      enqueueFileApiConfirm({ id: e.id, source: e.source, path: e.path, line: e.line }),
    ),
    onIdeEvent("fileApiConfirmDone", (e) => dropFileApiConfirm(e.id)),
    // Open tabs gain or lose the browser bar and preview when File Types change.
    onFileTypesChange(() => useTextEditorWrappers.setState((w) => ({ wrappers: new Map(w.wrappers) }))),
    registerEditorBanner(djangoTemplateBanner),
    registerEditorContribution({ id: "web.djangoContent", order: 57, extensions: djangoContentWatcher }),
    registerTextEditorWrapper({
      id: "web.html",
      matches: isHtmlPath,
      component: lazyComponent(() => import("./WebEditor").then((m) => m.WebEditor)),
    }),
    registerActions([
      {
        id: "web.openInBrowser",
        title: "Open in Browser",
        description: "Open the HTML or SVG file in the default browser through the built-in server",
        category: "View",
        icon: "web",
        when: "projectOpen",
        keyWhen: "textEditorActive && editorLangId == html",
        keywords: ["browser", "html", "preview", "chrome", "firefox", "safari", "run"],
        run: ({ arg }) => {
          const path = targetPath(arg);
          if (path && isWebPath(path)) return openInBrowser(path, (arg as OpenArg | undefined)?.browser ?? null);
        },
      },
      {
        // `show_preview` of an agent session (`{ path }`): an HTML file it made, rendered beside its editor.
        id: "web.showPreview",
        title: "Show Built-in Preview",
        category: "View",
        hidden: true,
        when: "projectOpen",
        run: ({ arg }) => {
          const path = targetPath(arg);
          if (!path || !isHtmlPath(path)) throw new Error("Only HTML files have a built-in preview");
          return showPreviewQuietly(path);
        },
      },
      {
        id: "web.togglePreview",
        title: "Built-in Preview",
        description: "Show the HTML file rendered beside the editor",
        category: "View",
        icon: "eye",
        when: "textEditorActive && editorLangId == html",
        keywords: ["browser", "html", "preview", "live"],
        toggled: () => {
          const tabId = previewTab(undefined);
          return !!tabId && !!useWebPreview.getState()[tabId];
        },
        run: ({ arg }) => {
          const tabId = previewTab(arg);
          if (tabId) togglePreview(tabId);
        },
      },
    ]),
    registerMenuGroup({
      id: "web.open",
      menus: ["editor", "editorTab", "projectView"],
      order: 5,
      items: (_menu, { paths, dirs }) => {
        const path = paths.length === 1 && !dirs?.[0] ? paths[0]! : null;
        if (!path || !isWebPagePath(path)) return [];
        return [
          {
            kind: "action",
            action: "web.openInBrowser",
            arg: { path },
            label: tx`Open '${basename(path)}' in Browser`,
            icon: "web",
          },
        ];
      },
    }),
    registerMenuGroup({
      id: "web.openIn",
      menus: ["openIn"],
      items: (_menu, { paths, dirs }) =>
        paths.length === 1 && !dirs?.[0] && isWebPath(paths[0]!) ? [browserMenu(paths[0]!)] : [],
    }),
  ];
  return () => {
    disposers.reverse().forEach((d) => d());
    useFileApiConfirm.setState({ queue: [] });
  };
}
