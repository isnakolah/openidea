/**
 * Sample factories for a plain browser, one per screen of the design: `/?factory=Board` shows
 * the workbench as the design's Board screen does. Each area adds its screens to `scenes`.
 */
import { isTauri } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { provideSessionNow, toolWindowService } from "@/workbench/contributions";
import { workScenes } from "./board";
import { checksScenes } from "./checks";
import { currentScene, setScene, type Scene, type Scenes } from "./current";
import { tableDesign } from "./design";
import { healthScenes } from "./health";
import { besideLead } from "./lead";
import { activityScenes } from "./scenes/activity";
import { boardScenes } from "./scenes/board";
import { briefScenes } from "./scenes/brief";
import { browserScenes } from "./scenes/browser";
import { BESIDE_LEAD, canvasScenes, canvasTalks } from "./scenes/canvas";
import { changesScenes } from "./scenes/changes";
import { coinScenes } from "./scenes/coin";
import { commitScenes } from "./scenes/commit";
import { designScenes } from "./scenes/design";
import { factoryScenes } from "./scenes/factory";
import { followScenes } from "./scenes/follow";
import { followBesideScenes } from "./scenes/followBeside";
import { followStartScenes } from "./scenes/followStart";
import { leadScenes } from "./scenes/lead";
import { manageScenes } from "./scenes/manage";
import { motionScenes } from "./scenes/motion";
import { onePageScenes } from "./scenes/onePage";
import { partsScenes } from "./scenes/parts";
import { quickScenes } from "./scenes/quick";
import { reposOneScenes } from "./scenes/reposOne";
import { reposPageScenes } from "./scenes/reposPage";
import { reposTaskScenes } from "./scenes/reposTask";
import { reposTeamScenes } from "./scenes/reposTeam";
import { reposWorkScenes } from "./scenes/reposWork";
import { reviewScenes } from "./scenes/review";
import { runScenes } from "./scenes/run";
import { setupScenes } from "./scenes/setup";
import { setupPageScenes } from "./scenes/setupPage";
import { standupScenes } from "./scenes/standup";
import { storiesScenes } from "./scenes/stories";
import { taskScenes } from "./scenes/task";
import { taskPageScenes } from "./scenes/taskPage";
import { workflowScenes } from "./scenes/workflow";
import { wrongRepositoryScenes } from "./scenes/wrongRepository";
import { firstTalk } from "./talk";
import { usageScenes, usedFlowScenes } from "./usage";
import { ticketScenes } from "./ticket";

/** By area. A name stands once in all of them: a later one of the same name would hide the first. */
export const sceneGroups: readonly Scenes[] = [
  boardScenes,
  besideLead(workScenes, ["Main", "LightBoard", "BoardDone", "BoardUpdates", "NoMatch"]),
  besideLead(browserScenes, ["Browser", "BrowserLight", "BrowserEmpty", "BrowserEmptyLight"]),
  taskScenes,
  besideLead(taskPageScenes, Object.keys(taskPageScenes)),
  besideLead(changesScenes, Object.keys(changesScenes)),
  besideLead(checksScenes, Object.keys(checksScenes)),
  besideLead(usedFlowScenes, Object.keys(usedFlowScenes)),
  besideLead(usageScenes, Object.keys(usageScenes)),
  besideLead(ticketScenes, Object.keys(ticketScenes), { TicketOffline: firstTalk }),
  leadScenes,
  besideLead(standupScenes, Object.keys(standupScenes)),
  besideLead(reviewScenes, Object.keys(reviewScenes)),
  besideLead(activityScenes, Object.keys(activityScenes)),
  setupScenes,
  manageScenes,
  besideLead(healthScenes, Object.keys(healthScenes)),
  besideLead(designScenes, ["Design", "DesignChosen", "DesignLight", "DesignChosenLight"]),
  besideLead(canvasScenes, BESIDE_LEAD, canvasTalks),
  coinScenes,
  onePageScenes,
  commitScenes,
  motionScenes,
  factoryScenes,
  setupPageScenes,
  runScenes,
  followScenes,
  followBesideScenes,
  followStartScenes,
  reposWorkScenes,
  reposTaskScenes,
  reposTeamScenes,
  reposPageScenes,
  reposOneScenes,
  briefScenes,
  partsScenes,
  wrongRepositoryScenes,
  besideLead(storiesScenes, Object.keys(storiesScenes)),
  quickScenes,
  workflowScenes,
];

const scenes: Scenes = Object.assign({}, ...sceneGroups);

export { currentScene, setScene, type Scene } from "./current";

/** A project with a factory has a design book: what the Lead says leads to designs in it. */
function withBook(scene: Scene | null): Scene | null {
  if (scene?.factory) scene.design ??= tableDesign();
  return scene;
}

const asked = isTauri() ? null : new URLSearchParams(location.search).get("factory");
if (asked) setScene(withBook(scenes[asked]?.() ?? null));

export function startScene(): () => void {
  const scene = currentScene();
  if (!scene) return () => {};
  const { leadNow } = scene;
  const stopWatch = leadNow
    ? provideSessionNow({ read: () => leadNow, subscribe: () => () => {}, need: () => {} })
    : () => {};
  // The project tree and the restored tabs come first; the scene opens over them.
  const timer = setTimeout(async () => {
    if (scene.dark || scene.light) document.documentElement.dataset.theme = scene.dark ? "dark" : "light";
    // The window is called as the project of the scene.
    const { project } = useProject.getState();
    if (project && scene.factory) useProject.setState({ project: { ...project, name: scene.factory.title } });
    // The design's screens show the factory alone, without the project tree beside it.
    toolWindowService().hide("project");
    await scene.open?.();
    // Says to whoever takes a picture that the screen is up.
    document.documentElement.dataset.factoryScene = "open";
  }, 600);
  return () => {
    clearTimeout(timer);
    stopWatch();
  };
}
