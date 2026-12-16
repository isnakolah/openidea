"""Build the committed request trace agent (Java 8 bytecode), or test it: python3 build.py [--test].

Compiles against the ASM jar of build-dependencies.sha256, taken from the local Maven repository
(MAVEN_REPO, default ~/.m2/repository), and packs it under another name: the app may have its own.
--test runs tests/Sample.java, a stand-in servlet container, driver and logger, with the agent."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import zipfile

root = Path(__file__).resolve().parent
repo = Path(os.environ.get("MAVEN_REPO", Path.home() / ".m2" / "repository"))
java_home = os.environ.get("JAVA_HOME")
# The same length, so a class file stays valid when its names are replaced.
ASM, OWN = b"org/objectweb/asm", b"ai/openidea/trasm"
MANIFEST = "Manifest-Version: 1.0\r\nPremain-Class: ai.openidea.trace.Agent\r\n\r\n"


def tool(name):
    return str(Path(java_home) / "bin" / name) if java_home else name


def build(out, scratch):
    digest, path = (root / "build-dependencies.sha256").read_text().split()
    asm = repo / path
    if hashlib.sha256(asm.read_bytes()).hexdigest() != digest:
        sys.exit(f"{asm}: SHA-256 mismatch")
    classes = Path(scratch) / "classes"
    sources = sorted((root / "src").rglob("*.java"))
    subprocess.run([tool("javac"), "--release", "8", "-encoding", "UTF-8", "-g:source,lines", "-Xlint:-options",
                    "-cp", str(asm), "-d", str(classes), *map(str, sources)], check=True)
    files = {p.relative_to(classes).as_posix(): p.read_bytes() for p in classes.rglob("*.class")}
    with zipfile.ZipFile(asm) as jar:
        for name in jar.namelist():
            if name.startswith("org/objectweb/asm/") and name.endswith(".class") and "/signature/" not in name:
                files[name] = jar.read(name)
    files["META-INF/LICENSE-asm.txt"] = (root / "LICENSE-asm.txt").read_bytes()
    with zipfile.ZipFile(out, "w") as jar:
        for name, data in [("META-INF/MANIFEST.MF", MANIFEST.encode()), *sorted(files.items())]:
            entry = zipfile.ZipInfo(name.replace(ASM.decode(), OWN.decode()), (2026, 1, 1, 0, 0, 0))
            data = data.replace(ASM, OWN) if name.endswith(".class") else data
            jar.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)


def check(jar, scratch):
    project = Path(scratch).resolve() / "my project"
    sources = project / "src" / "main" / "java"
    classes = project / "build" / "classes"
    for file in (root / "tests").rglob("*.java"):
        target = sources / file.relative_to(root / "tests")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(file.read_text())
    subprocess.run([tool("javac"), "-encoding", "UTF-8", "-g", "-d", str(classes), *map(str, sources.rglob("*.java"))], check=True)
    trace = project / "trace.jsonl"
    run = subprocess.run([tool("java"), f"-javaagent:{jar}", "-cp", str(classes), "sample.Sample"],
                         env={**os.environ, "OPENIDEA_TRACE_FILE": str(trace), "OPENIDEA_TRACE_ROOT": str(project)},
                         capture_output=True, text=True)
    assert run.returncode == 0, run.stdout + run.stderr
    assert run.stdout == "served\nthrew no luck\nserved\n", run.stdout
    lines = [json.loads(line) for line in trace.read_text().splitlines()]
    assert lines[0]["kind"] == "start", lines
    mine = [line for line in lines if line["trace"] == "1" * 32]
    other = [line for line in lines if not line["trace"] and line["kind"] != "start"]
    assert len(lines) == 1 + len(mine) + 2 + 1, lines  # the second request; of the one without a trace id, only its end
    assert len(other) == 1 and other[0]["kind"] == "request", other
    assert [other[0][k] for k in ("method", "path", "agent", "status")] == ["POST", "/todos/7", "curl/8", 201], other
    sql = [line for line in mine if line["kind"] == "sql"]
    # Once each, though `executeQuery` calls `execute` in the driver.
    assert [line["text"] for line in sql] == ["select * from todo where id = ?", "select * from nope"], sql
    assert sql[0]["file"] == str(sources / "sample" / "Sample.java") and sql[0]["line"] > 1, sql
    assert sql[1]["error"] == "no such table", sql
    logs = [line for line in mine if line["kind"] == "log"]
    assert [(line["level"], line["text"]) for line in logs] == [("Warning", 'making "a todo"\n✓')], logs
    request = mine[-1]
    assert request["status"] == 201 and request["text"] == "/todos/{id}" and request["ms"] >= 0, request
    failed = [line for line in lines if line["trace"] == "2" * 32]
    assert failed[0]["level"] == "Error" and "no luck" in failed[0]["error"], failed
    # The container's error page is the same request: one answer, with its status and the first route.
    assert (failed[1]["status"], failed[1]["text"]) == (500, "/boom"), failed
    print("ok")


with tempfile.TemporaryDirectory() as scratch:
    jar = Path(scratch) / "agent.jar" if "--test" in sys.argv[1:] else root / "openidea-request-trace.jar"
    build(jar, scratch)
    if "--test" in sys.argv[1:]:
        check(jar, scratch)
