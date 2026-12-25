/** Work › Factory › Repositories: what the agents know of the repositories home works with. */
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, Icon, Spinner } from "@/ui";
import { isFixed } from "../../board/model";
import type { Network } from "../../shared/networkTypes";
import { registerSection } from "../FactoryView";
import { PageHead, Problem } from "../parts";
import { OfFactory } from "../records";
import { repositoryPlace } from "../sections";
import { useSection } from "../state";
import { addMenu, readNow } from "./ask";
import { Evidence } from "./Evidence";
import { First } from "./First";
import { HeadTool, List } from "./List";
import { homeOf, pageOf, readNetwork, useKnownNetwork, useNetwork } from "./model";
import { One } from "./One";
import { Reading } from "./Reading";
import styles from "./repositories.module.css";

/** Home has no neighbour, or nobody has read it yet. */
function Alone({ factory, network }: { factory: FactorySnapshot; network: Network }) {
  const tx = useTx();
  const home = homeOf(network);
  const state = home?.state ?? "read";
  const fixed = isFixed(factory);
  const words =
    state === "waiting" || state === "reading"
      ? tx("is being read.")
      : state === "failed"
        ? tx("could not be read.")
        : state === "notRead" && home?.readMs == null
          ? tx("has not been read yet.")
          : tx("stands alone. Nothing in it leads to another repository.");
  return (
    <>
      <PageHead title="Repositories">
        {!fixed && (
          <>
            <HeadTool
              icon="plus"
              title="Add a Repository"
              aria-haspopup="menu"
              onClick={(e) => addMenu(e.currentTarget, true)}
            />
            <HeadTool icon="refresh" title="Read Again" onClick={() => void readNow([], true)} />
          </>
        )}
      </PageHead>
      <p className={styles.alone}>
        <Icon name="repository" size={16} />
        <span>
          <b>{home?.name ?? factory.title}</b> {words}
        </span>
      </p>
      {home?.trouble && <Problem>{home.trouble}</Problem>}
    </>
  );
}

function Page({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const network = useNetwork();
  const error = useKnownNetwork((s) => s.error);
  const { repository, connection } = repositoryPlace(useSection((s) => (s.section === "repos" ? s.part : null)));
  if (!network)
    return (
      <>
        <PageHead title="Repositories" />
        {error ? (
          <div className={styles.failed}>
            <Problem>{error}</Problem>
            <Button size="small" onClick={() => void readNetwork()}>
              Try Again
            </Button>
          </div>
        ) : (
          <span className={styles.coming} role="status" aria-label={tx("Reading the repositories…")}>
            <Spinner size={14} />
          </span>
        )}
      </>
    );
  if (connection !== null) return <Evidence id={connection} />;
  if (repository !== null) return <One id={repository} />;
  switch (pageOf(network)) {
    case "alone":
      return <Alone factory={factory} network={network} />;
    case "first":
      return <First factory={factory} network={network} />;
    case "reading":
      return <Reading factory={factory} network={network} />;
    default:
      return <List factory={factory} network={network} />;
  }
}

export const registerRepositories = () =>
  registerSection("repos", { render: () => <OfFactory>{(factory) => <Page factory={factory} />}</OfFactory> });
