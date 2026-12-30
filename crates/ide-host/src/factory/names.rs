//! What the factory's folders, branches and refs are called. In its own project they carry the
//! task's number. In another repository, where the person and other factories work too, the name of
//! the factory's project comes before the number ([`Places::tag`]).

use super::resources::Places;

const TASK: &str = "factory";
const LAND: &str = "land";
pub(super) const TRY: &str = "try";
const CHECK: &str = "check";
const COMMIT: &str = "commit";
const REVIEW: &str = "pr";
/// The folders the factory makes beside a project.
const FOLDERS: [&str; 6] = [TASK, LAND, TRY, CHECK, COMMIT, REVIEW];
const REFS: &str = "refs/openidea/factory";

/// The tag of the factory whose project's folder is `home`, for its work in other repositories. It
/// never begins with a digit, so that it can't be taken for a task's number.
pub fn tag_of(home: &str) -> String {
    let mut slug = String::new();
    for c in home.chars() {
        if c.is_ascii_alphanumeric() {
            slug.push(c.to_ascii_lowercase());
        } else if !slug.is_empty() && !slug.ends_with('-') {
            slug.push('-');
        }
    }
    let slug = slug.trim_end_matches('-');
    match slug.chars().next() {
        None => "project-".to_owned(),
        Some(c) if c.is_ascii_digit() => format!("p{slug}-"),
        Some(_) => format!("{slug}-"),
    }
}

/// The folder of a task's worktree.
pub fn task_folder(places: &Places, task: u32) -> String {
    format!("{TASK}-{}{task}", places.tag)
}

pub fn task_branch(places: &Places, task: u32) -> String {
    format!("{TASK}/{}{task}", places.tag)
}

/// The folder a task's work is merged and checked in before it lands.
pub fn land_folder(places: &Places, task: u32) -> String {
    format!("{LAND}-{}{task}", places.tag)
}

/// The folder a candidate is checked out in for the person to try.
pub fn try_folder(places: &Places, task: u32, letter: &str) -> String {
    format!("{TRY}-{}{task}-{letter}", places.tag)
}

/// The folder of the version the person is asked to try.
pub fn version_folder(places: &Places) -> String {
    match places.tag.trim_end_matches('-') {
        "" => TRY.to_owned(),
        home => format!("{TRY}-{home}"),
    }
}

/// The Tester's copy.
pub fn check_folder(places: &Places, task: u32) -> String {
    format!("{CHECK}-{}{task}", places.tag)
}

/// The folder commits are made again in.
pub fn commit_folder(places: &Places, task: u32) -> String {
    format!("{COMMIT}-{}{task}", places.tag)
}

/// The folder somebody's pull request is read in.
pub fn review_folder(places: &Places, id: u32) -> String {
    format!("{REVIEW}-{}{id}", places.tag)
}

/// Everything the factory keeps out of the way in a repository is under this.
pub fn refs(places: &Places) -> String {
    match places.tag.trim_end_matches('-') {
        "" => REFS.to_owned(),
        home => format!("{REFS}-{home}"),
    }
}

pub fn version_ref(places: &Places, version: u32) -> String {
    format!("{}/v{version}", refs(places))
}

/// Where a candidate's commit is kept.
pub fn candidate_ref(places: &Places, task: u32, letter: &str) -> String {
    format!("{}/task-{task}/{letter}", refs(places))
}

/// Where the work of a dropped task is kept, until its Undo or a cleanup.
pub fn dropped_ref(places: &Places, task: u32) -> String {
    format!("{}dropped", task_refs(places, task))
}

/// Everything that is kept of a task is under this.
pub fn task_refs(places: &Places, task: u32) -> String {
    format!("{}/task-{task}/", refs(places))
}

/// Where the commits a Committer replaced are kept.
pub fn work_refs(places: &Places) -> String {
    format!("{}/work", refs(places))
}

pub fn step_refs(places: &Places) -> String {
    format!("{}/steps", refs(places))
}

/// Where a version is kept that was staged and is in no commit.
pub fn staged_refs(places: &Places) -> String {
    format!("{}/staged", refs(places))
}

/// The number after `kind-` and the tag, and whether nothing but a `-…` ending follows it.
fn number(places: &Places, kind: &str, folder: &str) -> Option<u32> {
    let rest = folder.strip_prefix(kind)?.strip_prefix('-')?.strip_prefix(places.tag.as_str())?;
    let end = rest.find(|c: char| !c.is_ascii_digit()).unwrap_or(rest.len());
    let (number, ending) = rest.split_at(end);
    (ending.is_empty() || ending.starts_with('-')).then(|| number.parse().ok()).flatten()
}

/// Whether a folder is called like one this factory makes there. A name proves nothing by itself.
pub fn is_ours(places: &Places, folder: &str) -> bool {
    FOLDERS.iter().any(|kind| number(places, kind, folder).is_some())
}

/// Whether a folder is called like a candidate this factory checked out to be tried.
pub fn is_try(places: &Places, folder: &str) -> bool {
    number(places, TRY, folder).is_some()
}

/// Whether a folder is called like one that the factory of another project makes: a name stands
/// where this one has its own tag, and a number follows.
pub fn is_anothers(places: &Places, folder: &str) -> bool {
    let tagged = |kind: &str| {
        let Some(rest) = folder.strip_prefix(kind).and_then(|r| r.strip_prefix('-')) else { return false };
        let is_number = |part: &str| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit());
        rest.starts_with(|c: char| c.is_ascii_lowercase()) && rest.split('-').skip(1).any(is_number)
    };
    !is_ours(places, folder) && FOLDERS.iter().any(|kind| tagged(kind))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn places(tag: &str) -> Places {
        let at = |name: &str| PathBuf::from("/work").join(name);
        Places { root: at("payments"), data: at("data"), worktrees: at("payments.worktrees"), tag: tag.into() }
    }

    #[test]
    fn at_home_the_names_are_as_they_always_were() {
        let home = places("");
        assert_eq!(task_folder(&home, 12), "factory-12");
        assert_eq!(task_branch(&home, 12), "factory/12");
        assert_eq!(land_folder(&home, 12), "land-12");
        assert_eq!(try_folder(&home, 12, "B"), "try-12-B");
        assert_eq!(version_folder(&home), "try");
        assert_eq!(check_folder(&home, 12), "check-12");
        assert_eq!(commit_folder(&home, 12), "commit-12");
        assert_eq!(review_folder(&home, 7), "pr-7");
        assert_eq!(version_ref(&home, 3), "refs/openidea/factory/v3");
        assert_eq!(candidate_ref(&home, 12, "A"), "refs/openidea/factory/task-12/A");
        assert_eq!(dropped_ref(&home, 12), "refs/openidea/factory/task-12/dropped");
        assert_eq!(work_refs(&home), "refs/openidea/factory/work");
        assert_eq!(step_refs(&home), "refs/openidea/factory/steps");
    }

    #[test]
    fn elsewhere_they_say_whose_they_are() {
        let there = places(&tag_of("Orders API"));
        assert_eq!(there.tag, "orders-api-");
        assert_eq!(task_folder(&there, 12), "factory-orders-api-12");
        assert_eq!(task_branch(&there, 12), "factory/orders-api-12");
        assert_eq!(try_folder(&there, 12, "B"), "try-orders-api-12-B");
        assert_eq!(version_folder(&there), "try-orders-api");
        assert_eq!(review_folder(&there, 7), "pr-orders-api-7");
        assert_eq!(version_ref(&there, 3), "refs/openidea/factory-orders-api/v3");
        assert_eq!(dropped_ref(&there, 12), "refs/openidea/factory-orders-api/task-12/dropped");
        assert_eq!((tag_of("2048").as_str(), tag_of("…").as_str()), ("p2048-", "project-"));
    }

    #[test]
    fn a_name_is_read_back_by_the_factory_that_gave_it_and_no_other() {
        let all = ["", "orders-", "orders-api-", "p2048-"].map(places);
        for (i, own) in all.iter().enumerate() {
            let made = [
                task_folder(own, 12),
                format!("{}-2", task_folder(own, 12)),
                land_folder(own, 12),
                try_folder(own, 12, "A"),
                check_folder(own, 12),
                commit_folder(own, 12),
            ];
            for name in &made {
                for (j, reader) in all.iter().enumerate() {
                    assert_eq!(is_ours(reader, name), i == j, "{name} read with {:?}", reader.tag);
                    // Without a tag nothing tells whose it is.
                    assert_eq!(is_anothers(reader, name), i != j && i != 0, "{name} read with {:?}", reader.tag);
                }
            }
            assert!(is_ours(own, &review_folder(own, 7)));
            assert!(is_try(own, &made[3]) && !is_try(own, &made[0]));
        }
        for name in ["factory-mine", "factory", "factory-", "ORD-840", "t-1", "factory-12x"] {
            assert!(!is_ours(&all[0], name) && !is_anothers(&all[0], name), "{name}");
        }
    }
}
