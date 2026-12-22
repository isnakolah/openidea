/** A factory that was turned off left its record: Work then offers to go on with it. */
import { create } from "zustand";
import { setContext } from "@/platform/context";
import { factoryClient } from "../client";
import { useFactory } from "../store";

export const useKept = create<{ kept: boolean }>(() => ({ kept: false }));

export function keepKept(): () => void {
  let turn = 0;
  const set = (kept: boolean) => {
    useKept.setState({ kept });
    setContext("factoryKept", kept);
  };
  const look = async () => {
    const mine = ++turn;
    if (useFactory.getState().factory !== null) return set(false);
    // A host that can't say has nothing to offer.
    const kept = await factoryClient()
      .kept()
      .catch(() => false);
    if (mine === turn) set(kept);
  };
  void look();
  const off = useFactory.subscribe((s, before) => {
    if (s.factory !== before.factory && (s.factory === null || before.factory === null)) void look();
  });
  return () => {
    turn++;
    off();
    set(false);
  };
}
