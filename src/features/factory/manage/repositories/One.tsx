/** One repository: what it is, who uses it and what it uses, what it provides, where things are, what was learned. */
import clsx from "clsx";
import type { ReactNode } from "react";
import { t, tx as txNow, useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, IconButton, tooltipAttrs } from "@/ui";
import { isFixed } from "../../board/model";
import { FIRST, PageFrame } from "../../setup/page/PageFrame";
import { listed as listedWords } from "../../setup/page/names";
import { useNow } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import type { KnownBy, Network, NetworkRepository, Provided, RepositoryLink } from "../../shared/networkTypes";
import type { RepositoryId } from "../../shared/repositoryTypes";
import { useFactory } from "../../store";
import { Problem } from "../parts";
import { showSection } from "../state";
import { accessMenu, askArchitect, readNow, repositoryMenu } from "./ask";
import { Learned } from "./Learned";
import { ConnectionMark } from "./marks";
import { connectionsOf, fullPlace, kindWord, placeText, readWords, repositoryIn, teamWord, useNetwork } from "./model";
import styles from "./one.module.css";
import { hostName, openInRepository, webPage } from "./places";

export function Crumbs({ to, children }: { to?: { id: RepositoryId; name: string }; children: ReactNode }) {
  const tx = useTx();
  return (
    <nav className={styles.crumbs} aria-label={tx("Where you are")}>
      <button type="button" className={styles.link} onClick={() => showSection("repos")} {...FIRST}>
        {tx("Repositories")}
      </button>
      <Icon name="chevron-right" size={12} />
      {to && (
        <>
          <button type="button" className={styles.link} onClick={() => showSection("repos", to.id)}>
            {to.name}
          </button>
          <Icon name="chevron-right" size={12} />
        </>
      )}
      <h1>{children}</h1>
    </nav>
  );
}

/** For what the list does not have any more. */
export function Gone({ name, children }: { name: string; children: string }) {
  return (
    <PageFrame className={styles.page} moment={name}>
      <header className={styles.head}>
        <Crumbs>{name}</Crumbs>
      </header>
      <p className={styles.muted}>{children}</p>
    </PageFrame>
  );
}

const SAID_BY: Readonly<Record<KnownBy, string>> = {
  rules: "Read in the repository",
  architect: "The Architect read it",
  reader: "A second reader found it",
  you: "You said so",
};

/** How the owner is known: who merged there, or else who said it. */
const ownerTip = ({ owner, ownerBy }: NetworkRepository) =>
  owner ? (owner.why ? worded(owner.why) : txNow(SAID_BY[ownerBy])) : undefined;

export const isBeingRead = (r: NetworkRepository) => r.state === "reading" || r.state === "waiting";
const isNameOnly = (r: NetworkRepository | undefined) => r?.depth === "name" && r.readMs === null;

function Facts({ r }: { r: NetworkRepository }) {
  const tx = useTx();
  // How long ago it was read.
  useNow();
  const factory = useFactory((s) => s.factory);
  const facts = [
    { name: tx("Owner"), value: r.owner?.name ?? tx("Not known"), tip: ownerTip(r) },
    { name: tx("Built with"), value: listedWords(r.builtWith) },
    { name: tx("Team"), value: factory ? teamWord(r, factory) : "" },
    {
      name: t("factory.repository.read"),
      value: readWords(r),
      tip: r.commit ? tx`At commit ${r.commit.slice(0, 7)}` : undefined,
    },
  ].filter((f) => f.value !== "");
  return (
    <dl className={styles.facts}>
      {facts.map(({ name, value, tip }) => (
        <div key={name} {...tooltipAttrs(tip, undefined, true)}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** How many things each repository at the other end has to do with it, most first. */
function ends(links: readonly RepositoryLink[], other: (link: RepositoryLink) => RepositoryId | null) {
  const counts = new Map<RepositoryId, number>();
  for (const link of links) {
    const id = other(link);
    if (id !== null) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

function Side({ title, of, network }: { title: string; of: [RepositoryId, number][]; network: Network }) {
  const tx = useTx();
  return (
    <div className={styles.side} role="group" aria-label={title}>
      <span className={styles.muted}>{title}</span>
      {of.length === 0 && <span className={styles.nobody}>{tx("None known")}</span>}
      {of.map(([id, count]) => {
        const r = repositoryIn(network, id);
        const name = r?.name ?? id;
        const far = isNameOnly(r);
        return (
          <button
            key={id}
            type="button"
            className={clsx(styles.node, far && styles.far)}
            data-node={id}
            onClick={() => showSection("repos", id)}
            {...tooltipAttrs(far ? tx`${name}: only its name is known` : name, undefined, true)}
          >
            <span className={styles.icon} data-home={r?.home ? "" : undefined}>
              <Icon name="repository" size={14} />
            </span>
            <span className={styles.name}>{name}</span>
            <span className={styles.count}>
              {far ? tx("not read") : count === 1 ? tx("1 thing") : tx`${count} things`}
            </span>
          </button>
        );
      })}
    </div>
  );
}

type Row = { key: string; given: Pick<Provided, "kind" | "name">; at: Provided["at"]; link: RepositoryLink | null };

/** What is used of it, a row for each that uses it, and after them what nobody here uses. */
export function providedRows(r: NetworkRepository, usedBy: readonly RepositoryLink[]): Row[] {
  const used = new Set(usedBy.map((c) => `${c.kind} ${c.name}`));
  return [
    ...usedBy.map((link): Row => ({ key: link.id, given: link, at: link.gives, link })),
    ...r.provides
      .filter((p) => !used.has(`${p.kind} ${p.name}`))
      .map((p): Row => ({ key: `${p.kind} ${p.name}`, given: p, at: p.at, link: null })),
  ];
}

function Provides({ rows, network }: { rows: readonly Row[]; network: Network }) {
  const tx = useTx();
  return (
    <section className={styles.section} aria-label={tx("Provides")}>
      <header>
        <h2>{tx("Provides")}</h2>
      </header>
      <ul className={styles.rows}>
        {rows.map(({ key, given, at, link }) => {
          const cells = (
            <>
              <span className={styles.sign}>{link && <ConnectionMark mark={link.mark} />}</span>
              <code>{given.name}</code>
              <span className={styles.kind}>{kindWord(given.kind)}</span>
              <span className={styles.at}>{at && placeText(at)}</span>
              <span className={styles.by}>
                {link ? (repositoryIn(network, link.from)?.name ?? link.from) : tx("nobody here")}
              </span>
              <span className={styles.sign}>{link && <Icon name="chevron-right" size={12} />}</span>
            </>
          );
          const tip = tooltipAttrs(at ? `${given.name}\n${fullPlace(at)}` : given.name, undefined, true);
          return (
            <li key={key}>
              {link ? (
                <button type="button" onClick={() => showSection("repos", `connection:${link.id}`)} {...tip}>
                  {cells}
                </button>
              ) : (
                <div {...tip}>{cells}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Places({ r }: { r: NetworkRepository }) {
  const tx = useTx();
  return (
    <section className={styles.section} aria-label={tx("Where things are")}>
      <header>
        <h2>{tx("Where things are")}</h2>
      </header>
      {r.places.length === 0 && <p className={styles.muted}>{tx("Not known yet.")}</p>}
      <dl className={styles.places}>
        {r.places.map((p) => (
          <div key={`${p.text} ${p.at}`}>
            <dt {...tooltipAttrs(p.text, undefined, true)}>{p.text}</dt>
            <dd>
              <button
                type="button"
                className={clsx(styles.link, styles.path)}
                onClick={() => void openInRepository(r, { path: p.at, commit: r.commit })}
                {...tooltipAttrs(p.at, undefined, true)}
              >
                {p.at}
              </button>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Actions({ r }: { r: NetworkRepository }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const fixed = !factory || isFixed(factory);
  const page = webPage(r, factory);
  const host = page && hostName(page);
  const busy = isBeingRead(r);
  return (
    <span className={styles.actions}>
      <IconButton icon="toolwindow-comments" title="Ask the Architect" onClick={() => askArchitect(r.name)} />
      {!fixed && !isNameOnly(r) && r.state !== "noAccess" && (
        <IconButton
          icon="refresh"
          title={busy ? "Being read" : "Read Again"}
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) void readNow([r.id], true);
          }}
        />
      )}
      {page && (
        <IconButton
          icon="external-link"
          title={host ? txNow`Open in ${host}` : "Open in the Browser"}
          onClick={() => void openExternalUrl(page)}
        />
      )}
      {!fixed && (
        <IconButton
          icon="more-horizontal"
          title="More"
          aria-haspopup="menu"
          onClick={(e) => repositoryMenu(e.currentTarget, r)}
        />
      )}
      {!fixed && r.state === "noAccess" && (
        <Button aria-haspopup="menu" onClick={(e) => accessMenu(e.currentTarget, r)}>
          {tx("Access…")}
        </Button>
      )}
      {!fixed && isNameOnly(r) && r.state !== "noAccess" && (
        <Button disabled={busy} onClick={() => void readNow([r.id])}>
          {busy ? tx("Being read") : tx("Read It")}
        </Button>
      )}
    </span>
  );
}

export function One({ id }: { id: RepositoryId }) {
  const tx = useTx();
  const network = useNetwork();
  if (!network) return null;
  const r = repositoryIn(network, id);
  if (!r) return <Gone name={id}>{tx("This repository is not in the list any more.")}</Gone>;
  const { uses, usedBy } = connectionsOf(network, id);
  const rows = providedRows(r, usedBy);
  const unknown = r.state === "noAccess" ? "" : tx("What it is for is not known yet.");
  return (
    <PageFrame className={styles.page} moment={id}>
      <header className={styles.head}>
        <Crumbs>{r.name}</Crumbs>
        <Actions r={r} />
      </header>
      <div className={styles.about}>
        <p>{r.what ?? unknown}</p>
        <Facts r={r} />
      </div>
      {r.trouble && <Problem>{worded(r.trouble)}</Problem>}
      <div className={styles.map} role="group" aria-label={tx("What it is connected with")}>
        <Side title={t("factory.repository.usedBy")} of={ends(usedBy, (c) => c.from)} network={network} />
        <span className={styles.arrow} aria-hidden="true">
          <Icon name="arrow-right" size={16} />
        </span>
        <div className={styles.self}>
          <Icon name="repository" size={16} />
          <span className={styles.name}>{r.name}</span>
        </div>
        <span className={styles.arrow} aria-hidden="true">
          <Icon name="arrow-right" size={16} />
        </span>
        <Side title={t("factory.repository.uses")} of={ends(uses, (c) => c.to)} network={network} />
      </div>
      {rows.length > 0 && <Provides rows={rows} network={network} />}
      <div className={styles.two}>
        <Places r={r} />
        <Learned repository={r} />
      </div>
    </PageFrame>
  );
}
