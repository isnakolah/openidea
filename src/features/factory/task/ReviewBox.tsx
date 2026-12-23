/** The box under a review: it asks the Reviewer, or writes on the pull request. */
import { useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import { isFixed } from "../board/model";
import { recorded } from "../shared/attachments";
import { postOnPullRequest } from "../shared/comments";
import { useAddedFiles, useImprove, Where, WriteBox } from "../shared/WriteBox";
import { act, refused, setDraft, useFactory } from "../store";
import { TO_REVIEWER } from "./review";
import styles from "./ReviewPage.module.css";

type To = "reviewer" | "pullRequest";

/** Whether the factory took it. */
async function send(task: number, to: To, text: string, files: readonly string[]): Promise<boolean> {
  if (to === "pullRequest") return postOnPullRequest(task, text);
  try {
    const proof = await recorded({ files: [...files], images: [] });
    return !!(await act({ type: "post", task, text: `${TO_REVIEWER}${text}`, replyTo: null, proof, pin: null }));
  } catch (e) {
    refused("The file could not be added", e);
    return false;
  }
}

export function ReviewBox({
  task,
  pr,
  beforeSend,
}: {
  task: number;
  pr: number;
  /** Called before the words go; what it returns is called once they are on the page. */
  beforeSend: () => () => void;
}) {
  const tx = useTx();
  const place = `review:${task}`;
  const text = useFactory((s) => s.drafts[place] ?? "");
  const off = useFactory((s) => s.factory != null && isFixed(s.factory));
  const reviewer = useFactory(
    (s) => s.factory?.members.some((m) => m.role === "reviewer" && m.state !== "gone") ?? false,
  );
  const [picked, setPicked] = useState<To>("reviewer");
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const focus = () => field.current?.focus();
  const own = useState<string | null>(null);
  const improving = useImprove(place, own, focus);
  const { files, chips, add, clear } = useAddedFiles(focus);
  const to = reviewer ? picked : "pullRequest";
  const hint = off
    ? tx("The factory can't be reached. Your words stay here")
    : improving.busy
      ? tx("Claude is improving it. Escape stops it")
      : to === "reviewer"
        ? tx("Goes to the Reviewer. Nothing is posted")
        : files.length
          ? tx("Files go only to the Reviewer")
          : tx("Posts on the pull request as you");
  const canSend = !off && !sending && !improving.busy && !!text.trim() && (to === "reviewer" || !files.length);
  const submit = async () => {
    if (!canSend) return;
    setSending(true);
    const show = beforeSend();
    const sent = await send(task, to, text.trim(), files);
    setSending(false);
    if (sent) {
      setDraft(place, "");
      clear();
      own[1](null);
    }
    focus();
    show();
  };
  return (
    <WriteBox
      className={styles.compose}
      fieldRef={field}
      text={text}
      placeholder={
        to === "reviewer" ? tx("Ask the Reviewer about this pull request") : tx`Comment on pull request ${pr}`
      }
      hint={hint}
      area={{ onChange: (e) => setDraft(place, e.target.value) }}
      added={chips}
      onAdd={() => void add()}
      addOff={to === "reviewer" ? null : "Files go only to the Reviewer"}
      improving={improving}
      improves
      sending={sending}
      canSend={canSend}
      onSend={() => void submit()}
      tools={
        reviewer && (
          <Where
            to={to}
            all={[
              { id: "reviewer", label: tx("The Reviewer, Here"), icon: "people" },
              { id: "pullRequest", label: tx`Pull Request ${pr}`, icon: "toolwindow-pull-requests" },
            ]}
            short={to === "reviewer" ? tx("Reviewer") : tx`PR ${pr}`}
            label={tx("Where this comment goes")}
            onPick={(next) => {
              setPicked(next);
              requestAnimationFrame(focus);
            }}
          />
        )
      }
    />
  );
}
