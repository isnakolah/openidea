import { describe, expect, it } from "vitest";
import { shellBlock, shellBlockLines, shellBlockTitle } from "./shellBlock";

describe("shellBlock", () => {
  it("takes each line of a shell block as a command", () => {
    expect(shellBlock("bash", "git fetch\ngit switch main\n")).toEqual({
      kind: "posix",
      commands: ["git fetch", "git switch main"],
    });
    for (const lang of ["sh", "zsh", "shell", "Bash", "bash title=x"])
      expect(shellBlock(lang, "make")?.commands).toEqual(["make"]);
  });

  it("refuses blocks of other languages", () => {
    expect(shellBlock("ts", "git status")).toBeNull();
    expect(shellBlock("json", "{}")).toBeNull();
    expect(shellBlock("mermaid", "flowchart TD")).toBeNull();
  });

  it("drops blank lines and whole-line comments between commands", () => {
    expect(shellBlock("bash", "# fetch first\ngit fetch\n\n  # then\ngit pull")?.commands).toEqual([
      "git fetch",
      "git pull",
    ]);
  });

  it("strips prompts and drops output lines", () => {
    const block = "$ git status\nOn branch main\nnothing to commit\n% ls\nREADME.md";
    expect(shellBlock("console", block)?.commands).toEqual(["git status", "ls"]);
    expect(shellBlock("bash", "$ pnpm install\n$ pnpm test")?.commands).toEqual(["pnpm install", "pnpm test"]);
    expect(shellBlock("terminal", "$ make\nok")?.commands).toEqual(["make"]);
  });

  it("keeps backslash continuations together", () => {
    const code = "docker run \\\n  --rm \\\n  alpine\necho done";
    expect(shellBlock("bash", code)?.commands).toEqual(["docker run \\\n  --rm \\\n  alpine", "echo done"]);
  });

  it("keeps lines ending in a pipe or && with the next", () => {
    expect(shellBlock("sh", "git log |\n  head\nls")?.commands).toEqual(["git log |\n  head", "ls"]);
    expect(shellBlock("sh", "make &&\n  make test")?.commands).toEqual(["make &&\n  make test"]);
  });

  it("does not continue a line ending in an escaped backslash", () => {
    expect(shellBlock("bash", "echo a\\\\\necho b")?.commands).toEqual(["echo a\\\\", "echo b"]);
  });

  it("keeps a heredoc with its command, blank lines and comments included", () => {
    const code = "cat > notes.txt <<'EOF'\nfirst\n\n# not a comment\nEOF\nls";
    expect(shellBlock("bash", code)?.commands).toEqual([
      "cat > notes.txt <<'EOF'\nfirst\n\n# not a comment\nEOF",
      "ls",
    ]);
    expect(shellBlock("bash", "cat <<-END\n\tx\n\tEND\npwd")?.commands).toEqual(["cat <<-END\n\tx\n\tEND", "pwd"]);
    expect(shellBlock("bash", "cat <<<word\nls")?.commands).toEqual(["cat <<<word", "ls"]);
  });

  it("keeps a heredoc after a prompt, and continuation lines of a prompt line", () => {
    const code = "$ git commit -F- <<EOF\nFix it\nEOF\n[main 123abc] Fix it\n$ ls \\\n  -la\ntotal 0";
    expect(shellBlock("console", code)?.commands).toEqual(["git commit -F- <<EOF\nFix it\nEOF", "ls \\\n  -la"]);
  });

  it("takes untagged blocks that read as commands", () => {
    expect(shellBlock(null, "git switch -c feature/x\npnpm install")?.commands).toEqual([
      "git switch -c feature/x",
      "pnpm install",
    ]);
    expect(shellBlock("", "./gradlew build")?.commands).toEqual(["./gradlew build"]);
    expect(shellBlock(null, "$ anything --goes\noutput")?.commands).toEqual(["anything --goes"]);
  });

  it("refuses untagged blocks that read as code or prose", () => {
    expect(shellBlock(null, "const x = 1;")).toBeNull();
    expect(shellBlock(null, "git status\nthen look at the output")).toBeNull();
    expect(shellBlock(null, Array.from({ length: 30 }, () => "ls").join("\n"))).toBeNull();
  });

  it("refuses a console block without prompts unless it reads as commands", () => {
    expect(shellBlock("console", "error: something failed")).toBeNull();
    expect(shellBlock("console", "npm test")?.commands).toEqual(["npm test"]);
  });

  it("refuses empty blocks", () => {
    expect(shellBlock("bash", "")).toBeNull();
    expect(shellBlock("bash", "# only a comment\n")).toBeNull();
  });

  it("reads PowerShell prompts and backtick continuations", () => {
    expect(shellBlock("powershell", "PS C:\\repo> Get-ChildItem `\n  -Recurse\nfoo\nPS> dir")).toEqual({
      kind: "powershell",
      commands: ["Get-ChildItem `\n  -Recurse", "dir"],
    });
  });

  it("normalises Windows line endings", () => {
    expect(shellBlock("bash", "ls\r\npwd\r\n")?.commands).toEqual(["ls", "pwd"]);
  });
});

describe("shellBlockTitle", () => {
  it("names the tab after the first command", () => {
    expect(shellBlockTitle(shellBlock("bash", "git fetch\nls")!)).toBe("git fetch");
    expect(shellBlockTitle(shellBlock("bash", "docker run \\\n --rm x")!)).toBe("docker run");
  });

  it("shortens a long first command", () => {
    const title = shellBlockTitle(shellBlock("bash", `echo ${"x".repeat(80)}`)!);
    expect(title.length).toBeLessThanOrEqual(32);
    expect(title.endsWith("…")).toBe(true);
  });
});

describe("shellBlockLines", () => {
  it("types each line of each command in order", () => {
    expect(shellBlockLines(shellBlock("bash", "cat <<EOF\na\nEOF\nls")!)).toEqual(["cat <<EOF", "a", "EOF", "ls"]);
  });
});
