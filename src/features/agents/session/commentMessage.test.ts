import { describe, expect, it } from "vitest";
import { commentCards } from "./commentMessage";

const MESSAGE = [
  "@docs/adr/0007-transactional-outbox.md",
  "",
  "Comment on docs/adr/0007-transactional-outbox.md › 4. The dispatcher (thread t-1):",
  "> exponential from 5 seconds, doubling,",
  "> up to ten attempts",
  "@Claude say how long ten attempts take",
  "",
  "Comment on src/User.cs › line 40 (thread t-2):",
  "rename this",
  "",
  "Handle this through the IDE's tools (edit the file), then reply in each thread with comment_reply.",
  "",
  "exponential from 5 seconds, doubling,",
].join("\n");

describe("commentCards", () => {
  it("reads each thread's place, quote and comment, and drops the text written for the agent", () => {
    expect(commentCards(MESSAGE)).toEqual([
      {
        threadId: "t-1",
        where: "0007-transactional-outbox.md › 4. The dispatcher",
        quote: "exponential from 5 seconds, doubling, up to ten attempts",
        text: "@Claude say how long ten attempts take",
      },
      { threadId: "t-2", where: "User.cs › line 40", quote: "", text: "rename this" },
    ]);
  });

  it("leaves ordinary messages alone", () => {
    expect(commentCards("Comment on this function please")).toBeNull();
  });
});
