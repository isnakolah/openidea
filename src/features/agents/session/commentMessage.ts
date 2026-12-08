/**
 * A message the comments feature queued for the agent ("Comment on <file> › <section> (thread <id>):",
 * the quote as `> ` lines, then the comment), shown in the conversation as quoted cards rather than
 * the text written for the agent (its references, instructions and repeated quotes).
 */
export interface CommentCard {
  threadId: string;
  /** "0007-transactional-outbox.md › 4. The dispatcher" */
  where: string;
  quote: string;
  text: string;
}

const HEAD = /^Comment on (.+) \(thread ([^)\s]+)\):$/;

export function commentCards(message: string): CommentCard[] | null {
  const lines = message.split("\n");
  const at = (i: number) => lines[i] ?? "";
  const cards: CommentCard[] = [];
  for (let i = 0; i < lines.length; i++) {
    const head = HEAD.exec(at(i));
    if (!head) continue;
    const quote: string[] = [];
    const text: string[] = [];
    let j = i + 1;
    for (; j < lines.length && at(j).startsWith("> "); j++) quote.push(at(j).slice(2));
    for (; j < lines.length && at(j).trim() !== "" && !HEAD.test(at(j)); j++) text.push(at(j));
    cards.push({
      threadId: head[2] ?? "",
      where: shortWhere(head[1] ?? ""),
      quote: quote.join(" "),
      text: text.join("\n"),
    });
    i = j - 1;
  }
  return cards.length ? cards : null;
}

/** The file's name and the section path, without the folders before it. */
function shortWhere(where: string): string {
  const [file = "", ...section] = where.split(" › ");
  const name = file.split(/[\\/]/).pop() ?? file;
  return [name, ...section].join(" › ");
}
