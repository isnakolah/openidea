/** The repositories home works with, as one list; what nobody was found for, and who is one step further. */
import { useEffect, useRef, useState, type Ref } from "react";
import { t, useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, Icon, IconButton, mo, SearchField, tooltipAttrs, type IconButtonProps } from "@/ui";
import { isFixed } from "../../board/model";
import { useNow } from "../../shared/format";
import type { Network, NetworkRepository, RepositoryLink } from "../../shared/networkTypes";
import { HOME } from "../../shared/repositoryTypes";
import { LinkedText, Note } from "../../shared/ui";
import { GridTable, PageHead } from "../parts";
import { Cell } from "../records";
import { openSection } from "../state";
import { accessMenu, addMenu, ask, askArchitect, beyondMenu, readNow, repositoryMenu, whoseMenu } from "./ask";
import { Changed } from "./Changed";
import { ConnectionMark, markWords } from "./marks";
import {
  beyond,
  countsOf,
  countWords,
  find,
  fullPlace,
  homeOf,
  kindWord,
  listed,
  lostWords,
  metThrough,
  ownerless,
  placeText,
  readWords,
  repositoryIn,
  runWords,
  teamWord,
  withHome,
} from "./model";
import { openInRepository } from "./places";
import styles from "./repositories.module.css";

/** An icon at the right of the head of these pages. */
export const HeadTool = (props: IconButtonProps & { ref?: Ref<HTMLButtonElement> }) => (
  <IconButton size="small" iconSize={16} {...props} />
);

/** The row whose page was opened last: the keyboard comes back to it. */
let opened: string | null = null;
const open = (id: string) => {
  opened = id;
  void openSection("repos", id);
};

interface RowProps {
  factory: FactorySnapshot;
  network: Network;
  repository: NetworkRepository;
  fixed: boolean;
}

const number = (n: number) => (n > 0 ? n : "");

function Row({ factory, network, repository: r, fixed }: RowProps) {
  const tx = useTx();
  const { uses, usedBy } = withHome(network, r.id);
  const reading = r.state === "reading" || r.state === "waiting";
  const locked = r.state === "noAccess";
  const failed = r.state === "failed";
  const what = locked ? readWords(r) : (r.what ?? (failed ? (r.trouble ?? readWords(r)) : ""));
  const read = readWords(r);
  const team = teamWord(r, factory);
  return (
    <div role="row" className={styles.row} data-repository-row={r.id} {...mo(`repository:${r.id}`, "row")}>
      <Cell>
        <button
          type="button"
          className={styles.open}
          onClick={() => open(r.id)}
          {...tooltipAttrs(r.name, undefined, true)}
        >
          <Icon name="repository" size={16} className={r.home ? styles.home : undefined} />
          <span>{r.name}</span>
        </button>
      </Cell>
      <span role="cell" className={styles.what} data-trouble={locked || failed ? "" : undefined}>
        {(locked || failed) && <Icon name={locked ? "lock" : "warning"} size={14} />}
        <span {...tooltipAttrs(what, undefined, true)}>{what && <LinkedText>{what}</LinkedText>}</span>
      </span>
      <Cell end tone="secondary">
        {number(uses)}
      </Cell>
      <Cell end tone="secondary">
        {number(usedBy)}
      </Cell>
      <Cell tone="secondary" tooltip={r.owner?.name}>
        {r.owner?.name ?? tx("Not known")}
      </Cell>
      <Cell tone={team === tx("Read only") ? "muted" : undefined}>{team}</Cell>
      <Cell end tone="muted" tooltip={failed ? (r.trouble ?? undefined) : undefined}>
        {!locked && (failed ? tx("Failed") : read)}
      </Cell>
      <Cell act>
        {fixed ? null : locked ? (
          <Button
            size="small"
            aria-haspopup="menu"
            aria-label={tx`Access to ${r.name}`}
            onClick={(e) => accessMenu(e.currentTarget, r)}
          >
            Access…
          </Button>
        ) : (
          <span className={styles.quiet}>
            <IconButton
              icon="refresh"
              size="small"
              iconSize={14}
              title="Read It Again"
              aria-label={tx`Read ${r.name} again`}
              disabled={reading}
              onClick={() => void readNow([r.id], true)}
            />
            <IconButton
              icon="more-horizontal"
              size="small"
              iconSize={14}
              title="More"
              aria-label={tx`More for ${r.name}`}
              aria-haspopup="menu"
              onClick={(e) => repositoryMenu(e.currentTarget, r)}
            />
          </span>
        )}
      </Cell>
    </div>
  );
}

function Lost({ link, network, fixed }: { link: RepositoryLink; network: Network; fixed: boolean }) {
  const tx = useTx();
  const why = lostWords(link);
  const { uses } = link;
  const from = repositoryIn(network, link.from);
  return (
    <li className={styles.lost} data-connection={link.id}>
      <ConnectionMark mark="none" />
      <code {...tooltipAttrs(link.name, undefined, true)}>{link.name}</code>
      <span className={styles.why} {...tooltipAttrs(why, undefined, true)}>
        <LinkedText>{why}</LinkedText>
      </span>
      {uses && from && (
        <button
          type="button"
          className={styles.at}
          onClick={() => void openInRepository(from, uses)}
          {...tooltipAttrs(fullPlace(uses), undefined, true)}
        >
          {placeText(uses)}
        </button>
      )}
      {!fixed && (
        <Button
          size="small"
          aria-haspopup="menu"
          aria-label={tx`Whose is ${link.name}?`}
          onClick={(e) => whoseMenu(e.currentTarget, link)}
        >
          Whose Is It?
        </Button>
      )}
    </li>
  );
}

function Hit({ link, network }: { link: RepositoryLink; network: Network }) {
  const other = link.from === HOME ? link.to : link.from;
  const name = other === null ? markWords("none") : (repositoryIn(network, other)?.name ?? other);
  return (
    <li>
      <button type="button" className={styles.hit} onClick={() => void openSection("repos", `connection:${link.id}`)}>
        <ConnectionMark mark={link.mark} />
        <code>{link.name}</code>
        <span>{[kindWord(link.kind), name].join(t("factory.comma"))}</span>
      </button>
    </li>
  );
}

export function List({ factory, network }: { factory: FactorySnapshot; network: Network }) {
  const tx = useTx();
  const [query, setQuery] = useState<string | null>(null);
  const finder = useRef<HTMLButtonElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const fixed = isFixed(factory);
  const home = homeOf(network)?.name ?? factory.title;
  const searching = !!query?.trim();
  const found = find(network, query ?? "");
  const rows = searching ? found.repositories : listed(network);
  const lost = ownerless(network);
  const further = beyond(network);
  const { run } = network;
  // How long ago each was read.
  useNow();

  useEffect(() => {
    const row = opened;
    opened = null;
    const { activeElement, body } = document;
    if (row === null || (activeElement && activeElement !== body)) return;
    const at = [...(table.current?.querySelectorAll<HTMLElement>("[data-repository-row]") ?? [])];
    at.find((el) => el.dataset.repositoryRow === row)
      ?.querySelector<HTMLElement>("button")
      ?.focus({ preventScroll: true });
  }, []);

  const closeSearch = () => {
    setQuery(null);
    finder.current?.focus();
  };
  return (
    <>
      <PageHead title="Repositories" fact={run ? runWords(run) : countWords(countsOf(network))}>
        {query !== null && (
          <SearchField
            autoFocus
            className={styles.search}
            value={query}
            onChange={setQuery}
            placeholder="POST /refunds, OrderPlaced…"
            aria-label="Find a repository, an address or an event"
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              closeSearch();
            }}
          />
        )}
        <HeadTool
          ref={finder}
          icon="search"
          title="Find"
          pressed={query !== null}
          onClick={() => (query === null ? setQuery("") : closeSearch())}
        />
        {!fixed && (
          <>
            <HeadTool icon="review-comment" title="Ask the Architect" onClick={() => askArchitect()} />
            <HeadTool
              icon="plus"
              title="Add a Repository"
              aria-haspopup="menu"
              onClick={(e) => addMenu(e.currentTarget, true)}
            />
            {run ? (
              <HeadTool
                icon={run.stopped ? "resume" : "stop"}
                title={run.stopped ? "Go On" : "Keep what is read, and stop"}
                onClick={() => void ask({ type: run.stopped ? "goOnReading" : "stopReading" })}
              />
            ) : (
              <HeadTool icon="refresh" title="Read Again" onClick={() => void readNow([])} />
            )}
          </>
        )}
      </PageHead>
      {network.unreadable.length > 0 && (
        <Note tone="warning">
          {tx("Not used, because it can't be read:")} <code>{network.unreadable.join(t("factory.comma"))}</code>
        </Note>
      )}
      {!searching && <Changed network={network} fixed={fixed} />}
      {(rows.length > 0 || !searching) && (
        <div ref={table}>
          <GridTable
            label="Repositories"
            columns="160px minmax(0, 1fr) 78px 78px 92px 76px 72px 52px"
            className={styles.table}
            head={[
              "Repository",
              "What it is",
              <span key="uses" data-end="">
                {t("factory.repos.columnUses", { home })}
              </span>,
              <span key="used" data-end="">
                {t("factory.repos.columnUsedBy", { home })}
              </span>,
              "Owner",
              "Team",
              <span key="read" data-end="">
                {tx("Read")}
              </span>,
              <span key="more" className={styles.hidden}>
                {tx("Actions")}
              </span>,
            ]}
          >
            {rows.map((r) => (
              <Row key={r.id} factory={factory} network={network} repository={r} fixed={fixed} />
            ))}
          </GridTable>
        </div>
      )}
      {searching && found.links.length > 0 && (
        <ul className={styles.plain} aria-label={tx("Connections found")}>
          {found.links.map((link) => (
            <Hit key={link.id} link={link} network={network} />
          ))}
        </ul>
      )}
      {searching && rows.length === 0 && found.links.length === 0 && (
        <p className={styles.foot} role="status">
          {tx("Nothing is called that. The Architect can look closer.")}
        </p>
      )}
      {!searching && lost.length > 0 && (
        <section className={styles.part} aria-label={tx("No owner found")}>
          <header>
            <h2>{tx("No owner found")}</h2>
            <span>{tx("A ticket that touches one of these waits for you")}</span>
          </header>
          <ul className={styles.plain}>
            {lost.map((link) => (
              <Lost key={link.id} link={link} network={network} fixed={fixed} />
            ))}
          </ul>
        </section>
      )}
      {!searching && further.length > 0 && (
        <section className={styles.beyond} aria-label={tx("One step further")}>
          <span>{tx("One step further, names only")}</span>
          {further.map((r) => {
            const by = metThrough(network, r.id)?.name ?? "";
            return (
              <button
                key={r.id}
                type="button"
                aria-haspopup="menu"
                disabled={fixed}
                onClick={(e) => beyondMenu(e.currentTarget, r)}
                {...tooltipAttrs(tx`Connected with ${by}, not with ${home}`, undefined, true)}
              >
                <Icon name="repository" size={12} />
                {r.name}
              </button>
            );
          })}
        </section>
      )}
    </>
  );
}
