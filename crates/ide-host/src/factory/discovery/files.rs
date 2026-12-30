//! What the project's own files say: its stack, checks, documents and notes in the code.

use crate::factory::checks;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::setup::{Command, DocFact, Evidence, NoteFact, ProjectFacts, is_secret_file, scrub, short};
use ide_factory::{FollowedFile, SetupDesign};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::Path;

const MOST_FILES: usize = 40_000;
const MOST_BYTES: u64 = 512 * 1024;
const MOST_NOTES: usize = 300;
const MOST_DOCS: usize = 60;

/// Every file worth reading, with `/`, and whether some were left out.
#[derive(Default)]
pub(in crate::factory) struct Listing {
    pub paths: Vec<String>,
    pub cut: bool,
    /// Files that hold secrets: named, never opened.
    pub secrets: usize,
}

/// Folders with nothing of the project's own work in them.
fn stays_closed(name: &str) -> bool {
    matches!(
        name,
        ".git" | "node_modules" | "target" | "dist" | "build" | ".venv" | "venv" | "vendor" | ".openidea" | ".idea"
    )
}

/// Folders of samples and tests, and of what others or a tool wrote.
const NOT_ITS_OWN: &[&str] = &[
    "fixture",
    "fixtures",
    "__fixtures__",
    "testdata",
    "test-data",
    "test",
    "tests",
    "__tests__",
    "e2e",
    "sample",
    "samples",
    "example",
    "examples",
    "template",
    "templates",
    "third_party",
    "third-party",
    "generated",
    "__generated__",
];

/// Whether what is in one of `folders` says nothing about the project itself.
fn is_not_its_own(folders: &str) -> bool {
    folders.split('/').any(|f| {
        let f = f.to_lowercase();
        stays_closed(&f) || NOT_ITS_OWN.contains(&f.as_str()) || f.ends_with("_template")
    })
}

/// Folders of documentation and of written-out pages, beside those that stay closed.
const WRITTEN_OUT: &[&str] = &["docs", "doc", "coverage", "out", "storybook-static"];

pub(in crate::factory) fn list(root: &Path, cancel: &CancellationToken) -> IdeResult<Listing> {
    let mut out = Listing::default();
    let walk = ignore::WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .filter_entry(|e| !stays_closed(&e.file_name().to_string_lossy()))
        .build();
    for entry in walk.flatten() {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        let Ok(rest) = entry.path().strip_prefix(root) else { continue };
        let path = rest.to_string_lossy().replace('\\', "/");
        if is_secret_file(&path) {
            out.secrets += 1;
            continue;
        }
        if out.paths.len() == MOST_FILES {
            out.cut = true;
            break;
        }
        out.paths.push(path);
    }
    out.paths.sort();
    Ok(out)
}

/// A text file of reasonable size; never one that holds secrets.
pub(in crate::factory) fn text(root: &Path, path: &str) -> Option<String> {
    if is_secret_file(path) {
        return None;
    }
    let full = root.join(path);
    if std::fs::metadata(&full).ok()?.len() > MOST_BYTES {
        return None;
    }
    let bytes = std::fs::read(full).ok()?;
    (!bytes.iter().take(8000).any(|b| *b == 0)).then(|| String::from_utf8_lossy(&bytes).into_owned())
}

fn name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

// ---------------------------------------------------------------------------------------------
// The stack and its checks

const PACKAGES: &[(&str, &str)] = &[
    ("typescript", "TypeScript"),
    ("react", "React"),
    ("next", "Next.js"),
    ("vue", "Vue"),
    ("nuxt", "Nuxt"),
    ("svelte", "Svelte"),
    ("@angular/core", "Angular"),
    ("astro", "Astro"),
    ("vite", "Vite"),
    ("express", "Express"),
    ("fastify", "Fastify"),
    ("@nestjs/core", "NestJS"),
    ("hono", "Hono"),
    ("electron", "Electron"),
    ("@tauri-apps/api", "Tauri"),
    ("react-native", "React Native"),
    ("prisma", "Prisma"),
    ("vitest", "Vitest"),
    ("jest", "Jest"),
    ("@playwright/test", "Playwright"),
];
const PAGES: &[&str] = &["React", "Next.js", "Vue", "Nuxt", "Svelte", "Angular", "Astro", "Vite", "Electron", "Tauri"];

const LANGUAGES: &[(&str, &[&str])] = &[
    ("C#", &["cs", "razor", "cshtml"]),
    ("TypeScript", &["ts", "tsx", "mts", "cts"]),
    ("JavaScript", &["js", "jsx", "mjs", "cjs"]),
    ("Vue", &["vue"]),
    ("Svelte", &["svelte"]),
    ("Rust", &["rs"]),
    ("Go", &["go"]),
    ("Python", &["py"]),
    ("Java", &["java"]),
    ("Kotlin", &["kt", "kts"]),
    ("F#", &["fs"]),
    ("Ruby", &["rb"]),
    ("PHP", &["php"]),
    ("Swift", &["swift"]),
    ("Dart", &["dart"]),
    ("C++", &["cc", "cpp", "cxx", "hpp"]),
    ("C", &["c", "h"]),
    ("Godot", &["gd"]),
    ("Elixir", &["ex", "exs"]),
];
/// Files a quick look counts.
const MOST_LOOKED_AT: usize = 20_000;

/// The languages most of the code is in, the largest first. Opens no file.
pub(super) fn languages(root: &Path, cancel: &CancellationToken) -> IdeResult<Vec<String>> {
    let mut counts = vec![0_usize; LANGUAGES.len()];
    let walk = ignore::WalkBuilder::new(root)
        .require_git(false)
        .filter_entry(|e| !stays_closed(&e.file_name().to_string_lossy()))
        .build();
    for entry in walk.flatten().take(MOST_LOOKED_AT) {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        let Some(end) = entry.path().extension().map(|e| e.to_string_lossy().to_lowercase()) else { continue };
        if let Some(i) = LANGUAGES.iter().position(|(_, ends)| ends.contains(&end.as_str())) {
            counts[i] += 1;
        }
    }
    let most = counts.iter().copied().max().unwrap_or(0);
    let mut found: Vec<(usize, &str)> = counts
        .into_iter()
        .zip(LANGUAGES)
        // A settings file in another language does not make it one of the project's.
        .filter(|(n, _)| *n > 0 && n * 10 >= most)
        .map(|(n, (name, _))| (n, *name))
        .collect();
    found.sort_by_key(|(n, _)| std::cmp::Reverse(*n));
    Ok(found.into_iter().take(3).map(|(_, name)| name.to_owned()).collect())
}

/// Whether the project's work goes out through pull requests in Azure DevOps.
pub(super) fn by_pull_request(root: &Path) -> bool {
    let workflow = ide_workspace::workflow::Workflow::load(root).ok().flatten();
    if workflow.is_some_and(|w| w.azure_devops.is_some()) {
        return true;
    }
    crate::factory::git::text(root, &["config", "--get", "remote.origin.url"])
        .is_ok_and(|url| ide_azure_devops::parse_remote(url.trim()).is_some())
}

/// How a design book that is there says Built is filled.
fn designed(root: &Path) -> Option<SetupDesign> {
    let book = ide_design::read(root).ok()??.book;
    book.built_said.then_some(SetupDesign { by: book.built_by, capture: book.capture })
}

pub(super) fn facts(root: &Path, listing: &Listing) -> ProjectFacts {
    let mut p = ProjectFacts {
        name: root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        pull_requests: by_pull_request(root),
        capture: crate::factory::design::capture_command(root),
        design: designed(root),
        ..Default::default()
    };
    // The nearest to the root speaks for the project; a monorepo's parts add to the stack.
    // A sample or a test speaks for neither.
    let its_own = |p: &str| p.rsplit_once('/').is_none_or(|(folders, _)| !is_not_its_own(folders));
    let mut manifests: Vec<&String> =
        listing.paths.iter().filter(|p| p.matches('/').count() <= 3 && its_own(p)).collect();
    manifests.sort_by_key(|p| p.matches('/').count());
    let has = |file: &str| listing.paths.binary_search_by(|p| p.as_str().cmp(file)).is_ok();
    // The first file that says each.
    let mut game: Option<&String> = None;
    let mut pages: Option<&String> = None;
    let mut code: Option<&String> = None;
    let mut packed: Option<&String> = None;
    // How deep the nearest one lies that says what is built. How it is packed doesn't.
    let mut nearest: Option<usize> = None;
    for path in manifests {
        let depth = path.matches('/').count();
        let at_root = depth == 0;
        let is_nearest = nearest.is_none_or(|n| n >= depth);
        let file = name(path);
        let mut stack = |what: &str| {
            if what == "Docker" {
                packed.get_or_insert(path);
            } else {
                nearest.get_or_insert(depth);
                code.get_or_insert(path);
            }
            if !p.stack.iter().any(|s| s == what) {
                p.stack.push(what.to_owned());
            }
        };
        match file {
            "package.json" => {
                let Some(json) = text(root, path).and_then(|t| serde_json::from_str::<Value>(&t).ok()) else {
                    continue;
                };
                if at_root && let Some(name) = json["name"].as_str().filter(|n| !n.is_empty()) {
                    p.name = name.rsplit('/').next().unwrap_or(name).to_owned();
                }
                for (package, title) in PACKAGES {
                    if json["dependencies"].get(package).is_some() || json["devDependencies"].get(package).is_some() {
                        stack(title);
                        if PAGES.contains(title) {
                            pages.get_or_insert(path);
                        }
                    }
                }
                if at_root {
                    let run = ["pnpm-lock.yaml", "yarn.lock", "bun.lockb", "bun.lock"].iter().find(|l| has(l));
                    let run = match run {
                        Some(&"pnpm-lock.yaml") => "pnpm",
                        Some(&"yarn.lock") => "yarn",
                        Some(_) => "bun run",
                        None => "npm run",
                    };
                    for script in json["scripts"].as_object().into_iter().flat_map(|s| s.keys()) {
                        let word = script.split(':').next().unwrap_or(script);
                        let checks = matches!(word, "test" | "e2e" | "lint" | "typecheck" | "check");
                        if checks && script != "test" && !script.contains("watch") {
                            p.tests.push(Command { command: format!("{run} {script}"), from: path.clone() });
                        }
                    }
                }
            }
            "Cargo.toml" => stack("Rust"),
            "go.mod" => stack("Go"),
            "pyproject.toml" | "requirements.txt" => {
                stack("Python");
                let read = text(root, path).unwrap_or_default().to_lowercase();
                for (word, title) in [("django", "Django"), ("fastapi", "FastAPI"), ("flask", "Flask")] {
                    if read.contains(word) {
                        stack(title);
                    }
                }
            }
            "pom.xml" => stack("Java"),
            "build.gradle" | "build.gradle.kts" => stack(if file.ends_with("kts") { "Kotlin" } else { "Java" }),
            "Gemfile" => stack("Ruby"),
            "composer.json" => stack("PHP"),
            "pubspec.yaml" => stack("Flutter"),
            "Package.swift" => stack("Swift"),
            "project.godot" => {
                stack("Godot");
                if is_nearest {
                    game.get_or_insert(path);
                }
            }
            "Dockerfile" => stack("Docker"),
            "index.html" => {
                if !path.split('/').any(|f| WRITTEN_OUT.contains(&f.to_lowercase().as_str())) {
                    pages.get_or_insert(path);
                }
            }
            _ if file.ends_with(".csproj") => stack("C#"),
            "Makefile" | "justfile" if at_root => {
                let run = if file == "justfile" { "just" } else { "make" };
                for line in text(root, path).unwrap_or_default().lines() {
                    let target = line.split(':').next().unwrap_or_default().trim();
                    if line.contains(':') && (matches!(target, "check" | "lint") || (target == "test" && run == "just"))
                    {
                        p.tests.push(Command { command: format!("{run} {target}"), from: path.clone() });
                    }
                }
            }
            _ => {}
        }
    }
    // The same one a landing runs.
    if let Some(all) = checks::test_command(root) {
        p.tests.insert(0, Command { command: all.command, from: all.from });
    }
    let decided = [("game", game), ("web", pages), ("service", code.or(packed))];
    if let Some((kind, path)) = decided.into_iter().find_map(|(kind, path)| Some((kind, path?))) {
        (p.kind, p.kind_from) = (kind.into(), path.clone());
    }
    p.ci = listing
        .paths
        .iter()
        .filter(|f| {
            (f.starts_with(".github/workflows/") && (f.ends_with(".yml") || f.ends_with(".yaml")))
                || matches!(
                    f.as_str(),
                    ".gitlab-ci.yml"
                        | "azure-pipelines.yml"
                        | "Jenkinsfile"
                        | ".circleci/config.yml"
                        | "bitbucket-pipelines.yml"
                        | ".travis.yml"
                )
        })
        .cloned()
        .collect();
    p.areas = areas(listing.paths.iter().map(String::as_str));
    p.protected = protected(&listing.paths);
    p
}

/// Folders that hold the code, most files (or changes) first.
pub(super) fn areas<'a>(paths: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    for path in paths {
        let mut parts = path.split('/');
        let (Some(first), Some(second)) = (parts.next(), parts.next()) else { continue };
        if first.starts_with('.') || matches!(first, "docs" | "doc") {
            continue;
        }
        let deeper = parts.next().is_some();
        let nested =
            matches!(first, "src" | "packages" | "apps" | "crates" | "lib" | "internal" | "services") && deeper;
        *counts.entry(if nested { format!("{first}/{second}") } else { first.to_owned() }).or_default() += 1;
    }
    let mut all: Vec<(String, usize)> = counts.into_iter().collect();
    all.sort_by_key(|area| std::cmp::Reverse(area.1));
    all.into_iter().take(12).map(|(folder, _)| folder).collect()
}

/// Paths only the person should change, as folders and files.
fn protected(paths: &[String]) -> Vec<String> {
    const WORDS: &[&str] = &[
        "payment",
        "payments",
        "billing",
        "checkout",
        "stripe",
        "deploy",
        "deployment",
        "infra",
        "terraform",
        "secrets",
        "auth",
    ];
    let mut out: Vec<String> = Vec::new();
    for path in paths {
        let mut at = 0;
        for part in path.split('/') {
            at += part.len() + 1;
            let stem = part.split('.').next().unwrap_or(part).to_lowercase();
            if !WORDS.contains(&stem.as_str()) || part.contains(".test.") {
                continue;
            }
            let found = if at > path.len() { path.clone() } else { format!("{}**", &path[..at]) };
            if !out.iter().any(|o| *o == found || o.strip_suffix("**").is_some_and(|dir| found.starts_with(dir))) {
                out.push(found);
            }
            break;
        }
    }
    if paths.iter().any(|p| p.starts_with(".github/workflows/")) {
        out.push(".github/workflows/**".into());
    }
    out.truncate(12);
    out
}

// ---------------------------------------------------------------------------------------------
// Documents and notes

pub(super) fn docs(root: &Path, listing: &Listing, cancel: &CancellationToken) -> IdeResult<(Vec<DocFact>, usize)> {
    let mut paths: Vec<&String> = listing
        .paths
        .iter()
        .filter(|p| {
            let lower = p.to_lowercase();
            let file = name(&lower);
            (file.ends_with(".md") || file.ends_with(".mdx") || file == "readme" || file == "todo.txt")
                && !lower.starts_with(".agents/")
                && !lower.starts_with(".claude/")
                && !matches!(file, "license.md" | "code_of_conduct.md" | "changelog.md" | "security.md")
        })
        .collect();
    // The README, then plans, then the rest near the root.
    paths.sort_by_key(|p| {
        let lower = p.to_lowercase();
        let plan = ["readme", "todo", "roadmap", "plan"].iter().position(|w| name(&lower).starts_with(w));
        (p.matches('/').count().min(2), plan.unwrap_or(9), p.len())
    });
    let left = paths.len().saturating_sub(MOST_DOCS);
    let mut out = Vec::new();
    for path in paths.into_iter().take(MOST_DOCS) {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        if let Some(text) = text(root, path) {
            let mut doc = doc(path, &text);
            // What it says still counts, only not as work to do.
            if !speaks_of_work(path) {
                doc.open.clear();
                doc.lines.clear();
                doc.done.clear();
            }
            out.push(doc);
        }
    }
    Ok((out, left))
}

/// Words that make the name of a document, or a heading, one about trying the product out.
const TRYING: &[&str] = &["test", "tests", "testing", "tested", "qa", "smoke", "verify", "verification"];

fn words(text: &str) -> impl Iterator<Item = String> + '_ {
    text.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).map(str::to_lowercase)
}

/// Whether the open items of a document can be the project's own work: not in a folder of samples,
/// tests or what others or a tool wrote, and not in a test document or a form to fill in.
fn speaks_of_work(path: &str) -> bool {
    let lower = path.to_lowercase();
    let (folders, file) = lower.rsplit_once('/').unwrap_or(("", &lower));
    let is_form = |word: &str| matches!(word, "template" | "templates");
    !is_not_its_own(folders) && !words(file).any(|w| TRYING.contains(&w.as_str()) || is_form(&w))
}

/// Whether an unticked line says what somebody should see ("The menu shows the allergens"), not what
/// is to be made. `tried`: it stands under a heading about testing.
fn is_check(item: &str, tried: bool) -> bool {
    const MAKES: &[&str] = &[
        "add",
        "build",
        "change",
        "create",
        "document",
        "drop",
        "fix",
        "implement",
        "improve",
        "move",
        "refactor",
        "remove",
        "rename",
        "replace",
        "support",
        "update",
        "write",
    ];
    const SEEN: &[&str] = &[
        "appear", "appears", "displays", "finds", "finishes", "lists", "opens", "passes", "remains", "renders",
        "restores", "shows", "stays", "updates", "work", "works",
    ];
    let words: Vec<String> = words(item).collect();
    if words.first().is_none_or(|w| MAKES.contains(&w.as_str())) {
        return false;
    }
    // "A page that shows the tips" is something to make.
    let seen = words.windows(2).any(|w| SEEN.contains(&w[1].as_str()) && !matches!(w[0].as_str(), "that" | "which"));
    tried || seen
}

/// Fewer unticked lines than this are never taken for a list of checks.
const FEWEST_CHECKS: usize = 3;

fn doc(path: &str, text: &str) -> DocFact {
    let mut d = DocFact { path: path.into(), ..Default::default() };
    let mut code = false;
    let mut paragraph = String::new();
    // Under a heading such as "TODO" a plain list is open work as well.
    let mut listed = says_open(name(path).split('.').next().unwrap_or_default());
    // How deep the heading about testing is that the line stands under, also through smaller ones.
    let mut tried: Option<usize> = None;
    let mut checks = 0;
    for (n, line) in (1_u32..).zip(scrub(text).lines()) {
        let nested = line.starts_with([' ', '\t']);
        let line = line.trim();
        if line.starts_with("```") {
            code = !code;
            continue;
        }
        if code {
            continue;
        }
        let item = line.trim_start_matches(['-', '*', '+']).trim_start();
        if item.len() < line.len() {
            if let Some(open) = item.strip_prefix("[ ] ") {
                checks += usize::from(is_check(open, tried.is_some()));
                d.open.push(short(open, 160));
                d.lines.push(n);
                continue;
            }
            if let Some(done) = item.strip_prefix("[x] ").or_else(|| item.strip_prefix("[X] ")) {
                d.done.push(short(done, 160));
                continue;
            }
            // A struck-out item is done or given up, and a nested one explains its parent.
            let plain = ["- ", "* ", "+ "].iter().any(|mark| line.starts_with(mark)) && !item.starts_with("~~");
            if listed && plain && !nested {
                d.open.push(short(item, 160));
                d.lines.push(n);
                continue;
            }
        }
        if let Some(heading) = line.strip_prefix('#') {
            let depth = line.chars().take_while(|c| *c == '#').count();
            if tried.is_none_or(|at| depth <= at) {
                tried = words(heading).any(|w| TRYING.contains(&w.as_str())).then_some(depth);
            }
            listed = says_open(heading.trim_start_matches('#'));
            if d.title.is_empty() {
                d.title = short(heading.trim_start_matches('#'), 120);
            }
            if !paragraph.is_empty() && d.text.is_empty() {
                d.text = short(&paragraph, 400);
            }
        } else if line.is_empty() {
            if !paragraph.is_empty() && d.text.is_empty() {
                d.text = short(&paragraph, 400);
            }
        } else if d.text.is_empty() && !line.starts_with(['<', '!', '|', '[', '>', '-', '*']) {
            paragraph.push(' ');
            paragraph.push_str(line);
        }
    }
    if d.text.is_empty() {
        d.text = short(&paragraph, 400);
    }
    if d.title.is_empty() {
        d.title = name(path).to_owned();
    }
    if checks >= FEWEST_CHECKS && checks * 2 > d.open.len() {
        d.open.clear();
        d.lines.clear();
        d.done.clear();
    }
    d.open.truncate(60);
    d.lines.truncate(60);
    d.done.truncate(60);
    d
}

/// What everybody who works here is asked to keep to: instructions and decisions, or the README
/// when there are none.
pub(super) fn follows(root: &Path) -> Vec<FollowedFile> {
    const FILES: &[&str] = &["CLAUDE.md", "AGENTS.md", ".github/copilot-instructions.md", "CONTRIBUTING.md"];
    const FOLDERS: &[&str] = &["docs/decisions", "docs/adr", "docs/architecture/decisions", "doc/adr", "adr"];
    let mut texts: Vec<String> = Vec::new();
    let mut out: Vec<FollowedFile> = Vec::new();
    for path in FILES {
        let Some(text) = text(root, path).filter(|t| !t.trim().is_empty()) else { continue };
        // Often the same file under another name.
        if !texts.contains(&text) {
            out.extend(followed(root, path));
            texts.push(text);
        }
    }
    out.extend(FOLDERS.iter().filter_map(|path| followed(root, path)).filter(|f| f.items.is_some_and(|n| n > 0)));
    if out.is_empty() {
        out.extend(followed(root, "README.md"));
    }
    out
}

/// One file with its lines, or a folder with its documents; `None` when it can't be read as text.
pub(super) fn followed(root: &Path, path: &str) -> Option<FollowedFile> {
    let at = root.join(path);
    let (lines, items) = if at.is_dir() {
        let documents = std::fs::read_dir(&at).ok()?.flatten().filter(|e| {
            let name = e.file_name().to_string_lossy().to_lowercase();
            name.ends_with(".md") || name.ends_with(".mdx")
        });
        (None, Some(documents.count() as u32))
    } else {
        (Some(text(root, path)?.lines().count() as u32), None)
    };
    Some(FollowedFile { path: path.into(), lines, items, skill: false })
}

/// Whether a heading or file name announces work that is not done.
fn says_open(title: &str) -> bool {
    let title = title.trim().trim_end_matches(':').to_lowercase();
    matches!(
        title.as_str(),
        "todo" | "todos" | "to do" | "to-do" | "backlog" | "next" | "next steps" | "what's next" | "remaining work"
    )
}

/// Notes left in the code, and how many files were not read because of their size.
pub(super) fn notes(
    root: &Path,
    listing: &Listing,
    mut progress: impl FnMut(u32, u32),
    cancel: &CancellationToken,
) -> IdeResult<(Vec<NoteFact>, usize)> {
    let code: Vec<&String> = listing.paths.iter().filter(|p| is_code(p)).collect();
    let mut out = Vec::new();
    let mut unread = 0;
    for (i, path) in code.iter().enumerate() {
        if cancel.is_cancelled() {
            return Err(IdeError::cancelled());
        }
        if i % 500 == 0 {
            progress(i as u32, code.len() as u32);
        }
        let Some(text) = text(root, path) else {
            unread += 1;
            continue;
        };
        for (n, line) in text.lines().enumerate() {
            if let Some(note) = note(line) {
                out.push(NoteFact { path: (*path).clone(), line: n as u32, text: note, from: String::new() });
                if out.len() == MOST_NOTES {
                    return Ok((out, unread + code.len() - i - 1));
                }
            }
        }
    }
    Ok((out, unread))
}

fn is_code(path: &str) -> bool {
    const EXT: &[&str] = &[
        "rs", "ts", "tsx", "js", "jsx", "mjs", "cjs", "vue", "svelte", "py", "go", "java", "kt", "kts", "cs", "rb",
        "php", "swift", "c", "h", "cc", "cpp", "hpp", "m", "dart", "gd", "scala", "sh", "sql", "css", "scss", "html",
        "ex", "exs", "lua", "zig",
    ];
    path.rsplit_once('.').is_some_and(|(_, e)| EXT.contains(&e)) && !path.contains(".min.")
}

/// "Retry once" of `// TODO(sam): Retry once`; only inside a comment.
fn note(line: &str) -> Option<String> {
    let at = ["TODO", "FIXME", "HACK"].iter().filter_map(|w| line.find(w).map(|at| (at, w.len()))).min()?;
    let before = line[..at.0].trim();
    let comment = ["//", "#", "--", "/*", "*", "<!--", ";", "%", "\"\"\""]
        .iter()
        .any(|c| before.ends_with(c) || before.starts_with(c));
    let rest = &line[at.0 + at.1..];
    // A word of its own, not TODOS or a string.
    if !comment || rest.starts_with(|c: char| c.is_alphanumeric() || c == '_') {
        return None;
    }
    let rest = match rest.strip_prefix('(') {
        Some(named) => named.split_once(')').map_or("", |(_, r)| r),
        None => rest,
    };
    let rest = rest.trim_start_matches([':', '-', ' ']).trim_end_matches("*/").trim_end_matches("-->");
    let text = short(rest, 160);
    (text.chars().count() >= 4).then_some(text)
}

/// The areas people really work in come from the history when there is one.
pub(super) fn areas_from_history(e: &mut Evidence) {
    let changed: Vec<&str> = e.commits.iter().take(500).flat_map(|c| &c.files).map(String::as_str).collect();
    if changed.len() >= 20 {
        let used = areas(changed.into_iter());
        // A folder that is gone holds no code now.
        let now = std::mem::take(&mut e.project.areas);
        let mut kept: Vec<String> = used.into_iter().filter(|a| now.contains(a)).collect();
        kept.extend(now.into_iter().filter(|a| !kept.contains(a)).collect::<Vec<_>>());
        e.project.areas = kept;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_goes_out_by_pull_request_where_the_project_uses_azure_devops() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        crate::factory::git::text(root, &["init", "-q"]).unwrap();
        assert!(!by_pull_request(root));
        std::fs::create_dir_all(root.join(".openidea")).unwrap();
        std::fs::write(
            root.join(".openidea/workflow.toml"),
            "version = 1\n[azure_devops]\norg = \"example\"\nproject = \"orders\"\nrepo = \"orders\"\n",
        )
        .unwrap();
        assert!(by_pull_request(root));
        std::fs::remove_file(root.join(".openidea/workflow.toml")).unwrap();
        let origin = "https://example@dev.azure.com/example/orders/_git/orders";
        crate::factory::git::text(root, &["remote", "add", "origin", origin]).unwrap();
        assert!(by_pull_request(root));
        crate::factory::git::text(root, &["remote", "set-url", "origin", "https://github.com/a/b.git"]).unwrap();
        assert!(!by_pull_request(root));
    }

    /// The kind and the stack of a project with these files.
    fn read_as(files: &[(&str, &str)]) -> (String, Vec<String>) {
        let p = facts_of(files);
        (p.kind, p.stack)
    }

    fn facts_of(files: &[(&str, &str)]) -> ProjectFacts {
        let dir = tempfile::tempdir().unwrap();
        for (path, text) in files {
            let at = dir.path().join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        }
        facts(dir.path(), &list(dir.path(), &CancellationToken::new()).unwrap())
    }

    #[test]
    fn the_file_that_decided_the_kind_is_kept() {
        let react = r#"{"dependencies":{"react":"19"}}"#;
        let godot = ("game/project.godot", "");
        for (files, kind, from) in [
            (vec![godot, ("Dockerfile", ""), ("game/Game.csproj", "")], "game", "game/project.godot"),
            (vec![("Cargo.toml", ""), ("package.json", react), ("index.html", "")], "web", "index.html"),
            (vec![("Cargo.toml", ""), ("site/package.json", react)], "web", "site/package.json"),
            (vec![("Dockerfile", ""), ("api/go.mod", ""), ("api/jobs/Cargo.toml", "")], "service", "api/go.mod"),
            (vec![("Dockerfile", "")], "service", "Dockerfile"),
            (vec![("README.md", "")], "", ""),
        ] {
            let p = facts_of(&files);
            assert_eq!((p.kind.as_str(), p.kind_from.as_str()), (kind, from), "{files:?}");
        }
    }

    fn says(kind: &str, stack: &[&str]) -> (String, Vec<String>) {
        (kind.into(), stack.iter().map(|s| (*s).to_owned()).collect())
    }

    #[test]
    fn a_sample_or_a_test_does_not_speak_for_the_project() {
        let package = r#"{"dependencies":{"react":"19"},"devDependencies":{"typescript":"5"}}"#;
        let ide = [
            ("Cargo.toml", ""),
            ("package.json", package),
            ("index.html", ""),
            ("fixtures/godot-csharp/project.godot", ""),
            ("fixtures/godot-csharp/Game.csproj", ""),
        ];
        assert_eq!(read_as(&ide), says("web", &["Rust", "TypeScript", "React"]));
        let rust = ("Cargo.toml", "");
        for other in [
            "examples/demo/project.godot",
            "fixtures/site/index.html",
            "orders/tests/site/index.html",
            "Samples/Shop/index.html",
            "fixtures/java-maven/pom.xml",
        ] {
            assert_eq!(read_as(&[rust, (other, "")]), says("service", &["Rust"]), "{other}");
        }
        assert_eq!(read_as(&[("fixtures/godot/project.godot", "")]), says("", &[]), "also when nothing else speaks");
    }

    #[test]
    fn a_game_is_one_when_nothing_nearer_to_the_root_says_otherwise() {
        let rust = ("Cargo.toml", "");
        assert_eq!(read_as(&[("project.godot", "")]), says("game", &["Godot"]));
        assert_eq!(read_as(&[("project.godot", ""), rust]), says("game", &["Rust", "Godot"]), "both at the root");
        assert_eq!(read_as(&[("game/project.godot", "")]), says("game", &["Godot"]));
        assert_eq!(read_as(&[("game/project.godot", ""), ("api/go.mod", "")]), says("game", &["Go", "Godot"]));
        // A part adds to the stack all the same.
        assert_eq!(read_as(&[rust, ("viewer/project.godot", "")]), says("service", &["Rust", "Godot"]));

        // How it is packed and called says nothing about what it is.
        let packed = [("Dockerfile", ""), ("Makefile", "test:\n"), ("justfile", "test:\n"), ("game/project.godot", "")];
        assert_eq!(read_as(&packed), says("game", &["Docker", "Godot"]));
    }

    #[test]
    fn a_page_makes_it_web_unless_it_was_written_out() {
        let rust = ("Cargo.toml", "");
        for page in ["index.html", "public/index.html", "crates/shop/pages/index.html"] {
            assert_eq!(read_as(&[rust, (page, "")]), says("web", &["Rust"]), "{page}");
        }
        assert_eq!(read_as(&[("site/index.html", "")]), says("web", &[]));
        let express = ("package.json", r#"{"dependencies":{"express":"5"}}"#);
        assert_eq!(read_as(&[express, ("public/index.html", "")]), says("web", &["Express"]));
        for page in
            ["docs/index.html", "docs/site/index.html", "coverage/index.html", "web/storybook-static/index.html"]
        {
            assert_eq!(read_as(&[rust, (page, "")]), says("service", &["Rust"]), "{page}");
        }
        let pages = r#"{"dependencies":{"react":"19"}}"#;
        assert_eq!(read_as(&[rust, ("web/package.json", pages)]), says("web", &["Rust", "React"]));
    }

    #[test]
    fn a_note_is_only_one_in_a_comment() {
        assert_eq!(note("  // TODO(sam): retry once"), Some("retry once".into()));
        assert_eq!(note("# FIXME - wrong for leap years"), Some("wrong for leap years".into()));
        assert_eq!(note("let s = \"TODO: nope\";"), None);
        assert_eq!(note("// TODOS are listed below"), None);
        assert_eq!(note("/* HACK: password=hunter2hunter2 */"), Some("password=(removed)".into()));
    }

    #[test]
    fn a_document_gives_its_boxes_and_first_words() {
        let d = doc(
            "README.md",
            "# Table for Two\n\n![logo](x)\nBook a table\nwithout calling.\n\n## Next\n- [ ] Waiting list\n- [x] Booking form\n",
        );
        assert_eq!((d.title.as_str(), d.text.as_str()), ("Table for Two", "Book a table without calling."));
        assert_eq!((d.open, d.done), (vec!["Waiting list".to_owned()], vec!["Booking form".to_owned()]));
        assert_eq!(d.lines, [8]);
    }

    #[test]
    fn a_list_of_checks_is_no_work() {
        let checks = "# Orders\n\n## QA checklist\n\n### Menu\n\n- [ ] Double-click on a dish\n- [ ] Closing it, then back\n\n### Kitchen\n\n- [ ] A late order, refused\n";
        assert!(doc("docs/release.md", checks).open.is_empty(), "under a heading about testing");
        let seen = "# Release\n\n- [ ] The menu shows the allergens.\n- [ ] Search works\n- [ ] A receipt appears\n- [ ] Tell Noor\n";
        assert!(doc("docs/release.md", seen).open.is_empty(), "most say what is seen");

        let work = "# Plan\n\n- [ ] Show allergens\n- [ ] A page that lists the tips\n- [ ] Fix the search that works only once\n- [ ] Printing works on phones\n\n## Tests\n\n- [ ] Add tests for tips\n";
        assert_eq!(doc("docs/plan.md", work).open.len(), 5);
        assert_eq!(doc("README.md", "## Testing\n\n- [ ] Tests for the tips\n").open.len(), 1, "too few to tell");
    }

    #[test]
    fn open_items_come_only_from_documents_about_the_work() {
        let dir = tempfile::tempdir().unwrap();
        let places = [
            "README.md",
            "docs/plan.md",
            "docs/latest-plan.md",
            "fixtures/README.md",
            "samples/shop/README.md",
            "src/generated/README.md",
            "docs/manual-tests.md",
            ".github/pull_request_template.md",
        ];
        for path in places {
            let at = dir.path().join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, "# Orders\n\n- [ ] Waiting list\n").unwrap();
        }
        let cancel = CancellationToken::new();
        let listing = list(dir.path(), &cancel).unwrap();
        let docs = docs(dir.path(), &listing, &cancel).unwrap().0;
        assert_eq!(docs.len(), places.len(), "they are read all the same");
        let mut open: Vec<&str> = docs.iter().filter(|d| !d.open.is_empty()).map(|d| d.path.as_str()).collect();
        open.sort_unstable();
        assert_eq!(open, ["README.md", "docs/latest-plan.md", "docs/plan.md"]);
    }

    #[test]
    fn a_quick_look_names_the_languages_of_the_code() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: String| {
            let at = dir.path().join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, "").unwrap();
        };
        assert!(languages(dir.path(), &CancellationToken::new()).unwrap().is_empty());
        (0..30).for_each(|n| write(format!("src/Orders/File{n}.cs")));
        (0..12).for_each(|n| write(format!("web/src/file{n}.tsx")));
        (0..90).for_each(|n| write(format!("web/node_modules/a/file{n}.js")));
        write("web/eslint.config.js".into());
        assert_eq!(languages(dir.path(), &CancellationToken::new()).unwrap(), ["C#", "TypeScript"]);
    }

    #[test]
    fn a_project_says_what_everybody_keeps_to() {
        let dir = tempfile::tempdir().unwrap();
        let write = |path: &str, text: &str| {
            let at = dir.path().join(path);
            std::fs::create_dir_all(at.parent().unwrap()).unwrap();
            std::fs::write(at, text).unwrap();
        };
        let read = || {
            let all = follows(dir.path()).into_iter();
            all.map(|f| (f.path, f.lines, f.items)).collect::<Vec<_>>()
        };
        write("README.md", "# Orders\n");
        assert_eq!(read(), [("README.md".to_owned(), Some(1), None)]);
        write("CLAUDE.md", "one\ntwo\n");
        write("AGENTS.md", "one\ntwo\n");
        write("docs/decisions/1.md", "");
        write("docs/decisions/2.md", "");
        assert_eq!(read(), [("CLAUDE.md".to_owned(), Some(2), None), ("docs/decisions".to_owned(), None, Some(2))]);
    }

    #[test]
    fn payments_and_deployment_are_protected() {
        let paths = [
            "src/payments/card.ts",
            "src/payments/hold.ts",
            "deploy/run.sh",
            "src/table.ts",
            ".github/workflows/ci.yml",
        ];
        assert_eq!(protected(&paths.map(String::from)), ["src/payments/**", "deploy/**", ".github/workflows/**"]);
    }

    #[test]
    fn a_plain_list_under_todo_is_open_work() {
        let read = doc(
            "README.md",
            "# Shop\n\nSells things.\n\n- fast\n\n## TODO\n\n- Add a `median` function\n  - with a test\n- ~~Dark mode~~\n- [x] Prices\n\n**Later** we see.\n\n---\n\n## Use\n\n- Run it\n",
        );
        assert_eq!((read.open, read.lines), (vec!["Add a `median` function".to_owned()], vec![9]));
        assert_eq!(read.done, ["Prices"]);
        assert_eq!(doc("TODO.md", "* First\n* Second\n").open, ["First", "Second"]);
    }
}
