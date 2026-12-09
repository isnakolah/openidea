import { describe, expect, it } from "vitest";
import { commandFailureDraft, isCommandFailure } from "./commandFailure";

describe("commandFailureDraft", () => {
  it("puts the command, directory and output into the draft", () => {
    const draft = commandFailureDraft({
      command: "psql -c 'select 1'",
      exitCode: 2,
      output: ["", "psql: error: connection failed", ""],
      cwd: "/work",
    });
    expect(draft).toBe(
      [
        "This command failed with exit code 2. Help me find out why.",
        "```sh\npsql -c 'select 1'\n```",
        "Directory: /work",
        "```\npsql: error: connection failed\n```",
      ].join("\n\n"),
    );
  });

  it("checks the action argument", () => {
    expect(isCommandFailure({ command: "x", exitCode: 1, output: [] })).toBe(true);
    expect(isCommandFailure({ command: "x" })).toBe(false);
    expect(isCommandFailure(null)).toBe(false);
  });
});
