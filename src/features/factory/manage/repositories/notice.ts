/** The one line, once, for a factory that was there before it knew of other repositories. */
import type { FactorySnapshot } from "@/platform/ipc";
import type { NetworkNow, WithNetwork } from "../../shared/networkTypes";
import { act } from "../../store";

/** What the snapshot says of the network; a host from before it says nothing. */
export const networkNowOf = (factory: FactorySnapshot): NetworkNow | null =>
  (factory as WithNetwork).network ?? null;

const NOTICE = "repositories";

export const noticeOf = (factory: FactorySnapshot): NetworkNow | null => {
  const network = networkNowOf(factory);
  return network?.notice === NOTICE ? network : null;
};

/** It is not said again; nothing to do where it is not there. */
export async function answerNotice(factory: FactorySnapshot): Promise<boolean> {
  if (!noticeOf(factory)) return true;
  return (await act({ type: "noticeAnswered", notice: NOTICE })) !== null;
}
