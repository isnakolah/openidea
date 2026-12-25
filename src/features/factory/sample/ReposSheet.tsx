/** How a factory works with several repositories, on one sheet: what it knows, the brief, and where a task lives. */
import { Fragment, type ReactNode } from "react";
import { Icon } from "@/ui";
import { RoleFace } from "@/ui/RoleFace";
import { registerEditorKind } from "@/workbench/contributions";
import { openTab } from "../board/tabs";
import { ConnectionMark } from "../manage/repositories/marks";
import styles from "./reposSheet.module.css";

const KIND = "factory.sample.repositories";

type Tone = "ok" | "info" | "test" | "warn" | "quiet";

const Row = ({ icon, tone = "quiet", children }: { icon: string; tone?: Tone; children: ReactNode }) => (
  <li>
    <span className={styles.icon} data-tone={tone}>
      <Icon name={icon} size={14} />
    </span>
    <span>{children}</span>
  </li>
);

const Box = ({ title, text, children }: { title: string; text?: string; children: ReactNode }) => (
  <section className={styles.box}>
    <h2>{title}</h2>
    {text && <p>{text}</p>}
    {children}
  </section>
);

const Arrow = () => (
  <span className={styles.arrow} aria-hidden="true">
    <Icon name="arrow-right" size={16} />
  </span>
);

const rules = (
  <>
    <Icon name="settings" size={14} />
    Rules, no model
  </>
);
const STEPS: readonly (readonly [who: ReactNode, title: string, text: string])[] = [
  [rules, "Read home", "Addresses it calls, events, packages, pipelines, settings."],
  [rules, "Find who that is", "Names are matched with the Git host. You tick the list once."],
  [rules, "Read the neighbours", "From a copy of their own, read only. Both ends are joined."],
  [
    <>
      <RoleFace role="architect" size={16} />
      Architect
    </>,
    "Read what is left",
    "What it is for, where things are, names built in code.",
  ],
  [
    <>
      <RoleFace role="reviewer" size={16} />
      Second reader
    </>,
    "Check the doubtful",
    "Only connections seen from one end. It is not told the first answer.",
  ],
];

const PARTS = [
  ["CRT-831", "shared-contracts"],
  ["CRT-832", "orders"],
  ["CRT-833", "kitchen-screen"],
] as const;

const Repository = ({ name, look }: { name: string; look?: "home" | "far" }) => (
  <span className={styles.chip} data-look={look}>
    <Icon name="repository" size={14} />
    {name}
  </span>
);

function Sheet() {
  return (
    <div className={styles.page} data-repos-sheet="">
      <header>
        <Icon name="repository" size={16} />
        <h1>One factory, several repositories</h1>
        <p>The agents learn which repositories yours works with. Each task then works in its own.</p>
      </header>
      <div className={styles.three}>
        <Box
          title="What they know"
          text="One page, Repositories. A short record of each, and every connection with the line of code at both ends."
        >
          <ul>
            {(
              [
                ["both", "Both ends read"],
                ["half", "One end read"],
                ["you", "You said so. It stays until you change it"],
                ["none", "No owner found. It stays in sight"],
              ] as const
            ).map(([mark, words]) => (
              <li key={mark}>
                <span className={styles.icon}>
                  <ConnectionMark mark={mark} />
                </span>
                <span>{words}</span>
              </li>
            ))}
          </ul>
        </Box>
        <Box title="A brief before work" text="Which repositories a ticket needs, and why. Each gets one word.">
          <ul>
            <Row icon="edit" tone="info">
              Changes here
            </Row>
            <Row icon="code-link" tone="test">
              Affected, check it
            </Row>
            <Row icon="download" tone="ok">
              Reuse from here
            </Row>
            <Row icon="minus">Not affected</Row>
            <Row icon="lock" tone="warn">
              Could not be read
            </Row>
          </ul>
        </Box>
        <Box
          title="One task, one repository"
          text="A task is its repository, its worktree and its own pull request, never a branch name. A ticket that needs three gets three sub-tasks in Jira."
        >
          <span className={styles.key}>CRT-820</span>
          <ul>
            {PARTS.map(([key, name]) => (
              <li key={key}>
                <span className={styles.icon}>
                  <Icon name="sub-task" size={14} />
                </span>
                <span className={styles.key}>{key}</span>
                <Icon name="repository" size={12} />
                <span>{name}</span>
              </li>
            ))}
          </ul>
        </Box>
      </div>
      <Box title="How they learn it">
        <div className={styles.steps}>
          {STEPS.map(([who, title, text], i) => (
            <Fragment key={title}>
              {i > 0 && <Arrow />}
              <div className={styles.step}>
                <span className={styles.who}>
                  <b>{i + 1}</b>
                  {who}
                </span>
                <strong>{title}</strong>
                <p>{text}</p>
              </div>
            </Fragment>
          ))}
        </div>
        <div className={styles.far}>
          <Repository name="orders" look="home" />
          <span>home, read in full</span>
          <Arrow />
          <Repository name="payments" />
          <Repository name="notify" />
          <span>neighbours, read in full</span>
          <Arrow />
          <Repository name="loyalty" look="far" />
          <span>one step further: a name, until a ticket leads there. It stops here.</span>
        </div>
      </Box>
      <div className={styles.four}>
        <Box title="Starts by itself">
          <ul>
            <Row icon="check" tone="ok">
              One repository, and the evidence is clear
            </Row>
            <Row icon="check" tone="ok">
              A new neighbour joins the list, read only
            </Row>
            <Row icon="undo">Each is one line with Undo</Row>
          </ul>
        </Box>
        <Box title="Waits for you">
          <ul>
            <Row icon="bell" tone="warn">
              Several repositories change
            </Row>
            <Row icon="bell" tone="warn">
              Something it needs has no owner, or could not be read
            </Row>
            <Row icon="bell" tone="warn">
              The first work in a repository
            </Row>
          </ul>
        </Box>
        <Box title="Stays true">
          <ul>
            <Row icon="refresh">Changed files are read again after a fetch or a landing, and before a brief</Row>
            <Row icon="idea">What a Builder learns goes back</Row>
            <Row icon="api-person">What you correct wins</Row>
          </ul>
        </Box>
        <Box title="Stays yours">
          <ul>
            <Row icon="file">Plain files beside the factory’s others. Committing them is your choice</Row>
            <Row icon="board-columns">One window, one board, one Lead</Row>
            <Row icon="lock">No worktree is deleted when a check of it fails</Row>
            <Row icon="repository">Home alone: one line, nothing else</Row>
          </ul>
        </Box>
      </div>
    </div>
  );
}

export async function openReposSheet() {
  registerEditorKind({ kind: KIND, component: Sheet, title: () => "Repositories", singleton: true });
  await openTab(KIND);
}
