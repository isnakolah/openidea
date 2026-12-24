/** The Jira ticket a page is about: folded to its first two lines, opened to all that Jira has of it. */
import { useId, useState, type ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { CardUpdate, JiraDossier, TicketNotes } from "@/platform/ipc";
import { openExternalUrl } from "@/platform/openUrl";
import { Button, Icon, IconButton, Spinner, tooltipAttrs } from "@/ui";
import { Fold } from "@/ui/motion";
import { isFixed } from "../board/model";
import { useLooked } from "../board/updates";
import { day, useNow } from "../shared/format";
import { DocText } from "../shared/MessageText";
import { act, useFactory } from "../store";
import { linkedByTeam, useDossier } from "./jira";
import { cardOf, jiraUrlOf, keyOf, type PageOf } from "./pageOf";
import { openEndpoint, openProjectFile } from "./ticket";
import { TicketKey } from "./TicketKey";
import { agoIn, columnOf, descriptionOf, jiraTime, looseFiles, peopleOf } from "./ticketModel";
import styles from "./TicketCard.module.css";

/** A product's name; not text to translate. */
const CONFLUENCE = "Confluence";

const openUrl = (url: string) => void openExternalUrl(url);

/** Whether the person is still to read it: nobody has started on it, they only follow it, or the team chose it. */
function toRead(page: PageOf): boolean {
  if (page.kind !== "ticket") return page.detail.card.state === "planned" && !!linkedByTeam(page.detail);
  const mirror = page.card?.mirror;
  return (
    !mirror || mirror.kind === "following" || columnOf({ name: mirror.status, category: mirror.category }) === "planned"
  );
}

/** What changed in Jira since the person looked. Opening the page took it off the card; the page still says it. */
function useChanged(page: PageOf): CardUpdate | null {
  const id = cardOf(page)?.id ?? null;
  const looked = useLooked((s) => (id !== null && s.task === id ? s.update : null));
  const now = useFactory((s) => s.factory?.cards.find((c) => c.id === id)?.update);
  const update = now ?? looked;
  return update?.source === "Jira" ? update : null;
}

function Changed({ update }: { update: CardUpdate }) {
  const tx = useTx();
  const now = useNow();
  const what = update.kind === "comment" ? update.text : tx(update.text);
  return (
    <span
      className={styles.changed}
      data-update={update.kind}
      {...tooltipAttrs(update.who ? `${update.who}: ${what}` : what, undefined, true)}
    >
      <i aria-hidden="true" />
      {agoIn(update.atMs, now, {
        fresh: () => tx("Changed just now"),
        ago: (age) => tx`Changed ${age} ago`,
        on: (when) => tx`Last changed ${when}`,
      })}
    </span>
  );
}

const Part = ({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) => (
  <section className={styles.part} aria-label={title}>
    <h3>
      {title}
      {note && <small>{note}</small>}
    </h3>
    {children}
  </section>
);

/** Where the Lead found the ticket in the code. */
function Touches({ ticket, notes, fixed }: { ticket: string; notes: TicketNotes | undefined; fixed: boolean }) {
  const tx = useTx();
  const touches = notes?.touches;
  const looking = notes?.lookingMs != null;
  const look = () => void act({ type: "askAboutTicket", ticket, ask: "touches", note: "" });
  const flowsOf = (flows: number | null | undefined) =>
    flows == null
      ? null
      : flows === 0
        ? tx("no flow covers it")
        : flows === 1
          ? tx("in 1 flow")
          : tx`in ${flows} flows`;
  return (
    <Part title={tx("What it touches")} note={touches && tx("found in the code by the Lead")}>
      {!touches && (
        <div className={styles.nothing}>
          <span>
            {looking ? tx("The Lead is looking for it in the code.") : tx("Nobody has looked in the code yet.")}
          </span>
          {!looking && (
            <Button size="small" variant="ghost" disabled={fixed} onClick={look}>
              {tx("Ask the Lead")}
            </Button>
          )}
        </div>
      )}
      {touches && touches.endpoints.length + touches.files.length === 0 && (
        <p className={styles.nothing}>{tx("Nothing that is there today.")}</p>
      )}
      {touches && (
        <ul>
          {touches.endpoints.map((e) => (
            <li key={`${e.method} ${e.path}`}>
              <button type="button" className={styles.place} onClick={() => void openEndpoint(e.method, e.path)}>
                <span className={styles.method} data-method={e.method}>
                  {e.method}
                </span>
                <span className={styles.path}>{e.path}</span>
                <span className={styles.flows} data-none={e.flows === 0 || undefined}>
                  {flowsOf(e.flows)}
                </span>
              </button>
            </li>
          ))}
          {touches.files.map((path) => (
            <li key={path}>
              <button
                type="button"
                className={styles.place}
                onClick={() => void openProjectFile(path)}
                {...tooltipAttrs(path, undefined, true)}
              >
                <span className={styles.method}>
                  <Icon name="file-outline" size={14} />
                </span>
                <span className={styles.path}>{path.split("/").pop()}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}

/** Its pages elsewhere, where the details do not have them, and the files that no text of it names. */
function Around({ dossier, pages }: { dossier: JiraDossier; pages: boolean }) {
  const tx = useTx();
  const files = looseFiles(dossier);
  return (
    <>
      {pages && dossier.webLinks.length > 0 && (
        <Part title={tx("Pages")}>
          <ul>
            {dossier.webLinks.map((l) => (
              <li key={l.url} className={styles.line}>
                <button type="button" className={styles.link} onClick={() => openUrl(l.url)}>
                  {l.title}
                </button>
                <small>{l.kind === "confluence" ? CONFLUENCE : (l.relation ?? tx("Web page"))}</small>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {files.length > 0 && (
        <Part title={tx("Attachments")}>
          <ul>
            {files.map((a) => {
              const added = jiraTime(a.created);
              return (
                <li key={a.id} className={styles.line}>
                  <button type="button" className={styles.link} onClick={() => openUrl(a.url)}>
                    {a.filename}
                  </button>
                  <small>{[a.author, added === null ? null : day(added)].filter(Boolean).join(" · ")}</small>
                </li>
              );
            })}
          </ul>
        </Part>
      )}
    </>
  );
}

function Card({ page, ticket }: { page: PageOf; ticket: string }) {
  const tx = useTx();
  const id = useId();
  const factory = useFactory((s) => s.factory);
  const { dossier, reading } = useDossier(ticket);
  const update = useChanged(page);
  const [open, setOpen] = useState(() => toRead(page));
  const text = dossier ? descriptionOf(dossier) : "";
  const known = page.kind === "ticket" ? page.card?.title : page.detail.ticket?.title;
  const title = dossier?.issue.summary ?? known;
  const toggle = () => setOpen(!open);
  const notes = factory?.tickets?.find((n) => n.key === ticket);
  // The details of a ticket alone list its pages and what it touches; a task's have their room for the work.
  const alone = page.kind === "ticket";
  const beside = alone && !!notes?.touches && notes.touches.endpoints.length + notes.touches.files.length > 0;
  return (
    <section className={styles.ticket} aria-label={tx("Jira ticket")} data-open={open || undefined}>
      <header onClick={open ? undefined : toggle}>
        <Icon name="ticket" size={14} />
        {/* The head of the page has the key, or the number of the pull request under review. */}
        {cardOf(page)?.review && <TicketKey ticket={ticket} url={jiraUrlOf(page, dossier)} />}
        <b>{title}</b>
        {update && <Changed update={update} />}
        <IconButton
          icon={open ? "collapse" : "expand"}
          size="small"
          iconSize={14}
          title={open ? "Fold the Ticket" : "Read the Whole Ticket"}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={(e) => {
            e.stopPropagation();
            toggle();
          }}
        />
      </header>
      {!open && text && (
        <div className={styles.start} onClick={toggle}>
          <DocText
            id={ticket}
            text={text}
            lines={2}
            people={dossier ? peopleOf(dossier) : undefined}
            files={dossier?.attachments}
          />
        </div>
      )}
      <Fold open={open} id={id} className={styles.body}>
        {dossier ? (
          text ? (
            <DocText id={ticket} text={text} people={peopleOf(dossier)} files={dossier.attachments} />
          ) : (
            <p className={styles.quiet}>{tx("It has no description in Jira.")}</p>
          )
        ) : (
          reading && <Spinner size={16} />
        )}
        {factory && !beside && <Touches ticket={ticket} notes={notes} fixed={isFixed(factory)} />}
        {dossier && <Around dossier={dossier} pages={!alone} />}
      </Fold>
    </section>
  );
}

export function TicketCard({ page }: { page: PageOf }) {
  const ticket = keyOf(page);
  return ticket && <Card key={ticket} page={page} ticket={ticket} />;
}
