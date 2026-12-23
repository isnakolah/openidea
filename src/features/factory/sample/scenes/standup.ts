/** The standup, as the design's screens show it: of the board of the other scenes. */
import { executeAction } from "@/platform/actions";
import { loadStandup, useStandup } from "../../board/standupView";
import { setNow } from "../../shared/format";
import { orders } from "../board";
import { at } from "../people";
import type { Scene, Scenes } from "../current";
import { dayBefore, openOn48, standup } from "../standup";

function scene(over: Partial<Scene> = {}): Scene {
  setNow(at("15:06"));
  const { open, ...rest } = over;
  return {
    factory: orders({ designsWaiting: 1, healthWaiting: 3 }),
    standups: [standup(), dayBefore()],
    ...rest,
    open: async () => {
      await executeAction("factory.standup.open");
      await executeAction("factory.lead.open");
      await open?.();
    },
  };
}

export const standupScenes: Scenes = {
  Standup: () => scene({ dark: true }),
  /** One question was answered, everyone is named, and the next question is about what moves. */
  StandupAsk: () => {
    const asked = scene({
      standups: [
        standup({
          notes: [openOn48],
          form: { short: [], people: ["done", "moving", "held", "next"], wishes: [] },
        }),
        dayBefore(),
      ],
      open: async () => {
        // Reading it for the first time starts with the whole standup.
        await loadStandup(asked.factory!.projectId);
        useStandup.setState({ scope: { section: "moving" } });
      },
    });
    return asked;
  },
};
