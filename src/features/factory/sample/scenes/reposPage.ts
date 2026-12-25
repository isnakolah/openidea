/** Work › Factory › Repositories: the first time, while it reads, the list, what changed, and home alone. */
import type { FactorySnapshot } from "@/platform/ipc";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { executeAction } from "@/platform/actions";
import { setNow } from "../../shared/format";
import type { Network } from "../../shared/networkTypes";
import { HOME } from "../../shared/repositoryTypes";
import type { Scene, Scenes } from "../current";
import { factoryAnswers, ordersFactory } from "../factory";
import { sevenDays } from "../health";
import {
  aloneNetwork,
  changes,
  foundNetwork,
  readingNetwork,
  storyNetwork,
  withNetwork,
  type WithKnowledge,
} from "../network";
import { at } from "../people";
import { repositories } from "../repos";
import { repository } from "../repositories";

const NOW = "15:12";

/** The repositories of the network, with what the team may do in each. */
function factoryWith(network: Network, notice?: string): FactorySnapshot {
  const inStory = repositories();
  const several = network.repositories
    .filter((r) => r.depth === "full" && r.state !== "noAccess")
    .map(({ id }) => {
      const known = inStory.find((r) => r.id === id);
      if (id === HOME || id === "payments" || id === "kitchen-screen") return known!;
      const folder = id === "shared-contracts" ? {} : { root: null, worktrees: null };
      return repository(id, { ...known, ...folder, work: "readOnly", buildersNow: 0, testersNow: 0 });
    });
  const factory = { ...ordersFactory(sevenDays()), ...(several.length > 1 && { repositories: several }) };
  return withNetwork(factory, network, notice);
}

type Look = Pick<Scene, "dark" | "light" | "width">;
const DARK: Look = { dark: true };
const LIGHT: Look = { light: true };

function scene(network: Network, look: Look, over: { notice?: string; board?: boolean } = {}): Scene {
  setNow(at(NOW));
  const made: Scene & WithKnowledge = {
    factory: factoryWith(network, over.notice),
    health: sevenDays(),
    answers: factoryAnswers,
    network,
    ...look,
    open: async () => {
      setNow(at(NOW));
      await executeAction("factory.board.open");
      toolWindowService().hide(AGENTS_WINDOW);
      if (over.board) return;
      const { openSection } = await import("../../manage/state");
      await openSection("repos");
    },
  };
  return made;
}

const both = (name: string, first: Look, make: (look: Look) => Scene): Scenes => ({
  [name]: () => make(first),
  [`${name}${first.dark ? "Light" : "Dark"}`]: () => make(first.dark ? LIGHT : DARK),
});

export const reposPageScenes: Scenes = {
  ...both("ReposFirst", DARK, (look) => scene(foundNetwork(), look)),
  ...both("ReposReading", DARK, (look) => scene(readingNetwork(), look)),
  ...both("ReposList", DARK, (look) => scene(storyNetwork(), look)),
  ...both("ReposChanged", LIGHT, (look) => scene(storyNetwork({ changes: changes() }), look)),
  ...both("ReposAlone", DARK, (look) => scene(aloneNetwork("orders"), look)),
  ReposNarrow: () => scene(storyNetwork({ changes: changes() }), { dark: true, width: 900 }),
  ReposNarrowLight: () => scene(storyNetwork({ changes: changes() }), { light: true, width: 900 }),
  ...both("ReposUpgrade", LIGHT, (look) => scene(foundNetwork(), look, { notice: "repositories", board: true })),
};
