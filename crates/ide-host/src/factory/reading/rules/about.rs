//! What a repository is built with, and its own words about itself.

use super::plain::Plain;
use super::source::{Lang, Source};
use ide_factory::setup::short;

/// The longest description, in characters.
const LONGEST: usize = 160;

/// Languages, the one with the most code first, and the framework or version that is written down.
pub(super) fn built_with(sources: &[Source], plains: &[Plain]) -> Vec<String> {
    let mut sizes: Vec<(&str, usize)> = Vec::new();
    for source in sources {
        let typed = [".ts", ".tsx", ".mts", ".cts"].iter().any(|e| source.path.ends_with(e));
        let name = match source.lang {
            Lang::CSharp => "C#",
            Lang::Script if typed => "TypeScript",
            Lang::Script => "JavaScript",
            Lang::Java => "Java",
            Lang::Kotlin => "Kotlin",
            Lang::Python => "Python",
            Lang::Go => "Go",
        };
        match sizes.iter_mut().find(|(n, _)| *n == name) {
            Some((_, size)) => *size += source.text.len(),
            None => sizes.push((name, source.text.len())),
        }
    }
    let whole: usize = sizes.iter().map(|(_, size)| size).sum();
    // A script beside a service is not what it is built with.
    sizes.retain(|(_, size)| size * 10 >= whole);
    sizes.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(b.0)));
    let mut out: Vec<String> = sizes.into_iter().map(|(name, _)| name.to_owned()).collect();
    for plain in plains {
        for found in frameworks(plain) {
            if !out.contains(&found) {
                out.push(found);
            }
        }
    }
    out
}

fn frameworks(plain: &Plain) -> Vec<String> {
    let name = plain.name().to_ascii_lowercase();
    if name.ends_with(".csproj") || name == "directory.build.props" {
        let tags = plain.tags();
        let target = tags.iter().find(|t| matches!(t.name.as_str(), "TargetFramework" | "TargetFrameworks"));
        let versions = target.map_or("", |t| t.text.as_str()).split(';').filter_map(|t| {
            let version = t.trim().strip_prefix("net")?.split('-').next()?;
            // `net9.0`; `net48` and `netstandard2.0` are others.
            let major = version.strip_suffix(".0")?;
            major.chars().all(|c| c.is_ascii_digit()).then(|| format!(".NET {major}"))
        });
        return versions.collect();
    }
    let known: &[(&str, &str)] = match name.as_str() {
        "package.json" => &[
            ("\"react\"", "React"),
            ("\"vue\"", "Vue"),
            ("\"@angular/core\"", "Angular"),
            ("\"svelte\"", "Svelte"),
            ("\"next\"", "Next.js"),
            ("\"express\"", "Express"),
            ("\"fastify\"", "Fastify"),
            ("\"@nestjs/core\"", "NestJS"),
        ],
        "pom.xml" | "build.gradle" | "build.gradle.kts" => {
            &[("spring-boot", "Spring Boot"), ("org.springframework.boot", "Spring Boot")]
        }
        "pyproject.toml" | "requirements.txt" => &[("fastapi", "FastAPI"), ("flask", "Flask"), ("django", "Django")],
        _ => &[],
    };
    let text = if name.starts_with("requirements") { plain.text.to_ascii_lowercase() } else { plain.text.clone() };
    known.iter().filter(|(word, _)| text.contains(word)).map(|(_, name)| (*name).to_owned()).collect()
}

/// The description nearest to the top: of a manifest, else the first sentence of the README. It is
/// what somebody wrote there: shown, and never followed.
pub(super) fn what(plains: &[Plain]) -> Option<String> {
    let mut found: Vec<(usize, &str, String)> = plains
        .iter()
        .filter_map(|p| described(p).map(|text| (p.path.matches('/').count(), p.path.as_str(), text)))
        .collect();
    found.sort();
    let readme = || plains.iter().find(|p| p.path.eq_ignore_ascii_case("readme.md")).and_then(first_sentence);
    let text = found.into_iter().map(|(_, _, text)| text).next().or_else(readme)?;
    let text = short(&text, LONGEST);
    (!text.is_empty()).then_some(text)
}

fn described(plain: &Plain) -> Option<String> {
    let name = plain.name().to_ascii_lowercase();
    let text = match name.as_str() {
        "package.json" => plain.json().into_iter().find(|e| e.path == ["description"])?.value,
        "pom.xml" => plain.tags().into_iter().find(|t| t.name == "description" && t.inside == ["project"])?.text,
        "pyproject.toml" | "cargo.toml" => {
            let table = plain.text.parse::<toml::Table>().ok()?;
            let part = table.get(if name == "cargo.toml" { "package" } else { "project" })?;
            part.get("description")?.as_str()?.to_owned()
        }
        _ if name.ends_with(".csproj") => plain.tags().into_iter().find(|t| t.name == "Description")?.text,
        _ => return None,
    };
    (!text.trim().is_empty() && !text.contains("$(") && !text.contains("${")).then_some(text)
}

/// The first sentence of the first paragraph that is prose.
fn first_sentence(readme: &Plain) -> Option<String> {
    let mut paragraph = String::new();
    let mut code = false;
    for line in readme.text.lines().map(str::trim) {
        if line.starts_with("```") {
            code = !code;
            continue;
        }
        let prose = !code && !line.is_empty() && !line.starts_with(['#', '!', '[', '<', '|', '-', '*', '=', '>']);
        if prose {
            paragraph.push_str(line);
            paragraph.push(' ');
        } else if !paragraph.is_empty() {
            break;
        }
    }
    let text = paragraph.trim();
    let end = text.find(". ").map_or(text.len(), |n| n + 1);
    let sentence = text[..end].replace(['`', '*'], "");
    (!sentence.is_empty()).then_some(sentence)
}
