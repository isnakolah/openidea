// @vitest-environment node
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe.runIf(process.platform === "darwin")("Windows deployment runner", () => {
  let cwd: string;
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), "OpenIDEA Windows test "));
    copyFileSync(join(import.meta.dirname, "publish.sh"), join(cwd, "publish.sh"));
    writeFileSync(join(cwd, "My Project.csproj"), "<Project/>");
    for (const command of ["dotnet", "wine"]) {
      const path = join(cwd, command);
      writeFileSync(path, '#!/bin/bash\necho "$0" >> commands.log\nexit 37\n');
      chmodSync(path, 0o755);
    }
    writeFileSync(join(cwd, "commands.log"), "");
  });
  afterEach(() => rmSync(cwd, { recursive: true, force: true }));

  function run(framework = "net10.0") {
    return spawnSync("/bin/bash", ["publish.sh", "run", "My Project.csproj", framework], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, HOME: cwd, PATH: `${cwd}:/usr/bin:/bin` },
    });
  }

  it("propagates a publish failure without starting Wine", () => {
    expect(run().status).toBe(37);
    expect(readFileSync(join(cwd, "commands.log"), "utf8")).toBe(join(cwd, "dotnet") + "\n");
  });

  it("fails closed when bundled resources are missing", () => {
    writeFileSync(join(cwd, "wine.sha256"), "0".repeat(64) + "\n");
    expect(run().stderr).toContain("Incomplete bundled Windows resources");
    expect(readFileSync(join(cwd, "commands.log"), "utf8")).toBe("");
  });

  it("checks compatibility and bundled Wine before extraction", () => {
    copyFileSync(join(import.meta.dirname, "environment.sh"), join(cwd, "environment.sh"));
    writeFileSync(join(cwd, "wine.tar.gz"), "invalid");
    writeFileSync(join(cwd, "wine.sha256"), "0".repeat(64) + "\n");
    const supported =
      process.arch === "arm64" &&
      Number(spawnSync("/usr/bin/sw_vers", ["-productVersion"], { encoding: "utf8" }).stdout.split(".")[0]) >= 27;
    expect(run().stderr).toContain(supported ? "checksum mismatch" : "requires Apple silicon");
    expect(readFileSync(join(cwd, "commands.log"), "utf8")).toBe("");
  });

  it("rejects invalid frameworks before creating an output path", () => {
    expect(run("../../net10.0").stderr).toContain("Invalid project or target framework");
    expect(readFileSync(join(cwd, "commands.log"), "utf8")).toBe("");
  });
});
