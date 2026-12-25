/** Team and delegation of a factory that works in several repositories: how many work where, and on what. */
import { executeAction } from "@/platform/actions";
import type { FactorySnapshot } from "@/platform/ipc";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { useToolWindowLayout } from "@/workbench/toolwindows/store";
import { setNow } from "../../shared/format";
import type { RepositorySummary } from "../../shared/repositoryTypes";
import type { Scene, Scenes } from "../current";
import { factoryAnswers, ordersFactory } from "../factory";
import { sevenDays } from "../health";
import { ordersCleanup } from "../limits";
import { at, busy, member } from "../people";
import { KITCHEN, kitchenCard, REFUND, refundCard, repositories as repositoriesOfStory } from "../repos";

const NOW = "15:12";

/** The shared story, with a solution of its own to build in `payments`. */
const repositories = (): RepositorySummary[] =>
  repositoriesOfStory().map((r) =>
    r.id === "payments" ? { ...r, terms: { ...r.terms, build: "dotnet build payments.sln" } } : r,
  );

/** #44 waits, so that the third Builder is free for `payments`. */
function factory(): FactorySnapshot {
  const base = ordersFactory(sevenDays());
  const cards = base.cards.map((c) =>
    c.id === 44 ? { ...c, state: "planned" as const, people: [], line: "Starts when a Builder is free" } : c,
  );
  const members = base.members.map((m) =>
    m.name === "Builder-3" ? { ...m, ...busy(REFUND, "Changing the receipt", "14:57"), repository: "payments" } : m,
  );
  const tester = {
    ...member("tester", 2, busy(KITCHEN, "Looking at it on the real screen size", "15:00")),
    repository: "kitchen-screen",
  };
  const several = {
    ...base,
    cards: [...cards, refundCard({ people: ["Builder-3"], order: 3 }), kitchenCard({ order: 2 })],
    members: [...members, tester],
    repositories: repositories(),
  };
  return several;
}

function scene(editing = false, over: Partial<Scene> = { dark: true }): Scene {
  setNow(at(NOW));
  return {
    factory: factory(),
    health: sevenDays(),
    cleanup: ordersCleanup(),
    answers: factoryAnswers,
    ...over,
    open: async () => {
      setNow(at(NOW));
      useToolWindowLayout.setState((s) => ({ sizes: { ...s.sizes, right: 380 } }));
      await executeAction("factory.board.open");
      const { openSection, useSection } = await import("../../manage/state");
      await openSection("team");
      toolWindowService().hide(AGENTS_WINDOW);
      if (editing) useSection.setState({ editing: "team" });
    },
  };
}

export const reposTeamScenes: Scenes = {
  ReposTeam: () => scene(),
  ReposTeamLight: () => scene(false, { light: true }),
  ReposTeamEdit: () => scene(true),
  ReposTeamNarrow: () => scene(false, { dark: true, width: 900 }),
  ReposTeamEditNarrow: () => scene(true, { light: true, width: 900 }),
};
