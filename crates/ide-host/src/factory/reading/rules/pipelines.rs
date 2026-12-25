//! Pipelines that take a part from another repository, and those that give one.

use super::plain::{Entry, Plain};
use super::{Gathered, Place};
use ide_factory::ConnectionKind;
use std::collections::BTreeMap;

pub(super) fn read(plain: &Plain, out: &mut Gathered<'_>) {
    let name = plain.name().to_ascii_lowercase();
    if !(name.ends_with(".yml") || name.ends_with(".yaml")) {
        return;
    }
    let entries = plain.yaml();
    if plain.path.starts_with(".github/workflows/") {
        github(plain, &entries, out);
    } else {
        azure(plain, &entries, out);
    }
}

fn github(plain: &Plain, entries: &[Entry], out: &mut Gathered<'_>) {
    for entry in entries.iter().filter(|e| e.name() == "uses") {
        // Only workflows: an action of somebody unknown looks like one of a neighbour.
        let Some((repository, path)) = entry.value.split_once("/.github/workflows/") else { continue };
        let (Some((_, name)), false) = (repository.split_once('/'), repository.starts_with('.')) else { continue };
        let file = path.split('@').next().unwrap_or(path);
        let hints = vec![format!("https://github.com/{repository}"), name.to_owned()];
        out.uses(ConnectionKind::Pipeline, &format!(".github/workflows/{file}"), Place::Plain(plain, entry.at), hints);
    }
    let called = |e: &&Entry| {
        e.path.first().is_some_and(|p| p == "on")
            && (e.path.get(1).is_some_and(|p| p == "workflow_call") || e.value.contains("workflow_call"))
    };
    if let Some(entry) = entries.iter().find(called) {
        out.provides(ConnectionKind::Pipeline, &plain.path, Place::Plain(plain, entry.at));
    }
}

fn azure(plain: &Plain, entries: &[Entry], out: &mut Gathered<'_>) {
    // The repositories it names, by the alias it gives them.
    let mut names: BTreeMap<&str, (String, usize)> = BTreeMap::new();
    let mut pipelines = Vec::new();
    for entry in entries.iter().filter(|e| e.path.first().is_some_and(|p| p == "resources")) {
        let item = &entry.path[..entry.path.len() - 1];
        let beside = |name: &str| entries.iter().find(|e| e.name() == name && e.path[..e.path.len() - 1] == *item);
        match entry.name() {
            "repository" => {
                if let Some(name) = beside("name").filter(|n| !n.value.contains("${{")) {
                    names.insert(&entry.value, (name.value.clone(), entry.at));
                }
            }
            "source" if beside("pipeline").is_some() => pipelines.push(entry),
            _ => {}
        }
    }
    // `Shop/infra-config` is the project and the repository.
    let bare = |name: &str| name.rsplit('/').next().unwrap_or(name).to_owned();
    let mut taken = Vec::new();
    for entry in entries.iter().filter(|e| matches!(e.name(), "template" | "checkout")) {
        if entry.name() == "checkout" {
            // Its files are used, which ones is not said.
            if let Some((name, _)) = names.get(entry.value.as_str())
                && !taken.contains(&entry.value.as_str())
            {
                taken.push(&entry.value);
                out.uses(ConnectionKind::Pipeline, &bare(name), Place::Plain(plain, entry.at), vec![bare(name)]);
            }
            continue;
        }
        let Some((file, alias)) = entry.value.rsplit_once('@') else { continue };
        let Some((name, _)) = names.get(alias) else { continue };
        taken.push(alias);
        // `${{ parameters.kind }}.yml` is put together.
        let file = opened(file.trim_start_matches('/'));
        out.uses(ConnectionKind::Pipeline, &file, Place::Plain(plain, entry.at), vec![bare(name)]);
    }
    for (alias, (name, at)) in &names {
        if !taken.contains(alias) {
            out.uses(ConnectionKind::Pipeline, &bare(name), Place::Plain(plain, *at), vec![bare(name)]);
        }
    }
    for entry in pipelines {
        out.uses(ConnectionKind::Pipeline, &opened(&entry.value), Place::Plain(plain, entry.at), Vec::new());
    }
    // A template: it has steps and nothing that starts it.
    let has = |name: &str| entries.iter().any(|e| e.path.first().is_some_and(|p| p == name));
    let is_template = ["steps", "jobs", "stages"].iter().any(|n| has(n)) && has("parameters");
    if is_template && !["trigger", "pr", "schedules", "on"].iter().any(|n| has(n)) {
        out.provides(ConnectionKind::Pipeline, &plain.path, Place::Plain(plain, 0));
    }
}

/// The expressions of a pipeline in a name are what is open in it.
fn opened(name: &str) -> String {
    let mut out = String::new();
    let mut rest = name;
    while let Some((before, after)) = rest.split_once("${{") {
        out.push_str(before);
        out.push_str(super::OPEN);
        rest = after.split_once("}}").map_or("", |(_, r)| r);
    }
    out.push_str(rest);
    out
}
