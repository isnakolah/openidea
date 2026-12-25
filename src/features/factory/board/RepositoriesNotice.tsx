/** Said once in a factory that was there before it could work in other repositories. */
import { t, useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button } from "@/ui";
import { answerNotice, noticeOf } from "../manage/repositories/notice";
import { openSection } from "../manage/state";
import { Note } from "../shared/ui";
import { isFixed } from "./model";

export function RepositoriesNotice({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const network = noticeOf(factory);
  if (!network || isFixed(factory)) return null;
  const others = Math.max(0, network.repositories - 1);
  const see = async () => {
    await openSection("repos");
    await answerNotice(factory);
  };
  return (
    <Note
      tone="info"
      action={
        <>
          <Button size="small" onClick={() => void see()}>
            See Them
          </Button>
          <Button size="small" variant="ghost" onClick={() => void answerNotice(factory)}>
            Not Now
          </Button>
        </>
      }
    >
      <b>{tx("The factory can work in more than one repository.")}</b>{" "}
      {others > 0 && `${factory.title} ${t("factory.repos.homeWorksWith", { count: others })} `}
      {tx("Nothing changes until you say so.")}
    </Note>
  );
}
