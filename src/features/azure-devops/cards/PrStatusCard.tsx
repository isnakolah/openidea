/**
 * The `prStatus` card: the pull request's state, each reviewer's vote, the branch policies and
 * statuses, the latest push, and the open threads, each a link that opens the editor at its
 * line. Live data of the current branch's pull request wins over what the agent wrote.
 */
import clsx from "clsx";
import { useState } from "react";
import type { AdoThread } from "@/platform/ipc";
import type { CardNamedStatus } from "@/platform/ipc";
import { formatPrettyDay } from "@/platform/dateFormat";
import { tx, useTx } from "@/platform/i18n";
import { openExternalUrl } from "@/platform/openUrl";
import { ChatCardFrame } from "@/workbench/ChatCard";
import type { ChatCardProps } from "@/workbench/contributions";
import { fixedFileThreads, openFileThreads, pushedCommit, useBranchPr } from "../data/branchPr";
import {
  cardPrId,
  checkStateText,
  checkTone,
  shortSha,
  sortedPolicies,
  sortedReviewers,
  voteText,
  wordTone,
  type Tone,
} from "./model";
import { openPrTab } from "../pr/open";
import { openThread } from "./open";
import styles from "./Cards.module.css";

interface PrStatusData {
  pr?: { id?: string; url?: string };
  status?: string | null;
  votes?: CardNamedStatus[];
  policies?: CardNamedStatus[];
  latestPush?: string | null;
}

const TONE: Record<Tone, string | undefined> = {
  good: styles.good,
  bad: styles.bad,
  pending: styles.pending,
  neutral: undefined,
};

function Dot({ tone }: { tone: Tone }) {
  return <span className={clsx(styles.dot, TONE[tone])} aria-hidden="true" />;
}

/** Fixed threads listed before "Show all". */
const FIXED_SHOWN = 3;

/** Threads on files, each its `file:line` link (opens the editor at the thread) and its first line. */
function ThreadRows({ threads, root }: { threads: readonly AdoThread[]; root: string | null }) {
  return (
    <ul className={styles.rows}>
      {threads.map((th) => {
        const a = th.anchor!;
        const line = a.right?.line ?? a.left?.line ?? 0;
        const name = a.path.split("/").pop();
        return (
          <li key={th.id} className={styles.row}>
            <button
              type="button"
              className={clsx(styles.link, styles.mono)}
              title={tx("Open the thread in the editor")}
              disabled={!root}
              onClick={() => root && void openThread(`${root}/${a.path}`, line, th.id)}
            >
              {`${name}:${line + 1}`}
            </button>
            <span className={styles.quote}>{th.comments[0]?.content.split("\n")[0] ?? ""}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** "3 threads fixed · pushed 216a37c5", the threads, and Show all when there are more. */
function FixedThreads({ threads, root, pushed }: { threads: AdoThread[]; root: string | null; pushed: string | null }) {
  const t = useTx();
  const [all, setAll] = useState(false);
  if (!threads.length) return null;
  const n = threads.length;
  const head = n === 1 ? t("1 thread fixed") : tx`${n} threads fixed`;
  const shown = all ? threads : threads.slice(0, FIXED_SHOWN);
  return (
    <>
      <p className={styles.sectionHead}>{pushed ? tx`${head} · pushed ${pushed}` : head}</p>
      <ThreadRows threads={shown} root={root} />
      {n > FIXED_SHOWN && (
        <button type="button" className={styles.link} aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? t("Show fewer") : tx`Show all ${n}`}
        </button>
      )}
    </>
  );
}

const day = (iso: string) => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? "" : formatPrettyDay(ms);
};

export function PrStatusCard(props: ChatCardProps) {
  const t = useTx();
  const data = (props.card.data ?? {}) as PrStatusData;
  const id = cardPrId(props.card);
  const live = useBranchPr((s) => (id !== null && s.pr?.pr.id === id ? s : null));
  if (id === null) return <>{props.fallback}</>;
  const pr = live?.pr ?? null;
  const url = pr?.pr.webUrl ?? data.pr?.url ?? null;
  const state = pr
    ? [
        t(
          pr.pr.isDraft
            ? "Draft"
            : pr.pr.status === "active"
              ? "Active"
              : pr.pr.status === "completed"
                ? "Completed"
                : "Abandoned",
        ),
        pr.pr.mergeStatus === "conflicts"
          ? t("conflicts")
          : pr.pr.mergeStatus === "succeeded"
            ? t("no conflicts")
            : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : (data.status ?? null);
  const latest = live?.iterations?.at(-1);
  const threads = openFileThreads(live?.threads ?? null);
  const count = threads.length;
  const root = live?.root ?? null;

  const reviewers = pr ? pr.pr.reviewers.length : (data.votes ?? []).length;
  const approved = pr
    ? pr.pr.reviewers.filter((r) => r.vote > 0).length
    : (data.votes ?? []).filter((v) => wordTone(v.status) === "good").length;
  const rejected = pr
    ? pr.pr.reviewers.some((r) => r.vote < 0)
    : (data.votes ?? []).some((v) => wordTone(v.status) === "bad");
  const completed = pr ? pr.pr.status === "completed" : /^complete/i.test(data.status ?? "");

  return (
    <ChatCardFrame
      props={props}
      title={tx`Pull request ${id}`}
      figure={reviewers > 0 && !completed ? tx`${approved} of ${reviewers} approved` : state}
      tone={completed ? "good" : rejected ? "warn" : "none"}
      icon={completed || rejected ? undefined : "toolwindow-pull-requests"}
      buttons={[
        {
          id: "open",
          label: t("Open in editor"),
          kind: "link",
          run: () => void openPrTab(id),
        },
        ...(url
          ? [
              {
                id: "web",
                label: t("Open on Azure DevOps"),
                kind: "link" as const,
                run: () => void openExternalUrl(url),
              },
            ]
          : []),
      ]}
    >
      {state && <p className={styles.text}>{state}</p>}
      <p className={styles.sectionHead}>{t("Votes")}</p>
      <ul className={styles.rows}>
        {pr
          ? sortedReviewers(pr.pr.reviewers).map((r) => (
              <li key={r.identity.id} className={styles.row}>
                <Dot tone={r.vote > 0 ? "good" : r.vote < 0 ? "bad" : "neutral"} />
                <span>
                  <span className={styles.strong}>{r.identity.displayName}</span>
                  {": "}
                  {t(voteText(r.vote))}
                  {r.isRequired && <span className={styles.muted}>{` · ${t("required")}`}</span>}
                </span>
              </li>
            ))
          : (data.votes ?? []).map((v) => (
              <li key={v.name} className={styles.row}>
                <Dot tone={wordTone(v.status)} />
                <span>
                  <span className={styles.strong}>{v.name}</span>
                  {`: ${v.status}`}
                </span>
              </li>
            ))}
      </ul>
      {(live?.checks || (data.policies?.length ?? 0) > 0) && (
        <>
          <p className={styles.sectionHead}>{t("Checks")}</p>
          <ul className={styles.rows}>
            {live?.checks
              ? [
                  ...sortedPolicies(live.checks.policies).map((p) => (
                    <li key={p.id} className={styles.row}>
                      <Dot tone={p.expired ? "pending" : checkTone(p.state)} />
                      <span>
                        <span className={styles.strong}>{p.name}</span>
                        {`: ${t(checkStateText(p.state, p.expired))}`}
                        {!p.blocking && <span className={styles.muted}>{` · ${t("optional")}`}</span>}
                      </span>
                    </li>
                  )),
                  ...live.checks.statuses.map((s) => (
                    <li key={`s${s.id}`} className={styles.row}>
                      <Dot tone={checkTone(s.state)} />
                      <span>
                        <span className={styles.strong}>{s.name}</span>
                        {`: ${s.description || t(checkStateText(s.state))}`}
                      </span>
                    </li>
                  )),
                ]
              : (data.policies ?? []).map((p) => (
                  <li key={p.name} className={styles.row}>
                    <Dot tone={wordTone(p.status)} />
                    <span>
                      <span className={styles.strong}>{p.name}</span>
                      {`: ${p.status}`}
                    </span>
                  </li>
                ))}
          </ul>
        </>
      )}
      {(latest || data.latestPush) && (
        <p className={styles.text}>
          <span className={styles.muted}>{t("Latest push")}</span>{" "}
          {latest ? (
            <>
              <span className={styles.mono}>{shortSha(latest.sourceCommit ?? pushedCommit(live!))}</span>
              {` · ${day(latest.createdAt)}`}
              {latest.description && ` · ${latest.description}`}
            </>
          ) : (
            data.latestPush
          )}
        </p>
      )}
      {live && (
        <>
          <FixedThreads
            threads={fixedFileThreads(live.threads ?? null)}
            root={root}
            pushed={latest ? shortSha(latest.sourceCommit ?? pushedCommit(live)) : null}
          />
          <p className={styles.sectionHead}>{threads.length === 1 ? t("1 open thread") : tx`${count} open threads`}</p>
          {threads.length > 0 && <ThreadRows threads={threads} root={root} />}
        </>
      )}
    </ChatCardFrame>
  );
}
