/**
 * The short Markdown of a card (what & why, criteria, questions): paragraphs and list lines with
 * `code`, **bold**, *italic*, links and Jira keys (linked to the issue). Not a full renderer:
 * cards hold short text, and the ticket tab shows the whole description.
 */
import { openExternalUrl } from "@/platform/openUrl";
import { Fragment, type ReactNode } from "react";
import { browseUrl } from "../site";
import { keyed } from "./ticketData";
import styles from "./TicketCard.module.css";

const TOKEN =
  /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\)|<https?:\/\/[^>\s]+>|https?:\/\/[^\s)]+|\b[A-Z][A-Z0-9_]+-\d+\b|\*[^*\s][^*]*\*)/g;

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      className={styles.link}
      href={href}
      onClick={(e) => {
        e.preventDefault();
        void openExternalUrl(href);
      }}
    >
      {children}
    </a>
  );
}

export function inlineNodes(text: string, base: string | null): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const tok = m[0];
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const k = `${at}`;
    if (tok.startsWith("`"))
      out.push(
        <code key={k} className={styles.code}>
          {tok.slice(1, -1)}
        </code>,
      );
    else if (tok.startsWith("**")) out.push(<strong key={k}>{tok.slice(2, -2)}</strong>);
    else if (tok.startsWith("[")) {
      const mid = tok.indexOf("](");
      out.push(
        <ExternalLink key={k} href={tok.slice(mid + 2, -1)}>
          {tok.slice(1, mid)}
        </ExternalLink>,
      );
    } else if (tok.startsWith("<"))
      out.push(
        <ExternalLink key={k} href={tok.slice(1, -1)}>
          {tok.slice(1, -1)}
        </ExternalLink>,
      );
    else if (tok.startsWith("http"))
      out.push(
        <ExternalLink key={k} href={tok}>
          {tok}
        </ExternalLink>,
      );
    else if (tok.startsWith("*")) out.push(<em key={k}>{tok.slice(1, -1)}</em>);
    else {
      const url = browseUrl(tok, base);
      out.push(
        url ? (
          <ExternalLink key={k} href={url}>
            <span className={styles.code}>{tok}</span>
          </ExternalLink>
        ) : (
          tok
        ),
      );
    }
    last = at + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Paragraphs split at blank lines; list markers kept as text, one line each. */
export function InlineText({ text, base }: { text: string; base: string | null }) {
  const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim());
  return (
    <div className={styles.text}>
      {keyed(paragraphs).map((p) => (
        <p key={p.key}>
          {keyed(p.value.split("\n")).map((line, j) => (
            <Fragment key={line.key}>
              {j > 0 && <br />}
              {inlineNodes(line.value.replace(/^\s*[-*+]\s+/, "• "), base)}
            </Fragment>
          ))}
        </p>
      ))}
    </div>
  );
}
