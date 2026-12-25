/** One connection: the line of code at both ends, and how the two were matched. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t, useTx } from "@/platform/i18n";
import { Button, Icon, IconButton, tooltipAttrs } from "@/ui";
import { isFixed } from "../../board/model";
import { factoryClient } from "../../client";
import { PageFrame } from "../../setup/page/PageFrame";
import { age, now, useNow } from "../../shared/format";
import type {
  CodePlace,
  ConnectionEvidence,
  ConnectionKind,
  Network,
  NetworkRepository,
  RepositoryLink,
  Shown,
} from "../../shared/networkTypes";
import { CodeText } from "../../shared/ui";
import { useFactory } from "../../store";
import { CodeLines } from "../../task/CodeLines";
import { MiddleCut } from "../../task/MiddleCut";
import { Problem } from "../parts";
import { showSection } from "../state";
import { accessMenu, readNow, whoseMenu } from "./ask";
import { ConnectionMark, markWords } from "./marks";
import { fullPlace, repositoryIn, useNetwork } from "./model";
import { Crumbs, Gone, isBeingRead } from "./One";
import styles from "./one.module.css";
import { openInRepository } from "./places";

/** What the two ends do, by what connects them: the one that uses it, and the one that has it. */
const ENDS: Readonly<Partial<Record<ConnectionKind, readonly [uses: string, gives: string]>>> = {
  endpoint: ["Calls it", "Answers it"],
  event: ["Listens to it", "Sends it"],
};
const OTHER = ["Uses it", "Provides it"] as const;

type Read = { of: string; evidence: ConnectionEvidence } | { of: string; error: string };

const markOf = (place: CodePlace | null) => (place ? `${place.commit} ${fullPlace(place)}` : "");

/** Read again when a newer reading moved one of its ends. `again` reads it once more after an error. */
function useEvidence(link: RepositoryLink | undefined) {
  const [read, setRead] = useState<Read | null>(null);
  const [turn, setTurn] = useState(0);
  const id = link?.id;
  const of = link ? [link.id, link.mark, markOf(link.uses), markOf(link.gives)].join("\n") : "";
  useEffect(() => {
    if (id === undefined) return;
    let live = true;
    factoryClient()
      .connectionEvidence(id)
      .then(
        (evidence) => live && setRead({ of, evidence }),
        (e: unknown) => live && setRead({ of, error: e instanceof Error ? e.message : String(e) }),
      );
    return () => {
      live = false;
    };
  }, [id, of, turn]);
  // What was read before stays until the newer one is there, but never under another connection.
  const kept = read && read.of.split("\n")[0] === id ? read : null;
  return { read: kept, again: () => setTurn((n) => n + 1) };
}

/** The host names a connection by its ends too: one whose other end was corrected goes on under a new name. */
function useFollowed(network: Network | null, id: string, link: RepositoryLink | undefined) {
  const last = useRef<RepositoryLink>(undefined);
  useLayoutEffect(() => {
    if (link) return void (last.current = link);
    const was = last.current;
    if (!network || was?.id !== id) return;
    const next = network.connections.find(
      (c) => !c.unused && c.from === was.from && c.kind === was.kind && c.name === was.name,
    );
    if (next) showSection("repos", `connection:${next.id}`);
  }, [network, id, link]);
}

interface PaneProps {
  title: string;
  repository: NetworkRepository | null;
  /** Where it was read. */
  place: CodePlace | null;
  /** The code as it is now; `undefined` while it is read. */
  shown: Shown | null | undefined;
  link: RepositoryLink;
}

function Pane({ title, repository, place, shown, link }: PaneProps) {
  const tx = useTx();
  const fixed = useFactory((s) => !s.factory || isFixed(s.factory));
  const at = shown?.place ?? place;
  const noAccess = repository?.state === "noAccess";
  const missing = !repository
    ? tx("No owner found")
    : noAccess
      ? tx("Not read: you have no access")
      : place
        ? shown?.moved
          ? tx("The line is gone since it was read. Read it again.")
          : tx("This line can't be shown now. Read it again.")
        : link.mark === "you"
          ? tx("You said so. No line was read here.")
          : tx("No line was found here.");
  return (
    <section className={styles.pane} aria-label={repository ? `${title}: ${repository.name}` : title}>
      <header>
        <span className={styles.muted}>{title}</span>
        {repository && (
          <>
            <span className={styles.icon}>
              <Icon name="repository" size={14} />
            </span>
            <strong>{repository.name}</strong>
          </>
        )}
        <span className={styles.file} {...tooltipAttrs(at ? fullPlace(at) : undefined, undefined, true)}>
          {at && <MiddleCut text={fullPlace(at)} />}
        </span>
        {repository && at && (
          <IconButton
            icon="external-link"
            iconSize={14}
            title="Open the File"
            aria-label={tx`Open the file in ${repository.name}`}
            onClick={() => void openInRepository(repository, at)}
          />
        )}
      </header>
      {shown && shown.lines.length > 0 ? (
        <>
          {shown.moved && (
            <p className={styles.moved}>
              <Icon name="info" size={14} />
              {tx("The line has moved since it was read.")}
            </p>
          )}
          <Lines shown={shown} label={tx`Code in ${repository?.name ?? ""}`} />
        </>
      ) : (
        shown !== undefined && (
          <p className={styles.missing}>
            <span>{missing}</span>
            {noAccess && !fixed && (
              <Button aria-haspopup="menu" onClick={(e) => accessMenu(e.currentTarget, repository)}>
                {tx("Access…")}
              </Button>
            )}
          </p>
        )
      )}
    </section>
  );
}

/** `CodeLines` counts from the top of its text, from 0 as the host does: empty lines stand for what was not sent. */
function Lines({ shown: { place, firstLine, lines }, label }: { shown: Shown; label: string }) {
  return (
    <CodeLines
      path={place.path}
      text={"\n".repeat(firstLine) + lines.join("\n")}
      windows={[{ from: firstLine, to: firstLine + lines.length - 1 }]}
      hit={place.line}
      label={label}
    />
  );
}

export function Evidence({ id }: { id: string }) {
  const tx = useTx();
  // How long ago it was read.
  useNow();
  const network = useNetwork();
  const fixed = useFactory((s) => !s.factory || isFixed(s.factory));
  const link = network?.connections.find((c) => c.id === id && !c.unused);
  const { read, again } = useEvidence(link);
  useFollowed(network, id, link);
  if (!network) return null;
  if (!link) return <Gone name={tx("Connection")}>{tx("This connection is not there any more.")}</Gone>;

  const user = repositoryIn(network, link.from) ?? null;
  const giver = link.to === null ? null : (repositoryIn(network, link.to) ?? null);
  const evidence = read && "evidence" in read ? read.evidence : null;
  const error = read && "error" in read ? read.error : null;
  const [uses, gives] = ENDS[link.kind] ?? OTHER;
  const ends = [
    { r: user, place: evidence?.uses?.place ?? link.uses },
    { r: giver, place: evidence?.gives?.place ?? link.gives },
  ];
  const commits = ends.flatMap(({ r, place }) => (r && place ? [tx`${r.name} at ${place.commit.slice(0, 7)}`] : []));
  const times = ends.flatMap(({ r }) => (r?.readMs != null ? [r.readMs] : []));
  if (times.length > 0) commits.push(tx`${age(now() - Math.min(...times))} ago`);
  const both = ends.flatMap(({ r }) => (r ? [r] : []));
  const busy = both.some(isBeingRead);
  const steps = evidence?.steps ?? link.steps;
  return (
    <PageFrame className={styles.page} moment={id}>
      <header className={styles.head}>
        <Crumbs to={giver ?? user ?? undefined}>
          <code>{link.name}</code>
        </Crumbs>
        {!fixed && (
          <span className={styles.actions}>
            <IconButton
              icon="refresh"
              title={busy ? "Being read" : "Read Again"}
              aria-disabled={busy || undefined}
              onClick={() => {
                if (!busy)
                  void readNow(
                    both.map((r) => r.id),
                    true,
                  );
              }}
            />
            <Button aria-haspopup="menu" onClick={(e) => whoseMenu(e.currentTarget, link)}>
              {tx("Not Right?")}
            </Button>
          </span>
        )}
      </header>
      <p className={styles.sure}>
        <ConnectionMark mark={link.mark} />
        <span aria-hidden="true">{markWords(link.mark)}</span>
        <span className={styles.muted}>{commits.join(t("factory.comma"))}</span>
      </p>
      {error !== null && (
        <div className={styles.error}>
          <Problem>{error}</Problem>
          <Button onClick={again}>{tx("Try Again")}</Button>
        </div>
      )}
      {error === null && (
        <div className={styles.panes} aria-busy={read === null || undefined}>
          <Pane title={tx(uses)} repository={user} place={link.uses} shown={evidence?.uses} link={link} />
          <Pane title={tx(gives)} repository={giver} place={link.gives} shown={evidence?.gives} link={link} />
        </div>
      )}
      {steps.length > 0 && (
        <section className={styles.section} aria-label={tx("How they were matched")}>
          <header>
            <h2>{tx("How they were matched")}</h2>
          </header>
          <ol className={styles.steps}>
            {steps.map((step) => (
              <li key={step}>
                <CodeText>{step}</CodeText>
              </li>
            ))}
          </ol>
        </section>
      )}
    </PageFrame>
  );
}
