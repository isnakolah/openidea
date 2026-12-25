//! Packages a repository is built with, and those it makes. Every one is told: which are of a neighbour
//! only the others know.

use super::plain::Plain;
use super::{Gathered, Place};
use ide_factory::ConnectionKind;
use ide_workspace::dependencies::{gradle, pypi, python};
use std::collections::BTreeSet;

pub(super) fn read(plain: &Plain, out: &mut Gathered<'_>) {
    let name = plain.name().to_ascii_lowercase();
    match name.as_str() {
        "package.json" => npm(plain, out),
        "pom.xml" => maven(plain, out),
        "go.mod" => go(plain, out),
        "cargo.toml" => cargo(plain, out),
        "pyproject.toml" => {
            requirements(plain, out);
            pyproject(plain, out);
        }
        "build.gradle" | "build.gradle.kts" => build_gradle(plain, out),
        _ if name.ends_with(".csproj") || name == "directory.packages.props" => dotnet(plain, out),
        _ if name.ends_with(".versions.toml") => {
            for d in gradle::dependencies(&plain.text) {
                // Plugins are written as `id:id.gradle.plugin`.
                if !d.package.ends_with(".gradle.plugin") {
                    uses(out, &d.package, plain, plain.from_utf16(d.from));
                }
            }
        }
        // `python::manifest` tells a requirements file (by its name, or folder and lines) from other text.
        _ if name.ends_with(".txt") => requirements(plain, out),
        _ => {}
    }
}

/// What one part of a repository makes for another is no connection.
pub(super) fn drop_own(out: &mut Gathered<'_>) {
    let package = ConnectionKind::Package as u8;
    let own: BTreeSet<String> =
        out.provides.iter().filter(|p| p.kind as u8 == package).map(|p| p.name.to_lowercase()).collect();
    out.uses.retain(|u| u.kind as u8 != package || !own.contains(&u.name.to_lowercase()));
}

fn uses(out: &mut Gathered<'_>, name: &str, plain: &Plain, at: usize) {
    out.uses(ConnectionKind::Package, name, Place::Plain(plain, at), Vec::new());
}

fn gives(out: &mut Gathered<'_>, name: &str, plain: &Plain, at: usize) {
    out.provides(ConnectionKind::Package, name, Place::Plain(plain, at));
}

fn npm(plain: &Plain, out: &mut Gathered<'_>) {
    let entries = plain.json();
    let top = |name: &str| entries.iter().find(|e| e.path.len() == 1 && e.name() == name);
    // `private` is what keeps a package from being published.
    if let Some(name) = top("name").filter(|_| top("private").is_none_or(|p| p.value != "true")) {
        gives(out, &name.value, plain, name.at);
    }
    for entry in entries.iter().filter(|e| e.path.len() == 2) {
        let part = matches!(
            entry.path[0].as_str(),
            "dependencies" | "devDependencies" | "peerDependencies" | "optionalDependencies"
        );
        // Another package of the same repository.
        let own = ["workspace:", "file:", "link:", "portal:"].iter().any(|p| entry.value.starts_with(p));
        if part && !own {
            // `"contracts": "npm:@acme/contracts@4"`.
            let real = entry.value.strip_prefix("npm:").map(|r| r.rfind('@').filter(|n| *n > 0).map_or(r, |n| &r[..n]));
            uses(out, real.unwrap_or(entry.name()), plain, entry.at);
        }
    }
}

fn dotnet(plain: &Plain, out: &mut Gathered<'_>) {
    let tags = plain.tags();
    for tag in tags.iter().filter(|t| matches!(t.name.as_str(), "PackageReference" | "PackageVersion")) {
        if let Some(name) = tag.attribute("Include").filter(|n| !n.contains('$')) {
            uses(out, name, plain, tag.at);
        }
    }
    let property = |name: &str| tags.iter().find(|t| t.name == name && !t.text.is_empty());
    let says = |name: &str| property(name).is_some_and(|t| t.text.eq_ignore_ascii_case("true"));
    let id = property("PackageId").filter(|t| !t.text.contains('$'));
    if let Some(id) = id {
        gives(out, &id.text, plain, id.at);
    } else if (says("IsPackable") || says("GeneratePackageOnBuild")) && property("PackageId").is_none() {
        // Its name is that of the assembly, or of the file.
        let stem = plain.name().rsplit_once('.').map_or(plain.name(), |(s, _)| s);
        match property("AssemblyName") {
            Some(name) if name.text.contains('$') => {}
            Some(name) => gives(out, &name.text, plain, name.at),
            None => gives(out, stem, plain, 0),
        }
    }
}

fn maven(plain: &Plain, out: &mut Gathered<'_>) {
    let tags = plain.tags();
    let text = |inside: &[&str], name: &str| {
        tags.iter().find(|t| t.name == name && t.inside.iter().map(String::as_str).eq(inside.iter().copied()))
    };
    let group = text(&["project"], "groupId").or_else(|| text(&["project", "parent"], "groupId"));
    let own_group = group.map(|g| g.text.clone()).unwrap_or_default();
    if let Some(artifact) = text(&["project"], "artifactId").filter(|a| !own_group.is_empty() && !a.text.contains('$'))
    {
        gives(out, &format!("{own_group}:{}", artifact.text), plain, artifact.at);
    }
    for (n, tag) in tags.iter().enumerate().filter(|(_, t)| t.name == "dependency") {
        let depth = tag.inside.len() + 1;
        let child = |name: &str| {
            let below = tags[n + 1..].iter().take_while(|t| t.inside.len() >= depth);
            below.filter(|t| t.inside.len() == depth).find(|t| t.name == name).map(|t| t.text.as_str())
        };
        let (Some(group), Some(artifact)) = (child("groupId"), child("artifactId")) else { continue };
        let group = if matches!(group, "${project.groupId}" | "${groupId}") { own_group.as_str() } else { group };
        if !group.contains('$') && !artifact.contains('$') {
            uses(out, &format!("{group}:{artifact}"), plain, tag.at);
        }
    }
}

fn build_gradle(plain: &Plain, out: &mut Gathered<'_>) {
    const KINDS: &[&str] = &[
        "implementation",
        "api",
        "compileOnly",
        "runtimeOnly",
        "testImplementation",
        "annotationProcessor",
        "kapt",
        "ksp",
        "compile",
        "testCompile",
        "testRuntimeOnly",
        "developmentOnly",
    ];
    let mut at = 0;
    for line in plain.text.split_inclusive('\n') {
        let start = at;
        at += line.len();
        let text = line.trim();
        let word = text.split(|c: char| !c.is_alphanumeric()).next().unwrap_or("");
        if !KINDS.contains(&word) || text.contains("project(") {
            continue;
        }
        // `implementation("com.acme:contracts:4.2")`.
        let Some(open) = text.find(['"', '\'']) else { continue };
        let rest = &text[open + 1..];
        let Some(end) = rest.find(['"', '\'']) else { continue };
        let mut parts = rest[..end].split(':');
        let (Some(group), Some(artifact)) = (parts.next(), parts.next()) else { continue };
        let known = |p: &str| !p.is_empty() && !p.contains(['$', '/', ' ']);
        if known(group) && known(artifact) {
            uses(out, &format!("{group}:{artifact}"), plain, start);
        }
    }
}

fn requirements(plain: &Plain, out: &mut Gathered<'_>) {
    // Files it names are read by themselves.
    let manifest = python::manifest(std::path::Path::new(&plain.path), &plain.text, &|_| None);
    for requirement in manifest.requirements {
        let d = requirement.dependency;
        uses(out, &pypi::normalize(&d.package), plain, plain.from_utf16(d.from));
    }
}

fn pyproject(plain: &Plain, out: &mut Gathered<'_>) {
    let Ok(table) = plain.text.parse::<toml::Table>() else { return };
    // Without a build it is an application.
    if !table.contains_key("build-system") {
        return;
    }
    let poetry = || table.get("tool")?.get("poetry")?.get("name")?.as_str();
    let name = table.get("project").and_then(|p| p.get("name")).and_then(toml::Value::as_str).or_else(poetry);
    if let Some(name) = name {
        gives(out, &pypi::normalize(name), plain, plain.quoted(name));
    }
}

fn cargo(plain: &Plain, out: &mut Gathered<'_>) {
    let Ok(table) = plain.text.parse::<toml::Table>() else { return };
    let mut parts: Vec<&toml::Table> = vec![&table];
    parts.extend(table.get("workspace").and_then(toml::Value::as_table));
    parts.extend(
        table
            .get("target")
            .and_then(toml::Value::as_table)
            .into_iter()
            .flat_map(|t| t.values())
            .filter_map(toml::Value::as_table),
    );
    for part in parts {
        for section in ["dependencies", "dev-dependencies", "build-dependencies"] {
            let Some(all) = part.get(section).and_then(toml::Value::as_table) else { continue };
            for (name, value) in all {
                let has = |key: &str| value.get(key).is_some();
                if has("path") || has("workspace") {
                    continue;
                }
                let real = value.get("package").and_then(toml::Value::as_str).unwrap_or(name);
                uses(out, real, plain, line_of_key(plain, name));
            }
        }
    }
    let Some(package) = table.get("package").and_then(toml::Value::as_table) else { return };
    let kept = package.get("publish").and_then(toml::Value::as_bool) == Some(false);
    if let Some(name) = package.get("name").and_then(toml::Value::as_str).filter(|_| !kept) {
        gives(out, name, plain, plain.quoted(name));
    }
}

/// Where a line begins with the key.
fn line_of_key(plain: &Plain, key: &str) -> usize {
    let mut at = 0;
    for line in plain.text.split_inclusive('\n') {
        let rest = line.trim_start().trim_start_matches('"').strip_prefix(key);
        if rest.is_some_and(|r| r.starts_with([' ', '=', '.', '"'])) {
            return at;
        }
        at += line.len();
    }
    0
}

fn go(plain: &Plain, out: &mut Gathered<'_>) {
    let (mut at, mut inside) = (0, false);
    for line in plain.text.split_inclusive('\n') {
        let start = at;
        at += line.len();
        let text = line.trim();
        if let Some(module) = text.strip_prefix("module ") {
            gives(out, module.trim().trim_matches('"'), plain, start);
            continue;
        }
        let one = text.strip_prefix("require ").map(str::trim);
        if one == Some("(") {
            inside = true;
            continue;
        }
        if text == ")" {
            inside = false;
            continue;
        }
        let Some(written) = one.or(inside.then_some(text)) else { continue };
        // What only its packages need is not used by it.
        if written.is_empty() || written.starts_with("//") || written.ends_with("// indirect") {
            continue;
        }
        if let Some(module) = written.split_whitespace().next() {
            uses(out, module, plain, start);
        }
    }
}
