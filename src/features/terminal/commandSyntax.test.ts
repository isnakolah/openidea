import { describe, expect, it } from "vitest";
import { tokenizeCommand, type CommandTokenKind } from "./commandSyntax";

const tokens = (text: string) =>
  tokenizeCommand(text).map((t) => [text.slice(t.start, t.end), t.kind] as [string, CommandTokenKind]);

describe("tokenizeCommand", () => {
  it("colours the command from the design", () => {
    const cmd =
      'command -v psql || export PATH="$(brew --prefix libpq)/bin:$PATH"; PGPASSWORD=$(az account get-access-token --resource-type oss-rdbms --query accessToken -o tsv) psql "host=db port=5432" -c "select current_user, version();" 2>&1 | head -5';
    expect(tokens(cmd)).toEqual([
      ["command", "command"],
      ["-v", "flag"],
      ["||", "operator"],
      ["export", "command"],
      ["PATH", "variable"],
      ['"$(brew --prefix libpq)/bin:$PATH"', "string"],
      [";", "operator"],
      ["PGPASSWORD", "variable"],
      ["$(", "operator"],
      ["az", "command"],
      ["--resource-type", "flag"],
      ["--query", "flag"],
      ["-o", "flag"],
      [")", "operator"],
      ["psql", "command"],
      ['"host=db port=5432"', "string"],
      ["-c", "flag"],
      ['"select current_user, version();"', "string"],
      ["2>&1", "operator"],
      ["|", "operator"],
      ["head", "command"],
      ["-5", "flag"],
    ]);
  });

  it("colours variables, single quotes, redirections and comments", () => {
    expect(tokens("echo $HOME ${USER} 'a b' > out.txt # note")).toEqual([
      ["echo", "command"],
      ["$HOME", "variable"],
      ["${USER}", "variable"],
      ["'a b'", "string"],
      [">", "operator"],
      ["# note", "comment"],
    ]);
    expect(tokens("FOO=1 BAR=2 make -j8 && ./run")).toEqual([
      ["FOO", "variable"],
      ["BAR", "variable"],
      ["make", "command"],
      ["-j8", "flag"],
      ["&&", "operator"],
      ["./run", "command"],
    ]);
  });

  it("survives unterminated strings and odd input", () => {
    expect(tokens('git commit -m "wip')).toEqual([
      ["git", "command"],
      ["-m", "flag"],
      ['"wip', "string"],
    ]);
    expect(tokens("")).toEqual([]);
    expect(tokens("   ")).toEqual([]);
    expect(tokens("a\\ b c")).toEqual([["a\\ b", "command"]]);
  });
});
