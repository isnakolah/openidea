/** Shortcuts and menus name an action by its id, and the person's own keys are stored with it. */
import { expect, it } from "vitest";
import { useActions } from "@/platform/actions";
import { activate as activateFactory } from "./factory";
import { activate as activateRun } from "./run";

/** Every action of the version with factory records of format 1 (18f25e47b), without the feature's name. */
const FACTORY = `
  activity.earlier activity.filter board.done board.newTask board.open browser.back
  browser.forward browser.handBack browser.inspect browser.open browser.openInBrowser
  browser.openOutside browser.reload browser.size browser.start browser.takeOver
  changes.askAboutLine changes.toggleComments changes.toggleCoverage changes.toggleResolved
  checks.debug checks.debugHere checks.rerun checks.rerunFailed design.actualSize design.add
  design.comments design.decide design.fit design.open design.toggleList design.zoomIn
  design.zoomOut flows.arrive flows.console flows.show health.open lead.open limits.open
  manage.cleanUp manage.delegation manage.edit manage.ledger manage.memory manage.open
  manage.restore message outside.read pause plan.open plan.retro resume review.start
  setup.enable setup.later setup.new setup.open setup.runner setup.started standup.copy
  standup.copyMarkdown standup.open standup.refresh task.arrive task.back task.changes
  task.checks task.decision task.focusMessage task.history task.links task.merge task.moveTicket
  task.open task.proof task.restart task.showMessage task.worktree team.open ticket.handOver
  ticket.open updates.seen updates.show usage.copyTrace usage.open usage.servers usage.trace
`;
const RUN = `
  agentStart androidChooseVariant androidColdBootAvd androidLaunchAvd androidPairWifi
  androidSdkSettings androidSelectVariant androidStopEmulator attachUnity chooseConfig
  chooseDebugConfig closeAllTabs closeOtherTabs closeTab cmakeChooseProfile cmakeInstall
  cmakeReload cmakeResetCache cmakeSelectProfile cmakeSettings collapseAllTests createConfig
  debug debugConfig debugContext dotnetCounters dotnetHeapSnapshot dumpThreads editConfigs
  expandAllTests exportTestResults flutterAttach flutterChooseDevice flutterHotReload
  flutterHotRestart flutterRestartDaemon flutterSelectDevice followStep importJetbrains
  importVscodeLaunch mcpRerunFailedPlan mcpStart mcpTestResults modifyContext openDotnetCounters
  openDotnetHeapSnapshot openThreadDump pinTab pluginStart pluginStop pluginUpsert reloadConfigs
  rerun rerunFailed run runAndOpen runConfig runContext sampleOutput services.addType
  services.groupConfigurations services.hideConfig services.ungroup setOpensIn startInBackground
  stop stopAgentCommand stopProcess switchLaunchProfile toggleNavigateWithSingleClick
  toggleSelectFirstFailedTest toggleTestDurations toggleTrackRunningTest updateApplication
  updateClasses withExecutor
`;

/**
 * Gone on purpose, both without a key: the first closed a tab that is gone and was hidden, the second opened
 * the choice of another machine, which never did anything.
 */
const GONE = ["factory.setup.background", "factory.setup.host"];

const ids = (feature: string, names: string) =>
  names
    .trim()
    .split(/\s+/)
    .map((name) => `${feature}.${name}`);

it("still registers every action of the earlier version under its id", () => {
  const stop = [activateFactory(), activateRun()];
  const { actions } = useActions.getState();
  const earlier = [...ids("factory", FACTORY), ...ids("run", RUN)];
  const missing = earlier.filter((id) => !actions.has(id));
  const back = GONE.filter((id) => actions.has(id));
  stop.forEach((dispose) => dispose());
  expect(earlier.length).toBeGreaterThan(150);
  expect({ missing, back }).toEqual({ missing: [], back: [] });
});
