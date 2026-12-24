/** The command that takes a project to its start page: its name, and why it is off, follow the project. */
import { registerAction, retitleAction, type Action } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { tx, useI18n } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { useKept } from "../../board/kept";
import { BOARD, openTab } from "../../board/tabs";
import { factoryClient } from "../../client";
import { useFactory } from "../../store";
import { isUnaccepted, loadSetup, useSetup } from "../store";
import { begin } from "./begun";
import { makeTitle, projectName } from "./names";
import { readOn } from "./reading";

const ID = "factory.setup.enable";

/** Why the project can't become a factory. */
function whyOff(): string | null {
  const { factory } = useFactory.getState();
  const { setup } = useSetup.getState();
  if (factory?.external === "inspect" || (!factory && setup?.external === "inspect"))
    return tx("Another tool already runs this project.");
  return factory ? tx`${projectName()} is a factory already` : null;
}

/** Opens Work on the start page. Nothing is read before the person says so there. */
async function enable(): Promise<void> {
  const was = useKept.getState().kept;
  const kept = await factoryClient()
    .kept()
    .catch(() => was);
  if (kept !== was) {
    useKept.setState({ kept });
    setContext("factoryKept", kept);
  }
  // Work offers to turn the kept factory on again.
  if (kept) return openTab(BOARD);
  begin();
  await openTab(BOARD);
  // Its record was just set aside to start over: that was the person's word to read again.
  if (!was) return;
  if (!isUnaccepted(await loadSetup())) await readOn();
}

const action = (off: string | null): Action => ({
  id: ID,
  title: "Make This Project a Factory",
  description: off ?? "A team of agents works on this project",
  category: "Software Factory",
  icon: "board-columns",
  keywords: ["software factory", "factory", "agents", "team", "set up", "enable"],
  // The open project comes before a new one, however long its name is.
  rank: 1,
  when: "projectOpen",
  enabled: () => whyOff() === null,
  run: enable,
});

export function followEnable(): () => void {
  let dispose = () => {};
  let shown: string | null | undefined;
  const follow = () => {
    const off = whyOff();
    if (off !== shown) {
      shown = off;
      dispose();
      dispose = registerAction(action(off));
    }
    const name = projectName();
    retitleAction(ID, name ? makeTitle(name) : undefined);
  };
  follow();
  const stops = [
    useProject.subscribe((s, before) => s.project !== before.project && follow()),
    useI18n.subscribe(follow),
    useFactory.subscribe((s, before) => s.factory !== before.factory && follow()),
    useSetup.subscribe((s, before) => s.setup?.external !== before.setup?.external && follow()),
  ];
  return () => {
    for (const stop of stops) stop();
    retitleAction(ID, undefined);
    dispose();
  };
}
