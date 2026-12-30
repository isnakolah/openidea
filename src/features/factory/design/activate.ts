import { createElement } from "react";
import { executeAction, registerActions } from "@/platform/actions";
import { getContext } from "@/platform/context";
import { t, tx } from "@/platform/i18n";
import type { DesignFrame, DesignKind, FactorySnapshot } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { copyText, lazyComponent } from "@/ui";
import { editorService, registerAgentSide, registerEditorKind } from "@/workbench/contributions";
import { chooseItem, promptInput } from "@/workbench/inputDialogs";
import { registerWorkView } from "../board/workViews";
import { useFactory } from "../store";
import { bookClosed, keepBesideWork } from "./besideWork";
import { chosenNow, openStep, type DesignStep } from "./canvasApi";
import { startCanvasFollow } from "./canvasFollow";
import { focusedCanvas, isOnSheet, useCanvas, type CanvasControls } from "./canvasStore";
import { featureOf, featuresOn, type Feature, type Wanted } from "./features";
import { startFrameSteps } from "./frameSteps";
import { COMMENTS_SIDE, DESIGN_KIND, toggleComments } from "./kind";
import { commentsOn, framesOn, isEditable, isOpen, stepComment } from "./model";
import { startNewSince } from "./newSince";
import { askApproval, captureOf, featureSteps, nextSteps, screensOf, type NextStep } from "./standing";
import {
  addGroup,
  addPage,
  askBuiltBy,
  capture,
  change,
  changeFrame,
  copyToNext,
  frameNow,
  isCapturing,
  loadBook,
  openComment,
  openFeature,
  openFrame,
  openOnCanvas,
  openPage,
  pageNow,
  pageOf,
  removePage,
  setNarrow,
  setPageRows,
  showShelf,
  spotNow,
  startDesign,
  stateNow,
  stepPage,
  useDesign,
  useSideList,
  wantBook,
} from "./state";

const DesignEditor = lazyComponent(() => import("./DesignEditor").then((m) => m.DesignEditor));
const CommentsPanel = lazyComponent(() => import("./CommentsPanel").then((m) => m.CommentsPanel));
const CommentsActions = lazyComponent(() => import("./CommentsPanel").then((m) => m.CommentsActions));

/** What the canvas goes to: a design, one of its frames or states, a feature, an entry, or a comment. */
interface OpenDesignArg {
  /** False: the keyboard stays where it is. */
  focus?: boolean;
  page?: string;
  /** `page/frame`, or `page/frame/state`. */
  frame?: string;
  /** By the id of its group; all of Coming Next is shown when that is gone. */
  feature?: string;
  entry?: string;
  comment?: string;
}

/** A design, and the step of it that a link names. */
interface DecideArg {
  page?: string;
  step?: DesignStep;
}

/** What an action of a menu is about; without it, what is selected or shown. */
interface AboutArg {
  page?: string;
  frame?: string;
  feature?: string;
}

const pageFor = (arg: unknown) => {
  const about = (arg ?? {}) as AboutArg;
  // A frame that was named stands for its page.
  return pageNow(about.page ?? (about.frame ? about.frame.split("/")[0] : null));
};

const frameFor = (arg: unknown): DesignFrame | undefined => {
  const { page, frame } = (arg ?? {}) as AboutArg;
  if (frame) return useDesign.getState().book?.frames.find((f) => f.id === frame);
  return page ? undefined : frameNow();
};

const shownState = (frame: DesignFrame | undefined) => frame && stateNow(frame);

/** The group with the cursor in the list. */
const listedGroup = () => {
  const { book, listed } = useDesign.getState();
  return book?.groups.find((g) => g.id === listed);
};

/** The feature an action names, or the one with the cursor in the list. */
const featureNow = (arg: unknown): Feature | undefined => {
  const s = useDesign.getState();
  const about = (arg ?? {}) as AboutArg;
  if (!s.book || about.page !== undefined || about.frame !== undefined) return undefined;
  const id = about.feature ?? (getContext().factoryDesignList ? s.listed : null);
  return featuresOn(s.book).find((f) => f.id === id);
};

/** As `featureNow`, else the feature of the design the action is about, or the one at the top of the canvas. */
const featureFor = (arg: unknown): Feature | undefined => {
  const { book } = useDesign.getState();
  const page = pageFor(arg);
  const named = featureNow(arg);
  if (named || !book) return named;
  if (page) return featureOf(book, page.id);
  const top = useCanvas.getState().top?.band;
  return featuresOn(book).find((f) => `coming:${f.id}` === top);
};

/** A step of the feature or the design an action is about, by its icon: each step has its own. */
const stepFor = (arg: unknown, icon: NextStep["icon"]): NextStep | undefined => {
  const { book } = useDesign.getState();
  const feature = featureNow(arg);
  const page = feature ? undefined : pageFor(arg);
  if (!book) return undefined;
  return (feature ? featureSteps(book, feature) : page ? nextSteps(book, page) : []).find((s) => s.icon === icon);
};

/** What Approve is about: what is named, what is selected together in the list, else what is shown. */
const wantedFor = (arg: unknown): Wanted | undefined => {
  const about = (arg ?? {}) as AboutArg;
  const named = about.page !== undefined || about.frame !== undefined || about.feature !== undefined;
  const { picked } = useDesign.getState();
  if (!named && picked) return picked;
  const feature = featureNow(arg);
  // The designs without a group are approved one by one.
  if (feature) return feature.group && feature.pages.length ? { groups: [feature.id], pages: [] } : undefined;
  const several = named || getContext().factoryDesignList ? [] : chosenNow().map((f) => f.design);
  const ids = several.length ? [...new Set(several)] : [pageFor(arg)?.id];
  const pages = ids.filter((id) => {
    const page = useDesign.getState().book?.pages.find((p) => p.id === id);
    return page?.shelf === "next" && page.problem === null;
  }) as string[];
  return pages.length ? { groups: [], pages } : undefined;
};

/** A comment, a name or a search is being typed in the tab: its keys are its own. */
const isTyping = () => {
  const { factoryDesignList, factoryDesignCanvas } = getContext();
  return (!!factoryDesignList || !!factoryDesignCanvas) && !!document.activeElement?.matches("input, textarea");
};

const canEdit = (arg: unknown) => isEditable(pageFor(arg));

const byBrowser = () => useDesign.getState().book?.builtBy === "browser";

/** A screen of Built that is on the list, so the browser can draw it again. */
const listedScreen = (frame: DesignFrame | undefined) =>
  useDesign.getState().book?.screens?.find((s) => s.id === frame?.id);

/** Opens the tab, for an action that starts something in it from anywhere. */
async function openDesign() {
  await editorService().openInput({ kind: DESIGN_KIND, key: DESIGN_KIND }, { focus: true });
  wantBook();
  if (!useDesign.getState().book) await loadBook();
}

async function askCaption(frame: DesignFrame) {
  const caption = await promptInput({
    title: "Edit Caption…",
    label: "One line under the title",
    initial: frame.caption ?? "",
    okLabel: "Save",
    validate: () => null,
  });
  if (caption !== null && caption !== (frame.caption ?? "")) await changeFrame(frame.id, { caption });
}

/** The frame's row gets another title; a frame without one starts a row with those beside it. */
async function askRowTitle(frame: DesignFrame) {
  const page = pageNow(frame.page);
  if (!page) return;
  const row = page.rows.find((r) => r.id === frame.row);
  const title = await promptInput({
    title: "Row Title…",
    label: "Stands above the first frame of the row",
    initial: row?.title ?? "",
    okLabel: "Save",
    validate: () => null,
  });
  if (title === null || title === (row?.title ?? "")) return;
  if (row) {
    // Without a title there is no row to tell apart.
    const rows = title ? page.rows.map((r) => (r === row ? { ...r, title } : r)) : page.rows.filter((r) => r !== row);
    await setPageRows(page.id, rows);
    return;
  }
  const id = `row-${crypto.randomUUID().slice(0, 8)}`;
  if (!(await setPageRows(page.id, [...page.rows, { id, title }]))) return;
  const { book } = useDesign.getState();
  const beside = framesOn(book!, page).filter(
    (f) => f.row === null && f.y < frame.y + frame.height && frame.y < f.y + f.height,
  );
  for (const f of beside)
    // One after the other: each is a change of the same file.
    // oxlint-disable-next-line no-await-in-loop
    if (!(await changeFrame(f.id, { row: id }))) return;
}

/** What a drawing can be in the book. */
const ENTRY_KINDS: readonly { kind: DesignKind; word: string }[] = [
  { kind: "component", word: "Component" },
  { kind: "screen", word: "Screen" },
  { kind: "asset", word: "Asset" },
];

async function askEntry(frame: DesignFrame) {
  const name = await promptInput({
    title: "Add to the Book…",
    label: "Name",
    initial: frame.title,
    okLabel: "Add",
  });
  if (!name) return;
  const words = ENTRY_KINDS.map((k) => tx(k.word));
  const word = await chooseItem({ title: "What is it?", items: words });
  const kind = word === null ? undefined : ENTRY_KINDS[words.indexOf(word)]?.kind;
  if (kind) await change({ type: "designEntryFrom", frame: frame.id, name, kind });
}

const ON_CANVAS = "factoryDesignCanvas || factoryDesignWindow";

const canvas = (run: (c: CanvasControls) => void) => () => {
  const on = focusedCanvas();
  if (on) run(on.controls);
};

/** What the keys of the canvas do. `keyWhen` is narrower than `when` for keys that something in a frame needs. */
const canvasAction = (
  { id, title }: { id: string; title: string },
  run: (c: CanvasControls) => void,
  { keyWhen = ON_CANVAS, sheet = false }: { keyWhen?: string; sheet?: boolean } = {},
) => ({
  id,
  title,
  category: "Software Factory",
  when: ON_CANVAS,
  keyWhen,
  ...(sheet && { enabled: isOnSheet }),
  run: canvas(run),
});

const ARROWS = `(${ON_CANVAS}) && !factoryDesignInPlace`;

const stepComments = (by: 1 | -1) => {
  const { book, comment } = useDesign.getState();
  const next = book && stepComment(book.comments, comment, by);
  if (next) openComment(next.id);
};
const hasComments = () => isOnSheet() && useDesign.getState().book?.comments.some(isOpen) === true;

/** The field of the list, when it is open already. */
const findField = () =>
  [...document.querySelectorAll<HTMLInputElement>("[role=search] input")].find(
    (field) => field.getAttribute("aria-label") === tx("Find in Designs"),
  );

/** Says on the tab that options wait for the person. */
function waiting(factory: FactorySnapshot): string | null {
  const count = factory.designsWaiting ?? 0;
  if (count === 0) return null;
  return count === 1 ? tx("One design waits for your choice") : tx`${count} designs wait for your choice`;
}

export function activateDesign(): () => void {
  const hasFactory = "projectOpen";
  const disposers = [
    startDesign(),
    registerEditorKind({
      kind: DESIGN_KIND,
      component: () => createElement(DesignEditor),
      title: () => "Design",
      icon: () => "toolwindow-documentation",
      pinnedByDefault: true,
      restorable: true,
      keepAlive: true,
      onClose: bookClosed,
    }),
    keepBesideWork(),
    registerWorkView({
      id: "design",
      dot: waiting,
      page: () => executeAction("factory.design.open"),
      render: () => null,
    }),
    startFrameSteps(),
    startCanvasFollow(),
    startNewSince(),
    registerAgentSide({
      id: COMMENTS_SIDE,
      get title() {
        return t("factory.comments");
      },
      covers: (input) => input.kind === DESIGN_KIND,
      component: CommentsPanel,
      Tools: CommentsActions,
      useCount: () => useDesign((s) => (s.book ? commentsOn(s.book, pageOf(s)).filter(isOpen).length : 0)),
    }),
    registerActions([
      {
        id: "factory.design.open",
        title: "Design",
        category: "Software Factory",
        icon: "toolwindow-documentation",
        when: hasFactory,
        keywords: ["design book", "canvas", "screens", "colours"],
        run: async ({ arg }) => {
          const { page, frame, feature, entry, comment, focus = true } = (arg ?? {}) as OpenDesignArg;
          await editorService().openInput({ kind: DESIGN_KIND, key: DESIGN_KIND }, { focus });
          if (comment || entry || frame) wantBook();
          if (!useDesign.getState().book && (comment || entry || frame)) await loadBook();
          if (comment) openComment(comment);
          else if (entry) openOnCanvas(entry);
          else if (frame) openFrame(frame);
          else if (page) openPage(page);
          else if (feature !== undefined) openFeature(feature);
        },
      },
      {
        id: "factory.design.decide",
        title: "Choose Designs",
        category: "Software Factory",
        icon: "toolwindow-documentation",
        when: hasFactory,
        keywords: ["options", "built", "compare"],
        run: async ({ arg }) => {
          const { page, step } = (arg ?? {}) as DecideArg;
          if (page) await openStep(page, step);
          else await openDesign();
        },
      },
      {
        id: "factory.design.comments",
        title: "Design Comments",
        category: "Software Factory",
        icon: "toolwindow-comments",
        when: hasFactory,
        run: toggleComments,
      },
      {
        id: "factory.design.toggleList",
        title: "Design: Show Only Icons in the List",
        category: "Software Factory",
        when: hasFactory,
        toggled: () => useSideList.getState().narrow,
        run: () => setNarrow(!useSideList.getState().narrow),
      },
      {
        id: "factory.design.add",
        title: "Add Designs…",
        category: "Software Factory",
        when: hasFactory,
        enabled: () => useFactory.getState().factory != null,
        run: async () => (await import("./addFiles")).addFiles(),
      },
      canvasAction({ id: "factory.design.zoomIn", title: "Design: Zoom In" }, (c) => c.zoomIn()),
      canvasAction({ id: "factory.design.zoomOut", title: "Design: Zoom Out" }, (c) => c.zoomOut()),
      canvasAction({ id: "factory.design.actualSize", title: "Design: Actual Size" }, (c) => c.actualSize()),
      canvasAction({ id: "factory.design.fit", title: "Design: Fit Width" }, (c) => c.fit(), { sheet: true }),
      canvasAction(
        { id: "factory.design.fitSelection", title: "Design: Zoom to the Selection" },
        (c) => c.fitSelection(),
        { sheet: true },
      ),
      canvasAction({ id: "factory.design.frameUp", title: "Design: Frame Above" }, (c) => c.step("up"), {
        keyWhen: ARROWS,
        sheet: true,
      }),
      canvasAction({ id: "factory.design.frameDown", title: "Design: Frame Below" }, (c) => c.step("down"), {
        keyWhen: ARROWS,
        sheet: true,
      }),
      canvasAction({ id: "factory.design.frameLeft", title: "Design: Frame on the Left" }, (c) => c.step("left"), {
        keyWhen: ARROWS,
        sheet: true,
      }),
      canvasAction({ id: "factory.design.frameRight", title: "Design: Frame on the Right" }, (c) => c.step("right"), {
        keyWhen: ARROWS,
        sheet: true,
      }),
      canvasAction({ id: "factory.design.viewUp", title: "Design: Page Up" }, (c) => c.page(-1), { sheet: true }),
      canvasAction({ id: "factory.design.viewDown", title: "Design: Page Down" }, (c) => c.page(1), { sheet: true }),
      canvasAction({ id: "factory.design.top", title: "Design: Top of the Canvas" }, (c) => c.end("top"), {
        sheet: true,
      }),
      canvasAction({ id: "factory.design.end", title: "Design: End of the Canvas" }, (c) => c.end("bottom"), {
        sheet: true,
      }),
      canvasAction({ id: "factory.design.openFrame", title: "Design: Open the Frame" }, (c) => c.open(), {
        sheet: true,
      }),
      canvasAction({ id: "factory.design.comment", title: "Design: Comment" }, (c) => c.comment(), {
        keyWhen: "factoryDesignCanvas",
        sheet: true,
      }),
      {
        id: "factory.design.nextComment",
        title: "Design: Next Comment",
        category: "Software Factory",
        when: "factoryDesignCanvas",
        keyWhen: "factoryDesignCanvas",
        enabled: hasComments,
        run: () => stepComments(1),
      },
      {
        id: "factory.design.previousComment",
        title: "Design: Previous Comment",
        category: "Software Factory",
        when: "factoryDesignCanvas",
        keyWhen: "factoryDesignCanvas",
        enabled: hasComments,
        run: () => stepComments(-1),
      },
      {
        id: "factory.design.showBuilt",
        title: "Design: Built",
        category: "Software Factory",
        when: hasFactory,
        keywords: ["captured", "screens"],
        run: async () => {
          await openDesign();
          showShelf("built");
        },
      },
      {
        id: "factory.design.showNext",
        title: "Design: Coming Next",
        category: "Software Factory",
        when: hasFactory,
        keywords: ["proposals", "upcoming"],
        run: async () => {
          await openDesign();
          showShelf("next");
        },
      },
      {
        id: "factory.design.findPage",
        title: "Find in Designs",
        category: "Software Factory",
        when: hasFactory,
        keywords: ["design", "frame", "search"],
        run: async () => {
          await openDesign();
          setNarrow(false);
          useDesign.setState((s) => ({ view: "canvas", finding: s.finding ?? "" }));
          const field = findField();
          field?.focus();
          field?.select();
        },
      },
      {
        id: "factory.design.newPage",
        title: "New Design Page…",
        category: "Software Factory",
        when: hasFactory,
        enabled: () => useFactory.getState().factory != null,
        run: async () => {
          await openDesign();
          await addPage();
        },
      },
      {
        id: "factory.design.newGroup",
        title: "New Group of Pages…",
        category: "Software Factory",
        when: hasFactory,
        enabled: () => useFactory.getState().factory != null,
        run: async () => {
          await openDesign();
          await addGroup();
        },
      },
      {
        id: "factory.design.renamePage",
        title: "Rename…",
        category: "Software Factory",
        when: hasFactory,
        keyWhen: "factoryDesignList",
        enabled: ({ arg, ctx }) => canEdit(arg) || (!!ctx.factoryDesignList && listedGroup() !== undefined),
        run: ({ arg }) => {
          const id = (arg as AboutArg | undefined)?.page ?? listedGroup()?.id ?? pageFor(arg)?.id;
          if (!id) return;
          setNarrow(false);
          useDesign.setState({ view: "canvas", finding: null, searchedFrom: null, renaming: id });
        },
      },
      {
        id: "factory.design.removePage",
        title: "Remove Page",
        category: "Software Factory",
        when: hasFactory,
        keyWhen: "factoryDesignList",
        enabled: ({ arg }) => pageFor(arg)?.shelf === "next",
        run: async ({ arg }) => removePage(pageFor(arg)!.id),
      },
      {
        id: "factory.design.pageUp",
        title: "Move Up",
        category: "Software Factory",
        when: hasFactory,
        keyWhen: "factoryDesignList",
        enabled: ({ arg }) => canEdit(arg),
        run: async ({ arg }) => stepPage(pageFor(arg)!.id, -1),
      },
      {
        id: "factory.design.pageDown",
        title: "Move Down",
        category: "Software Factory",
        when: hasFactory,
        keyWhen: "factoryDesignList",
        enabled: ({ arg }) => canEdit(arg),
        run: async ({ arg }) => stepPage(pageFor(arg)!.id, 1),
      },
      {
        id: "factory.design.copyToNext",
        title: "Copy to Coming Next",
        category: "Software Factory",
        when: hasFactory,
        enabled: ({ arg }) => {
          const page = pageFor(arg);
          return page?.shelf === "built" && page.problem === null;
        },
        run: async ({ arg }) => {
          const page = pageFor(arg)!;
          const frame = frameFor(arg);
          const { book } = useDesign.getState();
          await copyToNext(frame?.title ?? page.title, frame ? [frame] : framesOn(book!, page));
        },
      },
      {
        id: "factory.design.makeTask",
        title: "Approve Design",
        category: "Software Factory",
        icon: "check",
        when: hasFactory,
        keywords: ["make it a task", "board", "build"],
        keyWhen: "factoryDesignList || factoryDesignCanvas",
        enabled: ({ arg }) => !isTyping() && wantedFor(arg) !== undefined,
        run: async ({ arg }) => {
          const wanted = wantedFor(arg);
          const { factoryDesignList, factoryDesignCanvas } = getContext();
          if (!factoryDesignList && !factoryDesignCanvas) await openDesign();
          if (wanted) askApproval(wanted, null, !!factoryDesignList);
        },
      },
      {
        id: "factory.design.openTask",
        title: "Open the Story",
        category: "Software Factory",
        icon: "open-in-tool-window",
        when: hasFactory,
        enabled: ({ arg }) => stepFor(arg, "open-in-tool-window") !== undefined,
        run: ({ arg }) => stepFor(arg, "open-in-tool-window")?.run(null),
      },
      {
        id: "factory.design.takeBack",
        title: "Take Back the Approval",
        category: "Software Factory",
        icon: "undo",
        when: hasFactory,
        enabled: ({ arg }) => stepFor(arg, "undo") !== undefined,
        run: ({ arg }) => stepFor(arg, "undo")?.run(null),
      },
      {
        id: "factory.design.choose",
        title: "Choose",
        category: "Software Factory",
        icon: "scale",
        when: hasFactory,
        keywords: ["design", "options"],
        enabled: ({ arg }) => stepFor(arg, "scale") !== undefined,
        run: async ({ arg }) => {
          const step = stepFor(arg, "scale");
          await openDesign();
          step?.run(null);
        },
      },
      {
        id: "factory.design.compare",
        title: "Compare with What Was Built",
        category: "Software Factory",
        icon: "diff",
        when: hasFactory,
        enabled: ({ arg }) => stepFor(arg, "diff") !== undefined,
        run: async ({ arg }) => {
          const step = stepFor(arg, "diff");
          await openDesign();
          step?.run(null);
        },
      },
      {
        id: "factory.design.changeStory",
        title: "Change the Story",
        category: "Software Factory",
        icon: "edit",
        when: hasFactory,
        enabled: ({ arg }) => featureFor(arg)?.group != null,
        run: async ({ arg }) => {
          const { id } = featureFor(arg)!;
          await openDesign();
          openFeature(id);
          useDesign.setState({ telling: id });
        },
      },
      {
        id: "factory.design.caption",
        title: "Edit Caption…",
        category: "Software Factory",
        when: hasFactory,
        keyWhen: "factoryDesignCanvas",
        enabled: ({ arg }) => frameFor(arg) !== undefined && canEdit(arg),
        run: async ({ arg }) => askCaption(frameFor(arg)!),
      },
      {
        id: "factory.design.rowTitle",
        title: "Row Title…",
        category: "Software Factory",
        when: hasFactory,
        keyWhen: "factoryDesignCanvas",
        enabled: ({ arg }) => frameFor(arg) !== undefined && canEdit(arg),
        run: async ({ arg }) => askRowTitle(frameFor(arg)!),
      },
      {
        id: "factory.design.makeEntry",
        title: "Add to the Book…",
        category: "Software Factory",
        when: hasFactory,
        enabled: ({ arg }) => !!shownState(frameFor(arg))?.digest,
        run: async ({ arg }) => askEntry(frameFor(arg)!),
      },
      {
        id: "factory.design.copyName",
        title: "Copy the Name for an Agent",
        category: "Software Factory",
        icon: "copy",
        when: hasFactory,
        enabled: ({ arg }) => (frameFor(arg) ?? pageFor(arg)) !== undefined,
        run: async ({ arg }) => {
          const frame = frameFor(arg);
          await copyText(frame ? spotNow(frame) : pageFor(arg)!.id);
        },
      },
      {
        id: "factory.design.capture",
        title: "Capture",
        category: "Software Factory",
        icon: "image",
        when: hasFactory,
        keywords: ["design", "built", "screens"],
        enabled: () => byBrowser() && !isCapturing(),
        run: async ({ arg }) => {
          // Only a page that is named: without one all screens are drawn.
          const page = (arg as AboutArg | undefined)?.page ? pageFor(arg) : undefined;
          await openDesign();
          if (!page) showShelf("built");
          await capture(page && screensOf(useDesign.getState().book!, page));
        },
      },
      {
        id: "factory.design.captureFrame",
        title: "Capture This Screen",
        category: "Software Factory",
        when: hasFactory,
        enabled: ({ arg }) => byBrowser() && listedScreen(frameFor(arg)) !== undefined && !isCapturing(),
        run: async ({ arg }) => capture([frameFor(arg)!.id]),
      },
      {
        id: "factory.design.findScreens",
        title: "Find Screens",
        category: "Software Factory",
        icon: "search",
        when: hasFactory,
        keywords: ["design", "links", "pages"],
        enabled: () => byBrowser() && !isCapturing(),
        run: async () => {
          await openDesign();
          showShelf("built");
          await capture([], true);
        },
      },
      {
        id: "factory.design.builtBy",
        title: "How Built Is Filled…",
        category: "Software Factory",
        when: hasFactory,
        keywords: ["design", "capture", "browser", "pictures", "command"],
        enabled: () => useFactory.getState().factory != null,
        run: async () => {
          await openDesign();
          askBuiltBy();
        },
      },
      {
        id: "factory.design.copyCapture",
        title: "Copy the Capture Command",
        category: "Software Factory",
        icon: "copy",
        when: hasFactory,
        enabled: () => {
          const { book } = useDesign.getState();
          return book?.builtBy === "command" && book.capture !== null;
        },
        run: async ({ arg }) => {
          const page = pageFor(arg);
          await copyText(captureOf(useDesign.getState().book!, page) ?? "");
        },
      },
    ]),
  ];
  // A project without the tab never reads a book.
  const off = useProject.subscribe((s) => {
    if (!s.project) useDesign.setState({ book: undefined });
  });
  return () => {
    off();
    disposers.reverse().forEach((d) => d());
  };
}
