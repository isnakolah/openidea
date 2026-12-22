//! One skill library for every worktree.
//!
//! The library remembers each skill by the digest of its files. What a branch holds never changes
//! it silently: an unknown copy becomes an update to read first, an older known copy or a missing
//! one changes nothing. A run records the digests it used, so its history stays true.

use crate::change::Change;
use crate::model::*;
use crate::state::EffectKind;
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// The note of a version that is not in use until someone reads what changed.
pub const TO_REVIEW: &str = "Waits for your review";

/// A skill as it is on disk now.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct FoundSkill {
    pub name: String,
    pub description: String,
    pub personal: bool,
    /// `.agents/skills/verify`, or the full path of a personal one.
    pub folder: String,
    pub digest: String,
    /// Why no agent can use it as it is.
    pub problems: Vec<String>,
}

/// The version of a skill a run works with.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillPin {
    pub skill: String,
    pub name: String,
    pub digest: String,
    /// Only when a message names it.
    #[serde(default)]
    pub by_name_only: bool,
}

/// Brings the library up to date with what was found, most important folder first. `diff` shows
/// what changed between two digests. `reviewed` is true while the person reads the one review
/// that lists every skill; later a new skill starts turned off. Returns what changed, in words.
pub fn refresh(
    skills: &mut Vec<Skill>,
    found: &[FoundSkill],
    reviewed: bool,
    now_ms: f64,
    diff: impl Fn(&str, &str) -> String,
) -> Vec<String> {
    let mut said = Vec::new();
    let mut seen: Vec<&FoundSkill> = Vec::new();
    let mut added: Vec<String> = Vec::new();
    for f in found {
        // The same files under the same name are one skill, wherever they are linked.
        if seen.iter().any(|s| s.digest == f.digest && s.name.eq_ignore_ascii_case(&f.name)) {
            continue;
        }
        seen.push(f);
        let id = id_of(f);
        if let Some(skill) = skills.iter_mut().find(|s| s.id == id) {
            update(skill, f, now_ms, &diff, &mut said);
            continue;
        }
        if skills
            .iter()
            .any(|s| s.name.eq_ignore_ascii_case(&f.name) && s.versions.iter().any(|v| v.digest == f.digest))
        {
            continue;
        }
        skills.push(Skill {
            id: id.clone(),
            name: f.name.clone(),
            description: f.description.clone(),
            source: if f.personal { SkillSource::Personal } else { SkillSource::Project },
            folder: f.folder.clone(),
            roles: Vec::new(),
            digest: f.digest.clone(),
            enabled: reviewed && f.problems.is_empty(),
            by_name_only: false,
            collides_with: Vec::new(),
            update: None,
            versions: vec![SkillVersion {
                digest: f.digest.clone(),
                at_ms: now_ms,
                note: format!("Found in {}", f.folder),
                active: true,
            }],
            unsupported: f.problems.clone(),
            used_by: Vec::new(),
            uses: Vec::new(),
        });
        if !reviewed {
            said.push(format!("{} is new in {}. It is off until you turn it on.", f.name, f.folder));
        }
        added.push(id);
    }
    collisions(skills, &added, &mut said);
    said
}

fn id_of(f: &FoundSkill) -> String {
    format!("{}:{}", if f.personal { "personal" } else { "project" }, f.folder)
}

fn update(
    skill: &mut Skill,
    f: &FoundSkill,
    now_ms: f64,
    diff: &impl Fn(&str, &str) -> String,
    said: &mut Vec<String>,
) {
    if f.digest == skill.digest {
        // The copy that waited is gone again.
        skill.versions.retain(|v| v.note != TO_REVIEW);
        skill.update = None;
        skill.unsupported = f.problems.clone();
        return;
    }
    let known = skill.versions.iter().any(|v| v.digest == f.digest && v.note != TO_REVIEW);
    // A branch with an older copy must not take the library back.
    if known || !f.problems.is_empty() {
        return;
    }
    let waiting = skill.versions.iter().any(|v| v.digest == f.digest);
    if !waiting {
        skill.versions.retain(|v| v.note != TO_REVIEW);
        skill.versions.push(SkillVersion {
            digest: f.digest.clone(),
            at_ms: now_ms,
            note: TO_REVIEW.into(),
            active: false,
        });
        said.push(format!(
            "{} changed in {}. The version in use stays until you read what changed.",
            skill.name, f.folder
        ));
    }
    skill.update = Some(diff(&skill.digest, &f.digest));
}

/// Different skills under one name: one that is already in use stays, the project's own wins over
/// a personal one, and otherwise nobody gets either until the person picks.
fn collisions(skills: &mut [Skill], added: &[String], said: &mut Vec<String>) {
    let mut names: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for (i, s) in skills.iter().enumerate() {
        names.entry(s.name.to_ascii_lowercase()).or_default().push(i);
    }
    for group in names.into_values().filter(|g| g.len() > 1) {
        let new = |i: &&usize| added.contains(&skills[**i].id);
        let open = group.iter().any(|i| !skills[*i].collides_with.is_empty());
        if !open && !group.iter().any(|i| new(&i)) {
            continue;
        }
        let settled = group.iter().filter(|i| !new(i)).find(|i| skills[**i].enabled).copied();
        let own: Vec<usize> = group.iter().copied().filter(|i| skills[*i].source == SkillSource::Project).collect();
        let keep = settled.or_else(|| (own.len() == 1).then(|| own[0]));
        let ids: Vec<String> = group.iter().map(|i| skills[*i].id.clone()).collect();
        for i in &group {
            let id = skills[*i].id.clone();
            match keep {
                Some(k) => {
                    skills[*i].enabled &= *i == k;
                    skills[*i].collides_with.clear();
                }
                None => {
                    skills[*i].enabled = false;
                    skills[*i].collides_with = ids.iter().filter(|o| **o != id).cloned().collect();
                }
            }
        }
        if keep.is_none() && !open {
            said.push(format!(
                "Different skills are named {}. No agent gets one until you pick.",
                skills[group[0]].name
            ));
        }
    }
}

/// The skills a member of `role` works with now.
pub fn for_role(skills: &[Skill], role: Role) -> impl Iterator<Item = &Skill> {
    skills
        .iter()
        .filter(move |s| s.enabled && s.collides_with.is_empty() && (s.roles.is_empty() || s.roles.contains(&role)))
}

/// What a run that starts now is bound to.
pub fn pins(skills: &[Skill], role: Role) -> Vec<SkillPin> {
    for_role(skills, role)
        .map(|s| SkillPin {
            skill: s.id.clone(),
            name: s.name.clone(),
            digest: s.digest.clone(),
            by_name_only: s.by_name_only,
        })
        .collect()
}

/// How many sessions a skill remembers.
const USES: usize = 40;

/// Notes on each skill that a session of `member` used it for `task`, and in which version. One
/// that waits to be named is not counted.
pub fn used(skills: &mut [Skill], pins: &[SkillPin], task: u32, member: &str, now_ms: f64) {
    for skill in skills {
        let Some(pin) = pins.iter().find(|p| p.skill == skill.id && !p.by_name_only) else { continue };
        if !skill.used_by.contains(&task) {
            skill.used_by.push(task);
        }
        skill.uses.push(SkillUse { task, member: member.to_owned(), digest: pin.digest.clone(), at_ms: now_ms });
        let old = skill.uses.len().saturating_sub(USES);
        skill.uses.drain(..old);
    }
}

/// Applies the actions of this module; the engine has already checked who asks.
pub fn apply(change: &mut Change<'_>, action: FactoryAction) -> IdeResult<()> {
    let now = change.now_ms;
    let author = change.author();
    let made = match action {
        FactoryAction::SetSkill { skill, enabled, by_name_only, mut roles } => {
            roles.sort_unstable();
            roles.dedup();
            let s = find(&mut change.state.skills, &skill)?;
            if enabled && !s.collides_with.is_empty() {
                return Err(IdeError::invalid(format!(
                    "Several skills are named {}. Pick the one to use first.",
                    s.name
                )));
            }
            if enabled && !s.unsupported.is_empty() && !s.enabled {
                return Err(IdeError::invalid(format!("{} can't be used: {}", s.name, s.unsupported.join("; "))));
            }
            s.enabled = enabled;
            s.by_name_only = by_name_only;
            s.roles = roles;
            // One name, one skill.
            if enabled {
                let name = s.name.clone();
                for other in
                    change.state.skills.iter_mut().filter(|o| o.id != skill && o.name.eq_ignore_ascii_case(&name))
                {
                    other.enabled = false;
                }
            }
            skill
        }
        FactoryAction::UpdateSkill { skill } => {
            let s = find(&mut change.state.skills, &skill)?;
            let next = s
                .versions
                .iter()
                .position(|v| v.note == TO_REVIEW)
                .ok_or_else(|| IdeError::new(ErrorKind::OutOfSync, format!("{} has no update waiting", s.name)))?;
            s.versions[next].note = format!("Approved by {author}");
            s.versions[next].at_ms = now;
            activate(s, next);
            skill
        }
        FactoryAction::RollBackSkill { skill, digest } => {
            let s = find(&mut change.state.skills, &skill)?;
            if s.digest == digest {
                return Err(IdeError::invalid(format!("{} already uses that version", s.name)));
            }
            let to = s
                .versions
                .iter()
                .position(|v| v.digest == digest && v.note != TO_REVIEW)
                .ok_or_else(|| IdeError::not_found(format!("{} has no kept version {digest}", s.name)))?;
            // The one left behind stays known, so its files don't come back as an update.
            activate(s, to);
            skill
        }
        FactoryAction::ChooseSkill { name, skill } => {
            let chosen = find(&mut change.state.skills, &skill)?;
            if !chosen.name.eq_ignore_ascii_case(&name) {
                return Err(IdeError::invalid(format!("{} is not named {name}", chosen.id)));
            }
            if !chosen.unsupported.is_empty() {
                return Err(IdeError::invalid(format!(
                    "{} can't be used: {}",
                    chosen.name,
                    chosen.unsupported.join("; ")
                )));
            }
            for s in change.state.skills.iter_mut().filter(|s| s.name.eq_ignore_ascii_case(&name)) {
                s.collides_with.clear();
                s.enabled = s.id == skill;
            }
            skill
        }
        _ => return Err(IdeError::internal("not a skill action")),
    };
    change.made = Some(made);
    change.effect(None, EffectKind::ResolveSkills);
    Ok(())
}

fn find<'a>(skills: &'a mut [Skill], id: &str) -> IdeResult<&'a mut Skill> {
    skills.iter_mut().find(|s| s.id == id).ok_or_else(|| IdeError::not_found(format!("There is no skill {id}")))
}

fn activate(s: &mut Skill, at: usize) {
    for (i, v) in s.versions.iter_mut().enumerate() {
        v.active = i == at;
    }
    s.digest = s.versions[at].digest.clone();
    s.update = None;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{Actor, State};

    fn found(name: &str, folder: &str, digest: &str) -> FoundSkill {
        FoundSkill {
            name: name.into(),
            description: "Does it".into(),
            personal: folder.starts_with('/'),
            folder: folder.into(),
            digest: digest.into(),
            problems: Vec::new(),
        }
    }

    fn read(skills: &mut Vec<Skill>, found: &[FoundSkill], reviewed: bool) -> Vec<String> {
        refresh(skills, found, reviewed, 1.0, |a, b| format!("{a}..{b}"))
    }

    fn act(state: &mut State, action: FactoryAction) -> IdeResult<()> {
        apply(&mut Change::new(state, &Actor::Person, 2.0), action)
    }

    fn state(skills: Vec<Skill>) -> State {
        State { skills, ..State::new("p", "P", "web") }
    }

    #[test]
    fn linked_copies_are_one_skill() {
        let mut skills = Vec::new();
        read(&mut skills, &[found("pr", ".agents/skills/pr", "a"), found("pr", ".claude/skills/pr", "a")], true);
        assert_eq!(skills.len(), 1);
        assert!(skills[0].enabled && skills[0].collides_with.is_empty());
    }

    #[test]
    fn two_different_skills_of_one_name_wait_for_one_choice() {
        let both = [found("verify", ".agents/skills/verify", "a"), found("verify", ".claude/skills/verify", "b")];
        let mut skills = Vec::new();
        let said = read(&mut skills, &both, true);
        assert_eq!(said.len(), 1);
        assert_eq!(for_role(&skills, Role::Tester).count(), 0);
        let mut state = state(skills);
        let (first, second) = (state.skills[0].id.clone(), state.skills[1].id.clone());
        assert!(
            act(
                &mut state,
                FactoryAction::SetSkill { skill: first, enabled: true, by_name_only: false, roles: vec![] }
            )
            .is_err()
        );
        act(&mut state, FactoryAction::ChooseSkill { name: "verify".into(), skill: second }).unwrap();
        assert_eq!(pins(&state.skills, Role::Tester)[0].digest, "b");
        // Asked once: another reading keeps the choice.
        assert!(read(&mut state.skills, &both, false).is_empty());
        assert_eq!(pins(&state.skills, Role::Tester)[0].digest, "b");
    }

    #[test]
    fn a_branch_can_not_shadow_or_remove_a_skill() {
        let mut skills = Vec::new();
        read(&mut skills, &[found("verify", ".agents/skills/verify", "a")], true);
        read(&mut skills, &[found("verify", ".claude/skills/verify", "z")], false);
        assert_eq!(pins(&skills, Role::Builder)[0].digest, "a");
        assert!(!skills[1].enabled);
        read(&mut skills, &[], false);
        assert_eq!(pins(&skills, Role::Builder).len(), 1);
    }

    #[test]
    fn the_projects_own_skill_wins_over_a_personal_one() {
        let mut skills = Vec::new();
        read(
            &mut skills,
            &[found("pr", ".agents/skills/pr", "a"), found("pr", "/home/me/.claude/skills/pr", "b")],
            true,
        );
        assert_eq!(pins(&skills, Role::Lead).iter().map(|p| p.digest.as_str()).collect::<Vec<_>>(), ["a"]);
        assert!(skills.iter().all(|s| s.collides_with.is_empty()));
    }

    #[test]
    fn an_update_is_read_first_and_can_go_back() {
        let old = [found("check", ".agents/skills/check", "v1")];
        let new = [found("check", ".agents/skills/check", "v2")];
        let mut skills = Vec::new();
        read(&mut skills, &old, true);
        assert_eq!(read(&mut skills, &new, false).len(), 1);
        assert_eq!((skills[0].digest.as_str(), skills[0].update.as_deref()), ("v1", Some("v1..v2")));
        // The same waiting copy is not announced again.
        assert!(read(&mut skills, &new, false).is_empty());

        let mut state = state(skills);
        let id = state.skills[0].id.clone();
        let back = |digest: &str| FactoryAction::RollBackSkill { skill: id.clone(), digest: digest.into() };
        assert!(act(&mut state, back("v2")).is_err(), "never approved");
        act(&mut state, FactoryAction::UpdateSkill { skill: id.clone() }).unwrap();
        assert_eq!((state.skills[0].digest.as_str(), &state.skills[0].update), ("v2", &None));
        assert!(act(&mut state, FactoryAction::UpdateSkill { skill: id.clone() }).is_err());

        act(&mut state, back("v1")).unwrap();
        assert_eq!(state.skills[0].digest, "v1");
        assert_eq!(state.skills[0].versions.iter().filter(|v| v.active).count(), 1);
        // The files are still v2: a known version is no update.
        read(&mut state.skills, &new, false);
        assert_eq!((state.skills[0].digest.as_str(), &state.skills[0].update), ("v1", &None));
    }

    #[test]
    fn a_new_skill_after_the_start_is_off_and_roles_limit_who_gets_it() {
        let mut skills = Vec::new();
        read(&mut skills, &[found("a", ".agents/skills/a", "1")], true);
        read(&mut skills, &[found("a", ".agents/skills/a", "1"), found("b", ".agents/skills/b", "2")], false);
        assert_eq!(for_role(&skills, Role::Builder).count(), 1);
        let mut state = state(skills);
        let id = state.skills[1].id.clone();
        act(
            &mut state,
            FactoryAction::SetSkill {
                skill: id,
                enabled: true,
                by_name_only: true,
                roles: vec![Role::Tester, Role::Tester],
            },
        )
        .unwrap();
        assert_eq!(for_role(&state.skills, Role::Builder).count(), 1);
        assert_eq!(for_role(&state.skills, Role::Tester).count(), 2);
        let pins = pins(&state.skills, Role::Tester);
        assert_eq!(pins.iter().filter(|p| p.by_name_only).count(), 1);
        used(&mut state.skills, &pins, 7, "Tester-1", 1.0);
        assert_eq!(state.skills.iter().filter(|s| s.used_by == [7]).count(), 1, "a named one is not used by itself");
    }
}
