/** The design canvas, a scene for each state it is drawn in: the whole book, near, find, Follow, and its small windows. */
import { executeAction } from "@/platform/actions";
import type { DesignBook, Message } from "@/platform/ipc";
import { AGENTS_WINDOW, editorService, toolWindowService } from "@/workbench/contributions";
import { NO_FILTER } from "../../board/model";
import { setView } from "../../board/view";
import { flyTo, openLargeCanvas, whereIs, type CanvasPlace, type FlyOptions } from "../../design/canvasApi";
import { canvasOf, type CanvasControls } from "../../design/canvasStore";
import { DESIGN_KIND } from "../../design/kind";
import { loadBook, setNarrow, useDesign } from "../../design/state";
import { follow } from "../../follow/store";
import { setNow } from "../../shared/format";
import { currentScene, type Scene, type Scenes } from "../current";
import { designTexts, TIP, tipChanges, tipVersions } from "../design";
import {
  asksStaffView,
  builtDesign,
  builtFactory,
  builtSince,
  designerOn,
  drawnAgain,
  drawnDesign,
  drewTip,
  emptyDesign,
  largeDesign,
  longChanges,
  longNamesDesign,
  payDesign,
  thrownAway,
  troubledDesign,
  UNDRAWN,
  wholeDesign,
} from "../designCanvas";
import { at, busy, designer, team } from "../people";
import { drawn, press } from "../press";
import { PICKED_UP, pickedUpOrders, STORY, storyDesign, storyOrders, storyTask, TIP_PAGE } from "../stories";
import { tableForTwo } from "../table";
import { leadTalk } from "../talk";

const NOW = "15:06";
const TOP: CanvasPlace = { at: "top" };

const people = [
  ...team.filter((m) => m.role !== "designer"),
  { ...designer, ...busy(47, "Draws the tip at checkout", "14:58") },
];

/** The large canvas at `place`, with `then` done once it stands there. */
function canvas(
  place: CanvasPlace,
  {
    design = wholeDesign(),
    options,
    then,
    ...over
  }: Partial<Scene> & { options?: FlyOptions; then?: () => unknown } = {},
): Scene {
  return {
    factory: tableForTwo({ members: people, decisions: [] }),
    design,
    texts: designTexts,
    designChanges: tipChanges,
    designVersions: tipVersions,
    dark: true,
    open: async () => {
      setNow(at(NOW));
      for (const id of ["project", AGENTS_WINDOW]) toolWindowService().hide(id);
      setNarrow(false);
      await openLargeCanvas(place, options);
      if (!then) return;
      await drawn(() => useDesign.getState().going === null && whereIs());
      await then();
    },
    ...over,
  };
}

const control = (run: (controls: CanvasControls) => void) => () => {
  const here = canvasOf("design");
  if (here) run(here.controls);
};
/** Of the sheet of the sample, which is 1,800 wide. */
const MIDDLE = 900;
/** Moves so that the middle of the view is `below` the top of a frame at the left edge, at the zoom it has or at another one. */
const lookAt = (frame: string, below: number, zoom?: number) => () => {
  const now = whereIs();
  if (now?.at !== "view") return;
  flyTo({ at: "view", view: { frame, offset: { x: MIDDLE, y: below }, zoom: zoom ?? now.view.zoom } });
};
const near = (spot: string, over?: Parameters<typeof canvas>[1]) =>
  canvas({ at: "spot", spot }, { options: { choose: true, focus: true }, ...over });

/** The tip is chosen, and `action` of the canvas shows more of it. */
const onTip = (action: string, over?: Parameters<typeof canvas>[1]) => {
  const key = `${TIP}/usual`;
  return near(key, {
    design: drawnDesign(),
    then: () => executeAction(`factory.design.${action}`, { key }),
    ...over,
  });
};

/** Types into the field over the list. */
const find = (query: string, then?: () => unknown) => async () => {
  useDesign.setState({ finding: query });
  await drawn(() => useDesign.getState().searchedFrom);
  await then?.();
};

/** The book as the scene has it from now on. */
async function changeBook(change: (book: DesignBook) => DesignBook): Promise<void> {
  const scene = currentScene();
  if (!scene?.design) return;
  scene.design = change(scene.design);
  await loadBook();
}

const NEW = [`${TIP}/declined`, "reminder/message/usual"];
/** Follow is on, and the Designer draws two designs again. */
const drawing = async () => {
  await changeBook((book) => drawnAgain(book, NEW, { present: [designerOn(NEW[0]!)] }));
  follow({ type: "everyone" });
  // The line of Follow makes the canvas lower, before or after it went along: it ends at the same place either way.
  await drawn(() => document.querySelector("[data-follow-line]"));
  await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)));
  flyTo({ at: "spot", spot: NEW[0]! });
};

/** The page of the story of Pay and tip. `messages`: what its activity has besides. */
function story({
  design = storyDesign("building"),
  messages = [],
  then,
}: { design?: DesignBook; messages?: Message[]; then?: () => unknown } = {}): Scene {
  setNow(at(NOW));
  const factory = pickedUpOrders();
  const task = storyTask(PICKED_UP, ["passed"]);
  return {
    factory,
    tasks: { [STORY]: { ...task, messages: [...task.messages, ...messages] } },
    design,
    texts: designTexts,
    dark: true,
    open: async () => {
      setNow(at(NOW));
      setView(factory.projectId, {
        view: "board",
        filter: NO_FILTER,
        searching: false,
        doneOpen: false,
        adding: false,
      });
      await executeAction("factory.board.open");
      toolWindowService().show(AGENTS_WINDOW, false);
      await executeAction("factory.task.open", { task: STORY });
      await then?.();
    },
  };
}

/** The line of the tip, once the window over it is there to go to it. */
const pressTip = async () => {
  await drawn(() => document.querySelector(`[data-design-canvas="story:${STORY}"] [data-frame]`));
  document.querySelector<HTMLElement>(`[data-design="${TIP_PAGE}"] button`)?.click();
};

/** What the Designer drew, further down in the story's activity. */
const activity = (design?: DesignBook) =>
  story({
    design,
    messages: [drewTip()],
    then: async () => {
      const window = await drawn(() => document.querySelector('[data-design-window="message:story-drew"]'));
      window?.scrollIntoView({ block: "center" });
    },
  });

const inChat = (): Scene => {
  setNow(at(NOW));
  const factory = storyOrders();
  return {
    factory,
    tasks: { [STORY]: storyTask() },
    design: wholeDesign(),
    texts: designTexts,
    dark: true,
    open: async () => {
      setNow(at(NOW));
      await executeAction("factory.board.open");
      toolWindowService().show(AGENTS_WINDOW, false);
    },
  };
};

export const canvasScenes: Scenes = {
  CanvasWholeUsual: () => canvas(TOP),
  CanvasWholeOnTheWay: () => canvas(TOP, { then: control((c) => c.page(1)) }),
  CanvasWholeNextBand: () => canvas(TOP, { then: lookAt("staff-view/by-time/usual", -60) }),
  CanvasWholeFar: () => canvas(TOP, { then: lookAt("staff-view/by-time/usual", 0, 0.12) }),
  CanvasWholeLoading: () =>
    canvas(TOP, {
      answers: { design: () => new Promise(() => {}) },
      open: async () => {
        for (const id of ["project", AGENTS_WINDOW]) toolWindowService().hide(id);
        // The book is never read, so nothing here waits for it.
        await editorService().openInput({ kind: DESIGN_KIND, key: DESIGN_KIND }, { focus: true });
      },
    }),
  CanvasWholeEmpty: () => canvas(TOP, { design: emptyDesign() }),
  CanvasWholeNarrow: () => canvas(TOP, { width: 760, then: () => setNarrow(true) }),
  /** Not drawn in the book. The performance cases open its canvas themselves, to measure that too. */
  CanvasLarge: () =>
    canvas(TOP, {
      design: largeDesign(),
      open: async () => void (await executeAction("factory.board.open")),
    }),

  CanvasNearProposal: () => canvas({ at: "design", design: TIP_PAGE }),
  CanvasNearOptions: () => near("staff-view/by-time/usual"),
  CanvasNearSelected: () => near(`${TIP}/usual`, { design: drawnDesign() }),
  CanvasNearAsBuilt: () =>
    near(`${TIP}/usual#built`, {
      design: builtDesign(),
      factory: builtFactory(tableForTwo({ members: people, decisions: [] })),
    }),
  CanvasNearWhatChanged: () => onTip("changes"),
  CanvasNearWhatChangedLong: () => onTip("changes", { designChanges: longChanges() }),
  CanvasNearEarlier: () => onTip("earlier"),
  CanvasNearNoEarlier: () => onTip("earlier", { designVersions: {} }),
  CanvasNearOpened: () => near(`${TIP}/usual`, { then: control((c) => c.open()) }),
  CanvasNearKeyboard: () => near(`${TIP}/usual`, { then: control((c) => c.step("right")) }),
  CanvasNearCannotBeDrawn: () => near(UNDRAWN, { design: troubledDesign() }),
  CanvasNearLongNames: () => canvas({ at: "design", design: TIP_PAGE }, { design: longNamesDesign() }),

  CanvasKindsUsual: () => canvas({ at: "band", band: "components" }),

  CanvasFindUsual: () => canvas(TOP, { then: find("table") }),
  CanvasFindThere: () =>
    canvas(TOP, { then: find("table", () => flyTo({ at: "design", design: "table-plan" }, { choose: true })) }),

  CanvasFollowUsual: () => canvas(TOP, { then: drawing }),

  CanvasInStoryUsual: () => story(),
  CanvasInStoryMoved: () => story({ then: pressTip }),
  CanvasInStoryActivity: () => activity(),
  CanvasInStoryBuiltSince: () => activity(builtSince()),
  CanvasInStoryGone: () => activity(thrownAway()),

  CanvasInChatUsual: inChat,

  CanvasAtApprovalUsual: () =>
    canvas(
      { at: "band", band: "coming:pay" },
      { design: payDesign(), then: () => press('[data-band="coming:pay"]', "Approve") },
    ),
};

/** The canvas stands alone; a story and a message have the Lead's window beside them. */
export const BESIDE_LEAD = Object.keys(canvasScenes).filter((name) => name.startsWith("CanvasIn"));
export const canvasTalks: Record<string, () => Message[]> = {
  CanvasInChatUsual: () => [...leadTalk(), asksStaffView()],
};
