/** The design's comparison of three kinds: the same card, proof and conversation; only the result differs. */
import type { ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import type { Proof, TaskCard } from "@/platform/ipc";
import { Icon } from "@/ui";
import { registerEditorKind } from "@/workbench/contributions";
import { Card } from "../board/Card";
import { openTab } from "../board/tabs";
import { MessageView, ProofChip } from "../shared/Message";
import { coinPicture } from "./coin";
import { at, team } from "./people";
import { landed, message } from "./table";
import { proof } from "./task-parts";
import { checkoutPicture } from "./task-pictures";
import styles from "./kindsTwo.module.css";

const KIND = "factory.sample.kinds";

const asImage = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

interface Column {
  project: string;
  what: string;
  card: TaskCard;
  tab: string;
  icon: string;
  picture: string | null;
  proof: Proof;
  said: string;
  time: string;
}

const people = ["Builder-1", "Tester-1"];
const columns: Column[] = [
  {
    project: "Table for Two",
    what: "a web app",
    card: landed(42, 7, 4.1, at("10:58"), { people }),
    tab: "Browser",
    icon: "web",
    picture: asImage(checkoutPicture("B")),
    proof: proof("kinds-pay", "recording", "Paying at 375 px", "Recording · 0:38"),
    said: "@Lead Six of six passed. Here is the proof.",
    time: "10:55",
  },
  {
    project: "Coin Run",
    what: "a game",
    card: landed(7, 3, 0.7, at("14:31"), { title: "Score 10 per coin", size: "small", people }),
    tab: "Game",
    icon: "run",
    picture: coinPicture({ width: 390, height: 274, score: 30, taken: 3 }),
    proof: proof("kinds-coins", "recording", "Three coins, score 30", "Played clip · 0:14"),
    said: "@Lead Three of three passed. Three coins, score 30.",
    time: "14:30",
  },
  {
    project: "Postcode Lookup",
    what: "a service with no screen",
    card: landed(4, 2, 0.4, at("16:13"), { title: "Unknown postcode gives 404", size: "small", people }),
    tab: "Requests",
    icon: "api-flow",
    picture: null,
    proof: proof("kinds-404", "request", "GET /postcodes/ZZ99 gives 404", "Request and response · 12 ms"),
    said: "@Lead Two of two passed. An unknown postcode gives 404.",
    time: "16:12",
  },
];

const provides = [
  "The board and its five columns",
  "One conversation per task",
  "Lead, Builders and independent Testers",
  "Candidates, checks and rounds",
  "Versions you can restore",
  "Limits for cost, memory and disk",
];
const adds = [
  "Its result tab: Browser, Game, Requests",
  "Its runner: what starts it, and where",
  "Its proof: a recording, a played clip, a request and its response",
  "Its own words inside its tab, such as Playtester",
];

const RESPONSE =
  'GET /postcodes/ZZ99\n\n404 Not found · 12 ms\n{\n  "error": "unknown postcode",\n  "postcode": "ZZ99"\n}';

function Kinds() {
  const tx = useTx();
  const row = (name: string, detail: string, cell: (c: Column) => ReactNode) => (
    <>
      <div className={styles.head}>
        <b>{name}</b>
        <span>{detail}</span>
      </div>
      {columns.map((c) => (
        <div key={c.project}>{cell(c)}</div>
      ))}
    </>
  );
  return (
    <div className={styles.page}>
      <h1>One factory, any kind of software</h1>
      <p>
        Read across: the card, the proof and the conversation work the same way. Only the result tab changes with the
        kind.
      </p>
      <div className={styles.grid}>
        {row("", "", (c) => (
          <span className={styles.project}>
            <b>{c.project}</b> {c.what}
          </span>
        ))}
        {row("Board card", "the same everywhere", (c) => (
          <Card card={c.card} now={c.card.sinceMs} />
        ))}
        {row("Result tab", "the one tab that differs", (c) => (
          <div className={styles.result}>
            <header>
              <span>{tx("Work")}</span>
              <span>{tx("Plan")}</span>
              <b>
                <Icon name={c.icon} size={14} /> {c.tab}
              </b>
            </header>
            {c.picture ? <img src={c.picture} alt={`${c.project}: ${c.card.title}`} /> : <pre>{RESPONSE}</pre>}
          </div>
        ))}
        {row("Proof", "made by a Tester, recorded by the factory", (c) => (
          <ProofChip proof={c.proof} />
        ))}
        {row("Conversation", "the same everywhere", (c) => (
          <MessageView
            message={message(`kinds-${c.card.id}`, "Tester-1", at(c.time), c.said, { kind: "handoff" })}
            members={team}
          />
        ))}
      </div>
      <div className={styles.parts}>
        {[
          { title: "The factory provides, for every kind", items: provides },
          { title: "A kind adds", items: adds },
        ].map(({ title, items }) => (
          <section key={title}>
            <h2>{title}</h2>
            <ul>
              {items.map((item) => (
                <li key={item}>
                  <Icon name="check" size={14} /> {item}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

export async function openKinds() {
  registerEditorKind({ kind: KIND, component: Kinds, title: () => "Kinds", singleton: true });
  await openTab(KIND);
}
