/**
 * The software factory: a team of agents that plans, builds and tests this project while one
 * person directs. The Work, Plan and Design tabs, the Lead, Task and Team tool windows, setup,
 * limits, memory and skills. Every part reads the store (`store.ts`) and changes the factory
 * with `act` (`client.ts`); the record itself lives on the host (`crates/ide-factory`).
 */
import { txTemplate } from "@/platform/i18n";
import { isTauri } from "@/platform/ipc";
import { provideNoticeWords } from "@/workbench/contributions";
import { activateAzure } from "./azure/activate";
import { activateBoard } from "./board/activate";
import { activateBrowserView } from "./board/browserActivate";
import { activateDesign } from "./design/activate";
import { activateFollow } from "./follow/activate";
import { activateManage } from "./manage/activate";
import { startAgentsAtWork } from "./place/atWork";
import { startRepositoryFolders } from "./place/repositoryFolders";
import { startWorkPlaces } from "./place/workPlaces";
import { activateSetup } from "./setup/activate";
import { worded } from "./shared/hostWords";
import { plainNames } from "./shared/names";
import { startFactoryStore } from "./store";
import { activateTask } from "./task/activate";

/** In a plain browser `/?factory=<Screen>` opens a sample (`sample/scene.ts`). */
function startSample(): () => void {
  if (isTauri() || !new URLSearchParams(location.search).has("factory")) return () => {};
  let stop: (() => void) | null = null;
  let stopped = false;
  void import("./sample/scene").then(({ startScene }) => {
    if (!stopped) stop = startScene();
  });
  return () => {
    stopped = true;
    stop?.();
  };
}

/** A notice of the host in the person's language, with tasks by their names. Not all of them are the factory's. */
function noticeWords(text: string): string {
  const said = worded(text);
  return plainNames(said === text ? txTemplate(text) : said);
}

export function activate(): () => void {
  const disposers = [
    provideNoticeWords(noticeWords),
    startFactoryStore(),
    activateBoard(),
    activateBrowserView(),
    activateTask(),
    activateSetup(),
    activateManage(),
    activateDesign(),
    activateAzure(),
    activateFollow(),
    startWorkPlaces(),
    startRepositoryFolders(),
    startAgentsAtWork(),
    startSample(),
  ];
  return () => disposers.reverse().forEach((d) => d());
}
