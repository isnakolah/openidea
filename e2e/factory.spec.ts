/** Software Factory: every screen opens on its sample, and the owner's main steps work from the keyboard. */
import type { Page } from "@playwright/test";
import { agentList, expect, test } from "./fixtures";

const SCREENS = {
  board:
    "Main LightBoard BoardDone BoardUpdates Empty Loading NoMatch Paused Board BoardDark BoardEmpty BoardLong FirstBoard Briefing PlanTalk Morning TeamView Routing LeadOffline ModelMissing ModelMissingLight Decisions3 SessionCard Outside TurnedOff Closed Statuses StatusesLight",
  lead: "LeadBehind LeadBehindLight LeadReading LeadReadingLight LeadStep LeadStepLight LeadStreaming LeadStreamingLight LeadNoModel LeadNoModelLight LeadStandIn LeadStandInLight LeadFailed LeadFailedLight LeadPaused LeadPausedLight LeadLong LeadLongLight LeadNarrow LeadNarrowLight",
  browser: "BrowserLight BrowserEmptyLight",
  task: "TaskPlanned TaskBuilding TaskFailed Task TaskTyping TaskTesting TaskReturn TaskScope TaskGrant TaskPassed TaskHistory TaskDone Permission Stuck Merge TicketHanded TaskUnavailable TaskInterrupted TaskDark Handoffs Decision GrantDenied OwnerException Links",
  setup:
    "Welcome NewProjectEmpty NewProjectEmptyLight NewProjectFilled NewProjectFilledLight NewProjectLongPath NewProjectTaken NewProjectWorking NewProjectWorkingLight NewProjectFailed NewProjectFailedLight NewProjectNotOpened NewProjectNotStarted NewProjectTemplate NewProjectTemplateLight NewProjectClone NewProjectCloneLight NewProjectRemote NewProjectRemoteLight NewFactory NewFactoryLight Activation ActivationModels QuipuLinked",
  manage:
    "Sources MissingRunner Cli Resources Limits LimitsFull Usage Memory ManualEdits Restore Resume Reconnect Retro GoalMet GrantLedger Delegation SkillsView SkillUpdate KindsTwo",
  activity:
    "ActivityFailedLight ActivityPermissionLight ActivityHandoverLight CommentsDark CommentsReplyLight CommentsSentDark CommentsWriteLight CommentsResolvedLight CommentsLongLight StandupTask StandupWriting StandupLongName",
  design:
    "DesignStart DesignBook DesignBookDark DesignChange DesignChangeDark DesignChoose DesignChooseDark Design DesignLight DesignChosen DesignChosenLight DesignBuilt DesignBuiltDark DesignDiffers DesignDiffersDark DesignBuiltShelf DesignNext DesignConflict DesignUnreadable DesignMakeTask",
  canvas:
    "CanvasWholeUsual CanvasWholeOnTheWay CanvasWholeNextBand CanvasWholeFar CanvasWholeLoading CanvasWholeEmpty CanvasWholeNarrow CanvasLarge CanvasNearProposal CanvasNearOptions CanvasNearSelected CanvasNearAsBuilt CanvasNearWhatChanged CanvasNearWhatChangedLong CanvasNearEarlier CanvasNearNoEarlier CanvasNearOpened CanvasNearKeyboard CanvasNearCannotBeDrawn CanvasNearLongNames CanvasKindsUsual CanvasFindUsual CanvasFindThere CanvasFollowUsual CanvasInStoryUsual CanvasInStoryMoved CanvasInStoryActivity CanvasInStoryBuiltSince CanvasInStoryGone CanvasInChatUsual CanvasAtApprovalUsual",
  game: "CoinBoard CoinTask CoinReturn CoinPin CoinRound CoinRestore",
  onePage:
    "TaskReword TaskChat TaskChatWriting TaskChatAnswer TaskChatJira TaskTicket TaskTable TaskComment TaskHistoryJira TaskDecisions TaskDecisionsLight TaskLight TaskNarrow TaskNarrowDetails TaskFailedNarrow TaskAnswered TaskAnsweredLight TicketNarrow TicketUnfollowed TicketUnfollowedLight TicketNew TicketFollowed TicketWork TicketWorkLight FactoryBoard Notice NoticeWarn NoticeError NoticeLight NoticeNarrow",
  commit:
    "CommitAsk CommitClean CommitLeft CommitLeftLight CommitOwn CommitOwnPlan CommitRules CommitSecret CommitTask CommitTeam CommitWork",
  motion: "MotionAsk MotionChat MotionAttach MotionStory MotionBoard MotionHand MotionTicket MotionLead",
  factory:
    "Health Factory FactoryOpen FactoryLight FactoryApplied FactoryRules FactoryRulesLight FactoryManyRules FactoryAsk FactoryProposal FactoryProposalLight FactoryNewRule FactoryNarrow FactoryNarrowLight FactoryRulesNarrow FactoryLookBack FactoryLookBackDeclined FactoryUnsaved FactoryUnsavedNarrow FactoryReword FactoryLimits FactoryLimitsNarrow FactoryLimitsEdit FactoryLimitsLight FactoryFull FactoryFullNarrow FactoryTeam FactoryTeamEdit FactoryTeamNarrow FactoryTeamEditNarrow FactoryModels FactoryModelsLight FactoryModelOther FactoryModelsUnknown FactoryModelsUnknownNarrow FactoryAccess FactoryAccessNarrow FactorySourcesNarrow FactorySourcesNarrowLight FactoryCleanUp FactoryUpgraded CommitHealth MotionHealth MotionHealthAsk",
  run: "RunBoard RunTask RunTaskLight RunPlaces RunNarrow RunOpen RunOpenLight RunTaken RunWaits RunExit RunExitLight RunFailed RunPaused RunPausedLight RunTwice RunElsewhere RunElsewhereLight RunElsewhereNarrow BuildRunning BuildFailed BuildFailedLight MotionRun",
  setupPage:
    "SetupFind SetupSettings SetupStart SetupReading SetupReady SetupReadyLight SetupMerge SetupMergeLight SetupNoTeam SetupNewIdea SetupCard SetupStarted SetupStartedTwo SetupStartedTwoLight PageFailed PageFailedLight SetupUndoLight SetupNoGit SetupPlanNoGit SetupRemote SetupTool SetupFailing SetupNothing SetupNarrow",
  follow:
    "FollowTeam FollowTeamLight FollowEdit FollowEditLight FollowRun FollowTests FollowBehind FollowCommitter FollowTester FollowTesterDark FollowReviewer FollowAsks FollowHeld FollowAway FollowWaits FollowFailed FollowNobody FollowNarrow FollowBeside FollowBesideLight FollowModel FollowStart FollowStartLight FollowStartTask FollowStartTaskLight",
  repos:
    "ReposBoard ReposBoardDark ReposPlace ReposPlaceLight ReposNew ReposNewLight ReposNewNarrow ReposNewUntried ReposNewNowhere ReposNewTrying ReposNewTryingLight ReposNewFailed ReposNewFailedLight ReposTeam ReposTeamLight ReposTeamEdit ReposTeamNarrow ReposTeamEditNarrow ReposFirst ReposFirstLight ReposReading ReposReadingLight ReposList ReposListLight ReposChanged ReposChangedDark ReposAlone ReposAloneLight ReposNarrow ReposNarrowLight ReposUpgrade ReposUpgradeDark ReposModel ReposModelLight ReposModelNarrow ReposOne ReposOneLight ReposOneNarrow ReposOneHome ReposOneFar ReposEvidence ReposEvidenceLight ReposEvidenceNarrow ReposEvidenceHalf ReposEvidenceNoAccess ReposEvidenceMoved ReposLearned ReposLearnedLight ReposWrong ReposWrongLight ReposWrongNarrow ReposWrongUncounted",
  brief:
    "BriefClear BriefClearDark BriefWaits BriefWaitsLight BriefUnread BriefUnreadDark BriefNarrow BriefReading BriefFailed BriefApproved BriefCard BriefCardLight BriefSubTasks BriefSubTasksLight BriefParent BriefParentLight",
  stories: "StoryCard StoryBig StoryPickedUp StoryPage StoryPageBig",
};

async function open(page: Page, screen: string) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${screen}: ${e.stack ?? e.message}`));
  await page.goto(`/?factory=${screen}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

for (const [area, screens] of Object.entries(SCREENS))
  for (const screen of screens.split(" "))
    test(`${area}: ${screen} opens`, async ({ page }) => (await open(page, screen))());

test("a small window scrolls the board sideways, each column whole", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  const done = await open(page, "BoardSmall");
  const lanes = page.locator("[data-lane]");
  await expect(lanes).toHaveCount(4);
  for (const lane of await lanes.all()) {
    await lane.scrollIntoViewIfNeeded();
    await expect(lane).toBeInViewport({ ratio: 0.99 });
  }
  done();
});

test("a board that lands by pull request keeps its five columns on one row", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  const done = await open(page, "PullRequests");
  const lanes = page.locator("[data-lane]");
  await expect(lanes).toHaveCount(5);
  const tops = await lanes.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  done();
});

test("Jira tickets stand in their columns, apart from the team's work, until they are handed over", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  const done = await open(page, "JiraTickets");
  const ticket = (key: string) => page.locator("[data-card]", { hasText: key });
  await expect(page.locator("[data-lane=planned] [data-mirror]")).toHaveCount(1);
  await expect(page.locator("[data-lane=review] [data-mirror]")).toHaveCount(2);
  await expect(page.locator("[data-lane=testing] [data-mirror]")).toHaveCount(1);
  await expect(ticket("ORD-819").getByText("Watching")).toBeVisible();
  // The team's own planned work comes first.
  const planned = await page
    .locator("[data-lane=planned] [data-card]")
    .evaluateAll((els) => els.map((el) => el.hasAttribute("data-mirror")));
  expect(planned.at(-1)).toBe(true);
  expect(planned.indexOf(true)).toBe(planned.length - 1);
  await ticket("ORD-692").click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Hand to Team" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Open ORD-692 in Jira" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Priority" })).toHaveCount(0);
  done();
});

test("a long message to the Lead keeps Send in a low window, and covers nothing that was said", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 640 });
  const done = await open(page, "LeadLong");
  const lead = page.locator("[data-toolwindow=agents]");
  await expect(lead.getByRole("textbox", { name: "Message", exact: true })).toContainText("Before the evening");
  for (const name of ["Send", "Add Context"])
    await expect(lead.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
  const said = (await lead.getByRole("log").first().boundingBox())!;
  const asks = (await lead.locator("[data-lead-dock]").boundingBox())!;
  expect(said.height).toBeGreaterThan(40);
  expect(said.y + said.height).toBeLessThanOrEqual(asks.y + 1);
  done();
});

test("the Lead's window is never narrower than it reads", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  const done = await open(page, "LeadNarrow");
  const lead = page.locator("[data-toolwindow=agents]");
  await expect(lead).toBeVisible();
  const frame = (await lead.boundingBox())!;
  expect(frame.width).toBeGreaterThanOrEqual(276);
  for (const answer of await lead.locator("[data-answer]").all()) {
    const at = (await answer.boundingBox())!;
    expect(at.x + at.width).toBeLessThan(frame.x + frame.width);
  }
  done();
});

/** The conversation in the Agents window. */
const conversation = (page: Page, title: string) => page.getByRole("region", { name: title, exact: true });

test("back to the board, and a card opens its task from the keyboard", async ({ page }) => {
  const done = await open(page, "TaskTesting");
  await page.keyboard.press("Meta+[");
  const card = page.locator("[data-lane=testing]").getByRole("button", { name: "Finish mobile checkout", exact: true });
  await expect(card).toBeVisible();
  await expect(conversation(page, "Lead")).toBeVisible();
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(card).toBeHidden();
  await expect(page.getByRole("heading", { name: "Finish mobile checkout", exact: true })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Acceptance criteria" }).getByText("4 of 6 pass, 1 failed"),
  ).toBeVisible();
  // The one conversation stays, and the list behind its title has the task picked.
  await expect(conversation(page, "Lead")).toBeVisible();
  await page.locator("[data-toolwindow=agents]").getByRole("button", { name: /^Lead/ }).click();
  await expect(agentList(page).getByRole("treeitem", { name: /#42/ })).toHaveAttribute("aria-selected", "true");
  done();
});

test("a decision is answered from the keyboard and the message box is next", async ({ page }) => {
  const done = await open(page, "Decision");
  // The sample settles the board's copy of a question only; the task's own goes here.
  await page.evaluate(async () => {
    const path = "/src/features/factory/sample/scene.ts";
    const { currentScene } = await import(path);
    const { tasks } = currentScene();
    tasks[50] = { ...tasks[50], decisions: [] };
  });
  const question = conversation(page, "Lead").getByRole("group", { name: "Should I check the card earlier?" });
  await question.getByRole("button", { name: "Yes, Check It Earlier" }).press("Enter");
  await expect(question).toHaveCount(0);
  await expect(conversation(page, "Lead").getByRole("textbox", { name: "Message", exact: true })).toBeFocused();
  done();
});

test("a design is chosen between A and B", async ({ page }) => {
  const done = await open(page, "DesignChoose");
  const choose = page.getByRole("toolbar", { name: "This design" }).getByRole("button", { name: "Choose A" });
  await choose.press("Enter");
  await expect(choose).toHaveCount(0);
  done();
});

test("a project another tool runs says what a move would bring and changes nothing", async ({ page }) => {
  await page.goto("/?factory=QuipuLinked");
  await expect(page.locator("html")).toHaveAttribute("data-factory-scene", "open");
  await expect(page.getByText("2 cards are not settled")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sync Now" })).toBeVisible();
  await page.getByRole("button", { name: "Plan a Move…" }).click();
  const plan = page.getByRole("dialog", { name: "Plan a Move" });
  await expect(plan.getByText("Print labels in batches")).toBeVisible();
  await expect(plan.getByText("Finish these there first")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(plan).toBeHidden();
  await expect(page.getByRole("button", { name: "Plan a Move…" })).toBeFocused();
});
