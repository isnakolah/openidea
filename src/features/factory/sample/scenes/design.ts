import { executeAction } from "@/platform/actions";
import { AGENTS_WINDOW, toolWindowService, useDesignCapture, useWebRunConfigs } from "@/workbench/contributions";
import { setNow } from "../../shared/format";
import {
  loadBook,
  openPage,
  setNarrow,
  showShelf,
  showState,
  toggleChanges,
  toggleSpread,
  useDesign,
} from "../../design/state";
import { useWorkDesign } from "../../design/work";
import type { Scene, Scenes } from "../current";
import {
  browserDesign,
  captured,
  designTexts,
  firstDesign,
  tableDesign,
  TIP,
  tipChanges,
  tipVersions,
  uncapturedDesign,
} from "../design";
import { shopDesign, shopFactory, shopTasks, shopTexts, type ShopStage } from "../designShop";
import { at, busy, designer, member, team } from "../people";
import { tableForTwo } from "../table";

const people = [
  ...team.filter((m) => m.role !== "designer"),
  { ...designer, ...busy(47, "Email confirmation", "13:40") },
  member("designer", 2, busy(47, "No table number yet", "13:56")),
];

function scene(time: string, open: () => unknown, over: Partial<Scene> = {}): Scene {
  return {
    factory: tableForTwo({ members: people, decisions: [] }),
    design: tableDesign(),
    texts: designTexts,
    designChanges: tipChanges,
    designVersions: tipVersions,
    open: async () => {
      setNow(at(time));
      for (const id of ["project", AGENTS_WINDOW]) toolWindowService().hide(id);
      await open();
    },
    ...over,
  };
}
const design = (arg?: object) => executeAction("factory.design.open", arg);
const openChange = async () => {
  setNarrow(false);
  await design({ comment: "c2" });
  await executeAction("factory.design.comments");
};
const openChoose = async () => {
  setNarrow(false);
  await design({ page: "staff-view" });
};
const openBook = async () => {
  setNarrow(true);
  await design();
  const { openEntry } = await import("../../design/state");
  openEntry("checkout", "screen");
};
const openStart = async () => {
  setNarrow(false);
  await design({ comment: "q1" });
};
const start = (over: Partial<Scene> = {}) => scene("09:20", openStart, { design: firstDesign(), ...over });
/** The Designer waits beside the two options. */
const choosing = (over: Partial<Scene> = {}) =>
  scene("14:00", openChoose, {
    design: tableDesign({ present: [{ member: "Designer", page: "staff-view", frame: "gone", x: 0, y: 0 }] }),
    ...over,
  });

/** The canvas with names in the list, on `page`. */
const openCanvas = async (page: string) => {
  setNarrow(false);
  await design({ page });
  // The page is there once the book is read.
  await loadBook();
  openPage(page);
};
const [tipPage] = TIP.split("/") as [string];
const onTip = (then: () => unknown = () => undefined) =>
  scene(
    "14:00",
    async () => {
      await openCanvas(tipPage);
      await then();
    },
    { dark: true },
  );
const tipFrame = () => useDesign.getState().book!.frames.find((f) => f.id === TIP)!;

/** The page of the tip was changed here and by somebody else, and git left a conflict in another file. */
const conflicting = () => {
  const book = tableDesign();
  const own = book.pages.find((p) => p.id === tipPage)!;
  const mine = `${tipPage}-mine`;
  return tableDesign({
    pages: [...book.pages, { ...own, id: mine, title: "Tip at checkout (from the app)", place: 3, copyOf: tipPage }],
    frames: [
      ...book.frames,
      ...book.frames
        .filter((f) => f.page === tipPage)
        .map((f) => ({ ...f, id: f.id.replace(tipPage, mine), page: mine })),
    ],
    trouble: [
      {
        path: `.openidea/design/next/${mine}/checkout.usual.html`,
        page: mine,
        text: "Git left a conflict in this file.",
      },
    ],
  });
};
const unreadable = () => {
  const book = tableDesign();
  const text = "Git left a conflict in this file.";
  return tableDesign({
    pages: book.pages.map((p) => (p.id === tipPage ? { ...p, problem: text } : p)),
    frames: book.frames.filter((f) => f.page !== tipPage),
    trouble: [{ path: `.openidea/design/next/${tipPage}/page.json`, page: tipPage, text }],
  });
};

/** Built, with `then` done once its page is on the canvas. */
const onBuilt = (over: Partial<Scene>, then: () => unknown = () => undefined) =>
  scene(
    "14:00",
    async () => {
      setNarrow(false);
      await design();
      await loadBook();
      showShelf("built");
      await then();
    },
    { dark: true, ...over },
  );
const serving = () =>
  useWebRunConfigs.setState({
    configs: [{ id: "web", name: "Booking site", url: "http://localhost:4173/", running: true, kind: "npm" }],
  });

const openShop = async (stage: ShopStage) => {
  await executeAction("factory.design.decide", { page: "closed" });
  // The first note is pointed at, as the design draws it.
  if (stage === "chosen") useWorkDesign.setState({ lit: "n1" });
  toolWindowService().show(AGENTS_WINDOW, false);
};

/** The Design view of the Work tab, with the message of the closed shop as far as `stage`. */
const working = (time: string, stage: ShopStage, over: Partial<Scene> = {}): Scene => {
  setNow(at(time));
  return scene(time, () => openShop(stage), {
    factory: shopFactory(stage),
    design: shopDesign(stage),
    tasks: shopTasks(stage),
    texts: shopTexts,
    ...over,
  });
};

export const designScenes: Scenes = {
  DesignBook: () => scene("14:00", openBook),
  DesignStart: () => start(),
  DesignChange: () => scene("14:00", openChange),
  DesignChoose: () => choosing(),
  DesignBookDark: () => scene("14:00", openBook, { dark: true }),
  DesignChangeDark: () => scene("14:00", openChange, { dark: true }),
  DesignChooseDark: () => choosing({ dark: true }),
  Design: () => working("15:06", "options", { dark: true }),
  DesignChosen: () => working("15:14", "chosen", { dark: true }),
  DesignBuilt: () => working("22:34", "built"),
  DesignDiffers: () => working("22:34", "differs"),
  DesignLight: () => working("15:06", "options"),
  DesignChosenLight: () => working("15:14", "chosen"),
  DesignBuiltDark: () => working("22:34", "built", { dark: true }),
  DesignDiffersDark: () => working("22:34", "differs", { dark: true }),
  DesignBuiltShelf: () =>
    scene(
      "14:00",
      async () => {
        await openCanvas("booking");
        showShelf("built");
      },
      { dark: true },
    ),
  DesignBuiltEmpty: () => onBuilt({ design: uncapturedDesign() }, serving),
  DesignCapturing: () =>
    onBuilt({ design: browserDesign() }, () =>
      useDesignCapture.setState({ job: 1, done: 3, of: 5, screen: "booking/form", last: null }),
    ),
  DesignLeftOut: () =>
    onBuilt({ design: browserDesign() }, () =>
      useDesignCapture.setState({
        last: captured({
          new: ["site/menu/usual"],
          changed: ["site/home/usual"],
          same: 1,
          failed: [{ screen: "site/hours", why: "It answered 500" }],
          refused: [
            {
              spot: "booking/form/usual",
              line: 12,
              kind: "a mail address that is not at example.com or another domain for examples",
            },
            {
              spot: "booking/checkout/declined",
              line: 31,
              kind: "a ticket whose prefix is not among the book's samples",
            },
          ],
        }),
      }),
    ),
  DesignPictures: () => onBuilt({ design: tableDesign({ builtBy: "pictures", capture: null }) }),
  DesignNext: () => onTip(),
  DesignStates: () =>
    onTip(() => {
      showState(TIP, "declined");
      toggleSpread(TIP);
    }),
  DesignChanges: () => onTip(() => toggleChanges(tipFrame())),
  DesignConflict: () => scene("14:00", () => openCanvas(`${tipPage}-mine`), { dark: true, design: conflicting() }),
  DesignUnreadable: () => scene("14:00", () => openCanvas(tipPage), { dark: true, design: unreadable() }),
  DesignMakeTask: () =>
    scene(
      "14:00",
      async () => {
        await openCanvas("pay-place");
        await executeAction("factory.design.makeTask");
      },
      { dark: true },
    ),
};
