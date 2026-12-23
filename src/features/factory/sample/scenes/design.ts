import { executeAction } from "@/platform/actions";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { setNow } from "../../shared/format";
import { setNarrow } from "../../design/state";
import { useWorkDesign } from "../../design/work";
import type { Scene, Scenes } from "../current";
import { designTexts, firstDesign, tableDesign } from "../design";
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
  await design({ page: "p-staff" });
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
    design: tableDesign({ present: [{ member: "Designer", page: "p-staff", frame: "gone", x: 0, y: 0 }] }),
    ...over,
  });

const openShop = async (stage: ShopStage) => {
  await executeAction("factory.design.decide", { page: "p-closed" });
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
  DesignBookSmall: () => scene("14:00", openBook),
  DesignChangeSmall: () => scene("14:00", openChange),
  DesignChooseSmall: () => choosing(),
  Design: () => working("15:06", "options", { dark: true }),
  DesignChosen: () => working("15:14", "chosen", { dark: true }),
  DesignBuilt: () => working("22:34", "built"),
  DesignDiffers: () => working("22:34", "differs"),
  DesignLight: () => working("15:06", "options"),
  DesignChosenLight: () => working("15:14", "chosen"),
  DesignBuiltDark: () => working("22:34", "built", { dark: true }),
  DesignDiffersDark: () => working("22:34", "differs", { dark: true }),
};
