# Design page: what the backend gives

What the frontend can write against before `src/bindings.ts` is generated. Rules: `SPEC.md`.
Types are as the bindings will show them. A field with `?` may be missing in saved data; from the running
backend it is always there, as a value or `null`.

## Commands

| Rust | TypeScript | Without a factory |
| --- | --- | --- |
| `factory_design_story` | `commands.factoryDesignStory(group: string, story: string)` → `null` | works: writes `book.json` |
| `factory_design_choose` | `commands.factoryDesignChoose(page: string, option: string, note: string \| null)` → `null` | works: writes the page's `page.json`, its note as a comment, and the entries the options draw |
| `factory_design_approve` | `commands.factoryDesignApprove(request: DesignApproveRequest)` → `DesignApproved` | works: the approval is kept |
| `factory_design_take_back` | `commands.factoryDesignTakeBack(approval: string)` → `DesignTakenBack` | works: always, until the factory starts |

All four are for the person and refuse with a message to show as it is. `factory_design` (`DesignRead`) is
unchanged as a command; its book has the new fields below, also without a factory.

- **Story**: an empty `story` removes it. The board's stories keep the sentence they were made with.
- **Choose**: with a factory the same as the action `designChoose`. Choosing again changes it. A factory that
  starts later reads the choice from the files.
- **Approve**: one change, all or nothing. A repeat with the same `request.id` answers the same and makes nothing.
- **Take back**: `approval` is `page.approval.id`. It takes back the whole story. Refused with "Work has begun on #52."
- The action `designMakeTask` stays. It now makes a story of that one design, so it is the same as approving
  `{ groups: [], pages: [page] }`. New code uses `factoryDesignApprove`.
- The action `designGroups` keeps the `story` and `parts` of a group that is sent without them. Change the
  story only with `factoryDesignStory`.

```ts
export type DesignApproveRequest = { id: string, approve: DesignApprove };

export type DesignApprove = {
	/** Features, by group id. */
	groups?: string[],
	/** Designs, by page id. Those of a feature named in `groups` narrow it to them. */
	pages?: string[],
	/** One story for each design. */
	each?: boolean,
	/** Unticked: not in this story. */
	leaveOut?: string[],
	/** `null`: medium up to 3 frames, else large. Not used when there are sub-tasks. */
	size?: TaskSize | null,
	/** Also when another copy of the project has a task for it. */
	again?: boolean,
};

export type DesignApproved = {
	/** In list order. */
	stories: DesignApprovedStory[],
	/** Could not be approved. Without those in `leaveOut`. */
	leftOut: DesignLeftOut[],
	/** There is no factory yet: the stories come when it starts. */
	kept: boolean,
};
export type DesignApprovedStory = {
	/** For `factoryDesignTakeBack`. */
	approval: string,
	title: string,
	/** `null` while it is kept. */
	number: number | null,
	designs: string[],
};
export type DesignLeftOut = { page: string, title: string, why: DesignLeftOutWhy, number: number | null };
export type DesignLeftOutWhy = "unreadable" | "choice" | "noDrawing" | "approved" | "built" | "elsewhere";

/** What to send, with a new request id, for Approve Again. */
export type DesignTakenBack = { again: DesignApprove };
```

How the stories are made:

| Asked | Stories |
| --- | --- |
| `groups: ["pay"]` | one, titled by the feature |
| `groups: ["pay"], pages: ["tip"]` | one, titled by the feature, with that design only |
| `pages: ["tip"]` | one, titled by the design |
| `pages: ["tip", "split"]` of one feature | one, titled by the feature |
| `pages` of several features | one for each feature, in list order |
| `pages` without a group ("Other") | one for each design |
| `each: true` | one for each design, in list order |

More than 12 designs covered and at least two parts: one story with a sub-task per part. Nothing left to
approve: refused with the first reason. Nothing ticked: "Tick at least one design."

## The book

```ts
export type DesignGroup = {
	id: string,
	title: string,
	/** Who wants this and why, in one sentence. */
	story?: string | null,
	/** Its parts, in order: the row titles of the feature's canvas. */
	parts?: DesignRow[],
};

export type DesignPage = {
	// …as today, and:
	/** Id of a part of its group. */
	part?: string | null,
	/** Computed. Set from the approval until the page leaves Coming Next or it is taken back. */
	approval?: DesignApproval | null,
	/** Computed: differences left open by the last comparison. 0 once accepted, or when nothing was compared. */
	differences?: number,
};

export type DesignApproval = {
	/** For `factoryDesignTakeBack`. */
	id: string,
	/** The story on the board; `null` while the approval is kept. */
	story: number | null,
	/** There is no factory yet. */
	kept: boolean,
	/** "You" or a member's name. `null` for a task of an earlier version. */
	by: string | null,
	atMs: number | null,
	/** The Builder's member name, and when. */
	pickedUp: DesignPickedUp | null,
	canTakeBack: boolean,
};
export type DesignPickedUp = { by: string, atMs: number };

// DesignPageChange, new: an empty text takes it out of its part. Another group does so too.
//	part?: string | null
```

- `page.standing` has the values of today. Approved is `"task"`, also when kept: then `page.task` is `null` and
  `page.approval.kept` is `true`. `"task"` with neither an approval nor a number is a task of another copy.
- `page.task.number` is the task that builds the design: the story, or in a big one its sub-task.
  `page.approval.story` is always the story: show and open that one.
- A task made by an earlier version has an approval too, with `by` and `atMs` `null`.

## The board

```ts
export type TaskKind = "story";

export type TaskCard = {
	// …as today, and:
	/** Also for a tracker's ticket whose type is a story. */
	kind?: TaskKind | null,
	/** The designs it builds; of a story with sub-tasks those of all of them. */
	designs?: CardDesigns | null,
};
export type CardDesigns = {
	/** Look as drawn: their acceptance line passed. */
	built: number,
	total: number,
	/** Title of the one that is being built. */
	now: string | null,
};

export type TaskDetail = {
	// …as today, and:
	/** Of a story, and of each of its sub-tasks. */
	story?: TaskStory | null,
};
export type TaskStory = {
	/** As it was when it was approved. `null` for "Other". */
	feature: StoryFeature | null,
	approvedBy: string,
	approvedAtMs: number,
	/** Of a sub-task only its own. */
	designs: StoryDesign[],
};
export type StoryFeature = { id: string, title: string };
export type StoryDesign = {
	page: string,
	/** As it was when it was approved. */
	title: string,
	/** Screens to build. */
	screens: number,
	/** The task that builds it: the story or a sub-task. */
	task: number,
	/** `TaskCheck.id` of its acceptance line in that task. */
	check: string | null,
	/** Where that line stands. */
	state: CheckState,
	/** `page/frame/state` to show; `null` when it has left Coming Next. */
	picture: string | null,
	differences: number,
};
```

- The goal is `TaskDetail.goal`: the sentence, or "Build “Pay and tip” as drawn." without one.
- Each design has one line in `TaskDetail.checks`, "“Tip at checkout” looks as drawn", in the task that builds it.
- Sub-tasks: `TaskDetail.parts`, and `parts`, `partOf` and `after` of the cards, as today. A story with sub-tasks
  has no checks of its own. A sub-task has no `kind`.
- "Building Tip at checkout" is `designs.now`; the Builder is in `people`, as today.

## Events

No new event. Every change is announced as `factoryChanged`, as today. Without a factory it comes with
`revision: 0` and no tasks: read the design again.

## Kept approvals

They are in a file of their own in the project's factory data folder: not in `setup.json`, and not in the
book, so another checkout makes no second story. When the factory starts, each becomes its story once, in
list order. The approval keeps its `id`.

## Agents and the command line

`openidea design page <id> --story "…" --part "…"` and the agents' `design_page` (`story`, `part`) write the
sentence of the page's group and the page's part, by its title; a new part is added at the end.
