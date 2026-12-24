//! Which models an account has: reading their ids, telling a model that is not allowed from any other
//! failure, and a new team that keeps to what there is.

use crate::model::{ModelPick, ModelPickReason, RoleSetup};

/// An id without the date of its release and without a mark for a longer context.
fn plain(id: &str) -> &str {
    let id = id.trim().trim_end_matches("[1m]");
    match id.rsplit_once('-') {
        Some((before, date)) if date.len() == 8 && date.bytes().all(|b| b.is_ascii_digit()) => before,
        _ => id,
    }
}

/// `claude-haiku-5-5` and `claude-haiku-5-5-20260301` are one model.
pub fn same(a: &str, b: &str) -> bool {
    plain(a).eq_ignore_ascii_case(plain(b))
}

/// "claude-opus-5-6" → ("opus", (5, 6)).
fn generation(id: &str) -> Option<(&str, (u32, u32))> {
    let mut parts = plain(id).strip_prefix("claude-")?.split('-');
    let family = parts.next().filter(|f| !f.is_empty() && f.bytes().all(|b| b.is_ascii_lowercase()))?;
    let major = parts.next()?.parse().ok()?;
    let minor = match parts.next() {
        Some(minor) => minor.parse().ok()?,
        None => 0,
    };
    parts.next().is_none().then_some((family, (major, minor)))
}

fn newest<'a>(of: impl Iterator<Item = &'a String>) -> Option<&'a String> {
    // Of one generation the most capable.
    let rank = |family: &str| ["haiku", "sonnet", "opus", "fable"].iter().position(|f| *f == family);
    of.filter_map(|id| generation(id).map(|(family, version)| ((version, rank(family)), id)))
        .max_by_key(|(key, _)| *key)
        .map(|(_, id)| id)
}

/// The model to take where `wanted` is not `available`: the newest of its family, else the first
/// fallback there is, else the newest of all.
fn instead(wanted: &str, fallback: &[String], available: &[String]) -> Option<(String, ModelPickReason)> {
    let family = generation(wanted).map(|(family, _)| family);
    let of_family = available.iter().filter(|a| family.is_some() && generation(a).map(|(f, _)| f) == family);
    if let Some(id) = newest(of_family) {
        return Some((id.clone(), ModelPickReason::Family));
    }
    if let Some(id) = fallback.iter().find(|f| available.iter().any(|a| same(a, f))) {
        return Some((id.clone(), ModelPickReason::Fallback));
    }
    newest(available.iter()).or_else(|| available.first()).map(|id| (id.clone(), ModelPickReason::Newest))
}

/// Gives the roles of `provider` models the account has and says which ones changed. Nothing changes
/// while `available` is empty: then nobody knows.
pub fn fit(team: &mut [RoleSetup], provider: &str, available: &[String]) -> Vec<ModelPick> {
    let mut picks = Vec::new();
    if available.is_empty() {
        return picks;
    }
    let has = |id: &str| available.iter().any(|a| same(a, id));
    for role in team.iter_mut().filter(|r| r.provider == provider) {
        if let Some(wanted) = role.model.clone().filter(|m| !has(m))
            && let Some((model, why)) = instead(&wanted, &role.fallback, available)
        {
            role.model = Some(model.clone());
            picks.push(ModelPick { role: role.role, wanted, model, why });
        }
        let mut fallback: Vec<String> = Vec::new();
        for id in &role.fallback {
            // Of a family the account has nothing of, nothing stands in.
            let there = if has(id) { Some(id.clone()) } else { family_of(id, available) };
            let known = |id: &String| role.model.as_deref().is_some_and(|m| same(m, id)) || fallback.contains(id);
            if let Some(id) = there.filter(|id| !known(id)) {
                fallback.push(id);
            }
        }
        role.fallback = fallback;
    }
    picks
}

fn family_of(id: &str, available: &[String]) -> Option<String> {
    match instead(id, &[], available) {
        Some((id, ModelPickReason::Family)) => Some(id),
        _ => None,
    }
}

/// The model of `known` that `error` says this account may not use. No agent has a kind for this
/// error, so its words are read. One that names none of them is about the first, the one that ran.
/// Anything that may pass by itself (a limit, an outage) is no such error.
pub fn refused(error: &str, known: &[&str]) -> Option<String> {
    let text = error.to_lowercase().replace('\u{2019}', "'");
    let has = |words: &[&str]| words.iter().any(|w| text.contains(w));
    if has(&["overloaded", "temporarily", "rate limit", "rate_limit", "usage limit", "timed out", "try again later"]) {
        return None;
    }
    let named = known.iter().filter(|id| !id.is_empty() && text.contains(&plain(id).to_lowercase()));
    let named = named.max_by_key(|id| plain(id).len());
    let clear =
        has(&["model_not_found", "model_not_available", "unknown model", "invalid model", "access to this model"]);
    let about_a_model = named.is_some()
        || has(&["claude-", "selected model", "this model", "model '", "model \"", "model `", "model \u{201c}"]);
    let denied = has(&[
        "restricted by your organization",
        "not available",
        "n't available",
        "not currently available for your account",
        "not allowed",
        "not have access",
        "n't have access",
        "does not exist",
        "doesn't exist",
        "may not exist",
    ]);
    if !(clear || about_a_model && denied) {
        return None;
    }
    named.or_else(|| known.first()).filter(|id| !id.is_empty()).map(|id| (*id).to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Role;
    use crate::setup::default_team;

    fn ids(all: &[&str]) -> Vec<String> {
        all.iter().map(|id| (*id).to_owned()).collect()
    }

    fn model(team: &[RoleSetup], role: Role) -> (&str, Vec<&str>) {
        let r = team.iter().find(|r| r.role == role).unwrap();
        (r.model.as_deref().unwrap(), r.fallback.iter().map(String::as_str).collect())
    }

    #[test]
    fn a_team_keeps_its_models_while_nobody_knows_better() {
        let mut team = default_team();
        assert!(fit(&mut team, "claude", &[]).is_empty());
        assert_eq!(team, default_team());
        let all = ids(&["claude-fable-5-2", "claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5-20260301"]);
        assert!(fit(&mut team, "claude", &all).is_empty());
        assert_eq!(team, default_team());
        // What another agent has says nothing about this one.
        assert!(fit(&mut team, "codex", &ids(&["gpt-6"])).is_empty());
    }

    #[test]
    fn a_team_gets_the_newest_of_each_family_there_is() {
        let mut team = default_team();
        let has = ids(&["claude-opus-5", "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"]);
        let picks = fit(&mut team, "claude", &has);
        assert_eq!(model(&team, Role::Lead), ("claude-opus-5-5", vec!["claude-sonnet-5-5"]));
        assert_eq!(model(&team, Role::Builder), ("claude-opus-5-5", vec!["claude-sonnet-5-5"]));
        assert_eq!(model(&team, Role::Committer), ("claude-sonnet-5-5", vec!["claude-haiku-5-5"]));
        // No Fable, and its own fallbacks are not there either: the most capable of the newest.
        assert_eq!(model(&team, Role::Reviewer).0, "claude-opus-5-5");
        let lead = picks.iter().find(|p| p.role == Role::Lead).unwrap();
        assert_eq!((lead.wanted.as_str(), lead.why), ("claude-opus-5-6", ModelPickReason::Family));
        assert_eq!(picks.len(), team.len());
    }

    #[test]
    fn a_fallback_comes_before_the_newest_of_all() {
        let has = ids(&["claude-sonnet-5-6", "claude-haiku-6"]);
        let mut team = default_team();
        let picks = fit(&mut team, "claude", &has);
        assert_eq!(model(&team, Role::Builder), ("claude-sonnet-5-6", vec![]));
        assert_eq!(picks.iter().find(|p| p.role == Role::Builder).unwrap().why, ModelPickReason::Fallback);
        assert!(!picks.iter().any(|p| p.role == Role::Tester), "it has what it wants");
    }

    #[test]
    fn one_model_is_enough_for_everybody() {
        for only in ["claude-haiku-4-5-20251001", "house-model"] {
            let mut team = default_team();
            let picks = fit(&mut team, "claude", &ids(&[only]));
            assert!(team.iter().all(|r| r.model.as_deref() == Some(only) && r.fallback.is_empty()), "{team:?}");
            assert!(picks.iter().all(|p| p.why != ModelPickReason::Fallback));
        }
    }

    #[test]
    fn a_model_that_is_not_allowed_is_told_from_other_errors() {
        let known = ["claude-opus-5-6", "claude-opus-5", "claude-sonnet-5-6"];
        for (error, model) in [
            ("Model \"claude-sonnet-5-6\" is restricted by your organization's settings.", "claude-sonnet-5-6"),
            ("The agent stopped: Model 'claude-opus-5-6' isn\u{2019}t available.", "claude-opus-5-6"),
            (
                "There's an issue with the selected model (claude-opus-5-6). It may not exist or you may not have access to it.",
                "claude-opus-5-6",
            ),
            ("API Error: 404 not_found_error model: claude-opus-5-6 does not exist", "claude-opus-5-6"),
            ("claude-opus-5 is not available for your account", "claude-opus-5"),
            ("model_not_found", "claude-opus-5-6"),
            ("Your organization does not have access to this model", "claude-opus-5-6"),
        ] {
            assert_eq!(refused(error, &known).as_deref(), Some(model), "{error}");
        }
        for error in [
            "No network",
            "claude-opus-5-6 is temporarily not available",
            "Overloaded: model claude-opus-5-6 is not available, try again later",
            "OAuth authentication is currently not allowed for this organization",
            "The tool Bash is not allowed here",
            "This model does not support images",
            "Claude Code needs you to sign in.",
            "The agent did not begin within three minutes",
        ] {
            assert_eq!(refused(error, &known), None, "{error}");
        }
        assert_eq!(refused("model_not_found", &[]), None, "nobody knows which one ran");
    }
}
