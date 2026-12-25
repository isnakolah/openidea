/** Following beside one's own work: a file of the person's own, with the line under it and the look above the line. */
import { executeAction } from "@/platform/actions";
import type { TaskCard } from "@/platform/ipc";
import { AGENTS_WINDOW, editorService, toolWindowService } from "@/workbench/contributions";
import { follow, hold, setLook, useFollow } from "../../follow/store";
import { setNow } from "../../shared/format";
import { workScenes } from "../board";
import type { Scene, Scenes } from "../current";
import { tellNext, tellSteps } from "../follow";
import { at, member } from "../people";
import { inRoot, LATE_TREE, putFiles } from "../task-files";

const NOW = "15:06";
const LATE = 52;
const MINE = "src/Shops/Shop.cs";

const shop = `namespace Orders.Shops;

/// <summary>A shop, and when it takes orders.</summary>
public sealed record Shop
{
    public required string Id { get; init; }
    public required string Name { get; init; }

    public TimeOnly OpensAt { get; init; } = new(11, 0);
    public TimeOnly ClosesAt { get; init; } = new(22, 0);

    /// <summary>The owner closed the shop for today.</summary>
    public bool IsAway { get; init; }

    public bool IsOpenAt(TimeOnly time) =>
        !IsAway && time >= OpensAt && time < ClosesAt;
}
`;

const builder = member("builder", 5, {
  task: LATE,
  state: "working",
  activity: "Edits OrderService.cs",
  sinceMs: at("14:21"),
  worktree: LATE_TREE,
  branch: "fix/CRT-733-refuse-late-orders",
});

/** #52 while its Builder is on it. */
const inWork = (card: TaskCard): TaskCard => ({
  ...card,
  state: "building",
  waitsIn: null,
  line: "Edits OrderService.cs",
  people: [builder.name],
  candidate: null,
  checksPassed: 0,
  pullRequest: null,
  update: null,
});

/** The board of the design, with #52 still being built. */
function atWork(): Pick<Scene, "factory" | "tasks"> {
  const { factory, tasks } = workScenes.Main!();
  const late = tasks![LATE]!;
  return {
    factory: {
      ...factory!,
      cards: factory!.cards.map((c) => (c.id === LATE ? inWork(c) : c)),
      members: [...factory!.members, builder],
      decisions: factory!.decisions.filter((d) => d.task !== LATE),
    },
    tasks: { ...tasks, [LATE]: { ...late, card: inWork(late.card), people: [builder], decisions: [] } },
  };
}

const until = async (is: () => boolean) => {
  for (let i = 0; i < 100 && !is(); i++)
    // oxlint-disable-next-line no-await-in-loop -- waits for the sample's own answer
    await new Promise((done) => setTimeout(done, 20));
};

/** The person saw three steps and went back to their file; two more came since. */
function scene(theme: Pick<Scene, "dark" | "light">, look: boolean): Scene {
  return {
    ...atWork(),
    ...theme,
    open: async () => {
      setNow(at(NOW));
      putFiles({ [MINE]: shop });
      tellSteps({ [LATE]: 3 });
      await executeAction("factory.board.open");
      await editorService().openFile(inRoot(MINE), { focus: true, selection: { line: 13, col: 4 } });
      toolWindowService().hide(AGENTS_WINDOW);
      follow({ type: "task", task: LATE });
      await until(() => useFollow.getState().shown !== null);
      hold();
      tellNext(LATE);
      tellNext(LATE);
      setLook(look);
    },
  };
}

export const followBesideScenes: Scenes = {
  FollowBeside: () => scene({ dark: true }, true),
  FollowBesideLight: () => scene({ light: true }, true),
  FollowModel: () => scene({ dark: true }, false),
};
