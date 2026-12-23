/** The start page of a project: asked for by the person, and there until they put it away or the factory runs. */
import { create } from "zustand";
import { useProject } from "@/platform/project";
import { isUnaccepted, loadSetup, useSetup } from "../store";
import { dropTab } from "../wanted";

const keyOf = (root: string) => `openidea.factory.setup.begun.${root}`;
const rootOf = () => useProject.getState().project?.root ?? "";

const useBegun = create<Record<string, boolean>>(() => ({}));

function kept(root: string): boolean {
  try {
    return localStorage.getItem(keyOf(root)) !== null;
  } catch {
    return false;
  }
}

function keep(begun: boolean) {
  const root = rootOf();
  if (hasBegun() === begun) return;
  useBegun.setState({ [root]: begun });
  try {
    if (begun) localStorage.setItem(keyOf(root), "1");
    else localStorage.removeItem(keyOf(root));
  } catch {
    // Without storage it lasts as long as the window.
  }
}

/** Each time the page is asked for, its first button takes the focus. */
export const useAsked = create<{ asked: number }>(() => ({ asked: 0 }));

export const hasBegun = (): boolean => useBegun.getState()[rootOf()] ?? kept(rootOf());

export function begin(): void {
  keep(true);
  useAsked.setState(({ asked }) => ({ asked: asked + 1 }));
}

/** The factory is there: the page has done its work. */
export const endBegun = (): void => keep(false);

/** The person put the page away. */
export function putAway(): void {
  keep(false);
  dropTab();
}

export const onBegun = (listener: () => void): (() => void) => useBegun.subscribe(listener);

/** An existing project on its way to a factory; a new one from an idea has a tab of its own. */
export const isSettingUp = (): boolean => {
  const { setup } = useSetup.getState();
  return hasBegun() || (isUnaccepted(setup) && setup.idea === null);
};

/** `isSettingUp`, asking the host when this window does not know of an open setup. */
export async function staysOpen(): Promise<boolean> {
  if (isSettingUp()) return true;
  await loadSetup();
  return isSettingUp();
}
