//! The repositories a factory works in: their names, which addresses mean the same one, and the
//! terms of the work in each.
//!
//! Home is the project the factory was started in. It has no record here: types that are older than
//! this name it by leaving the repository out, newer ones by [`HOME`].

use crate::model::*;
use crate::state::{State, TaskRecord};

/// The longest name a repository gets in a factory. It is part of folder and branch names.
const LONGEST: usize = 40;

/// `None` for home, whichever way it was written.
pub fn elsewhere(id: Option<&str>) -> Option<&str> {
    id.filter(|id| *id != HOME)
}

/// The id a new repository gets: its name in small letters, digits and `-`. `taken` are the ids given
/// before, also those of repositories that were left out since.
pub fn id_for<'a>(name: &str, taken: impl Iterator<Item = &'a str>) -> RepositoryId {
    let taken: Vec<&str> = taken.collect();
    let mut plain = String::new();
    for c in name.trim().chars() {
        if c.is_ascii_alphanumeric() {
            plain.push(c.to_ascii_lowercase());
        } else if !plain.is_empty() && !plain.ends_with('-') {
            plain.push('-');
        }
        if plain.len() == LONGEST {
            break;
        }
    }
    let plain = plain.trim_end_matches('-');
    let plain = if plain.is_empty() { "repository" } else { plain };
    let free = |id: &str| id != HOME && !taken.contains(&id);
    if free(plain) {
        return plain.to_owned();
    }
    let mut number = 2;
    loop {
        let id = format!("{plain}-{number}");
        if free(&id) {
            return id;
        }
        number += 1;
    }
}

/// The parts of a remote's address.
struct Address<'a> {
    host: &'a str,
    path: &'a str,
}

/// `None` for a folder on this computer and for what is no address.
fn address(url: &str) -> Option<Address<'_>> {
    let (rest, path) = match url.split_once("://") {
        Some((scheme, _)) if scheme.eq_ignore_ascii_case("file") => return None,
        Some((_, rest)) => rest.split_once('/')?,
        // `git@host:path`; a drive letter is no host.
        None => {
            let (rest, path) = url.split_once(':')?;
            if rest.len() < 2 || rest.contains(['/', '\\']) {
                return None;
            }
            (rest, path)
        }
    };
    let host = rest.rsplit_once('@').map_or(rest, |(_, host)| host);
    let host = host.split_once(':').map_or(host, |(host, _)| host);
    (!host.is_empty()).then_some(Address { host, path })
}

/// `%20` and the like as they are meant.
fn decoded(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = |i: usize| bytes.get(i).and_then(|b| char::from(*b).to_digit(16));
        match (bytes[at], hex(at + 1), hex(at + 2)) {
            (b'%', Some(high), Some(low)) => {
                out.push((high * 16 + low) as u8);
                at += 3;
            }
            (byte, ..) => {
                out.push(byte);
                at += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Host and path of a remote, without scheme, user, port, ".git" and case: equal for SSH and HTTPS.
/// Azure DevOps has three ways to write one address; all become the one of `dev.azure.com`. A folder
/// on this computer is its path.
pub fn remote_key(url: &str) -> Option<String> {
    let url = url.trim();
    let url = url.split(['?', '#']).next().unwrap_or(url);
    let Some(Address { host, path }) = address(url) else {
        let local = url.strip_prefix("file://").unwrap_or(url).replace('\\', "/");
        let drive = local.trim_start_matches('/').as_bytes().get(1) == Some(&b':');
        let local = local.trim_end_matches('/').trim_end_matches(".git");
        // The case of a folder may count.
        return ((local.starts_with('/') || drive) && !local.is_empty()).then(|| format!("file:{local}"));
    };
    let host = host.to_ascii_lowercase();
    let path = decoded(path).to_lowercase();
    let mut parts: Vec<&str> = path.split('/').filter(|p| !p.is_empty()).collect();
    let last = parts.pop()?;
    let last = last.strip_suffix(".git").unwrap_or(last);
    if last.is_empty() {
        return None;
    }
    parts.push(last);

    let old = host.strip_suffix(".visualstudio.com").filter(|org| *org != "vs-ssh");
    if matches!(host.as_str(), "ssh.dev.azure.com" | "vs-ssh.visualstudio.com") {
        return match parts[..] {
            ["v3", org, project, repository] => Some(azure(org, project, repository)),
            _ => None,
        };
    }
    if old.is_some() || host == "dev.azure.com" {
        if let Some(org) = old {
            parts.retain(|p| *p != "defaultcollection");
            parts.insert(0, org);
        }
        return match parts[..] {
            [org, project, "_git", repository] => Some(azure(org, project, repository)),
            // The project's own repository has its name.
            [org, "_git", repository] => Some(azure(org, repository, repository)),
            _ => None,
        };
    }
    Some(format!("{host}/{}", parts.join("/")))
}

fn azure(org: &str, project: &str, repository: &str) -> String {
    format!("dev.azure.com/{org}/{project}/{repository}")
}

/// The address as it is stored: without a password or a token. The user goes too, except over SSH,
/// where the address doesn't work without (`git@`).
pub fn without_credentials(url: &str) -> String {
    let url = url.trim();
    let Some((scheme, rest)) = url.split_once("://") else { return url.to_owned() };
    let (place, path) = rest.find('/').map_or((rest, ""), |at| rest.split_at(at));
    let Some((user, host)) = place.rsplit_once('@') else { return url.to_owned() };
    let name = user.split(':').next().unwrap_or_default();
    if scheme.to_ascii_lowercase().contains("ssh") && !name.is_empty() {
        return format!("{scheme}://{name}@{host}{path}");
    }
    format!("{scheme}://{host}{path}")
}

impl State {
    /// `None` for home, and for one this factory doesn't know.
    pub fn repository(&self, id: Option<&str>) -> Option<&RepositoryRecord> {
        let id = elsewhere(id)?;
        self.repositories.iter().find(|r| r.id == id)
    }

    /// Whether it is home or one the factory knows.
    pub fn knows(&self, id: Option<&str>) -> bool {
        elsewhere(id).is_none() || self.repository(id).is_some()
    }

    /// How work is done there. One the factory doesn't know lets nobody work.
    pub fn terms(&self, id: Option<&str>) -> Terms {
        if elsewhere(id).is_none() {
            return Terms {
                branch: self.delegation.branch.clone(),
                landing: self.delegation.landing.clone(),
                commit: self.delegation.commit.clone(),
                build: None,
                tests: None,
                builders: self.limits.builders,
                testers: self.limits.testers,
            };
        }
        match self.repository(id) {
            Some(repository) => {
                let mut terms = repository.terms.clone();
                terms.landing = LandingMode::PullRequest { target: Some(terms.branch.clone()) };
                terms
            }
            None => Terms { builders: 0, testers: 0, ..self.first_terms("") },
        }
    }

    /// The branch the work of a task starts from and lands on: the one of its repository, or of home the one it
    /// began on before that was changed.
    pub fn branch_of(&self, task: &crate::state::TaskRecord) -> String {
        let began = task.card.from_branch.clone().filter(|_| task.repository().is_none());
        began.unwrap_or_else(|| self.terms(task.repository()).branch)
    }

    /// The terms a repository beside home begins with. What is done there always goes out by pull
    /// request.
    pub fn first_terms(&self, branch: &str) -> Terms {
        Terms {
            branch: branch.into(),
            landing: LandingMode::PullRequest { target: Some(branch.into()) },
            commit: self.delegation.commit.clone(),
            build: None,
            tests: None,
            builders: 1,
            testers: 1,
        }
    }

    /// The version that stands in a repository now.
    pub fn current_version(&self, id: Option<&str>) -> Option<&Version> {
        self.versions.iter().find(|v| v.current && elsewhere(v.repository.as_deref()) == elsewhere(id))
    }

    /// Whether a repository beside home is known.
    pub fn has_others(&self) -> bool {
        !self.repositories.is_empty()
    }

    /// What the person calls it.
    pub fn repository_name(&self, id: Option<&str>) -> String {
        match elsewhere(id) {
            None => self.title.clone(),
            Some(id) => self.repository(Some(id)).map_or_else(|| id.to_owned(), |r| r.name.clone()),
        }
    }
}

impl TaskRecord {
    /// Where it is worked on; `None` is home.
    pub fn repository(&self) -> Option<&str> {
        elsewhere(self.card.repository.as_deref())
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// `payments`, where the team works with one Builder and one Tester.
    pub(crate) fn payments(state: &State) -> RepositoryRecord {
        RepositoryRecord {
            id: "payments".into(),
            name: "payments".into(),
            remote: Some("https://dev.azure.com/acme/shop/_git/payments".into()),
            root: None,
            cloned: true,
            work: RepositoryWork::Works,
            terms: state.first_terms("develop"),
            reviewers: Vec::new(),
            tried: Vec::new(),
            trouble: None,
            added_ms: 1.0,
            approved_ms: Some(2.0),
            revision: 1,
        }
    }

    #[test]
    fn home_is_written_two_ways() {
        assert_eq!(
            (elsewhere(None), elsewhere(Some("home")), elsewhere(Some("payments"))),
            (None, None, Some("payments"))
        );
    }

    #[test]
    fn an_id_is_plain_and_given_once() {
        let id = |name: &str, taken: &[&str]| id_for(name, taken.iter().copied());
        assert_eq!(id("Payments API", &[]), "payments-api");
        assert_eq!(id("Payments API", &["payments-api"]), "payments-api-2");
        assert_eq!(id("payments.api", &["payments-api", "payments-api-2"]), "payments-api-3");
        assert_eq!(id("  --Orders__App-- ", &[]), "orders-app");
        assert_eq!(id("Home", &[]), "home-2");
        assert_eq!(id("支付", &[]), "repository");
        assert_eq!(id("支付", &["repository"]), "repository-2");
        assert_eq!(id(&"long".repeat(40), &[]).len(), LONGEST);
        assert_eq!(id(&format!("{} tail", "a".repeat(LONGEST - 1)), &[]), "a".repeat(LONGEST - 1));
    }

    #[test]
    fn addresses_of_one_repository_are_equal() {
        for url in [
            "https://git.example.com/acme/payments.git",
            "https://git.example.com/acme/payments/",
            "https://noor:t0ken@git.example.com:8443/Acme/Payments.git",
            "git@git.example.com:acme/payments.git",
            "ssh://git@git.example.com:2222/acme/payments",
        ] {
            assert_eq!(remote_key(url).as_deref(), Some("git.example.com/acme/payments"), "{url}");
        }
        assert_ne!(
            remote_key("https://git.example.com/acme/payments"),
            remote_key("https://git.example.com/acme/orders")
        );
        assert_ne!(
            remote_key("https://git.example.com/acme/payments"),
            remote_key("https://example.org/acme/payments")
        );
    }

    #[test]
    fn every_way_to_write_an_azure_address_is_the_same() {
        for url in [
            "https://dev.azure.com/acme/shop/_git/payments",
            "https://acme@dev.azure.com/acme/shop/_git/payments",
            "git@ssh.dev.azure.com:v3/acme/shop/payments",
            "ssh://git@ssh.dev.azure.com/v3/acme/shop/payments",
            "ssh://git@ssh.dev.azure.com:22/v3/acme/shop/payments",
            "https://acme.visualstudio.com/shop/_git/payments",
            "https://acme.visualstudio.com/DefaultCollection/shop/_git/payments",
            "acme@vs-ssh.visualstudio.com:v3/acme/shop/payments",
            "https://dev.azure.com/Acme/Shop/_git/Payments?version=GBmain",
        ] {
            assert_eq!(remote_key(url).as_deref(), Some("dev.azure.com/acme/shop/payments"), "{url}");
        }
        assert_eq!(
            remote_key("https://dev.azure.com/acme/_git/shop"),
            remote_key("https://acme.visualstudio.com/shop/_git/shop")
        );
        assert_eq!(
            remote_key("https://dev.azure.com/acme/web%20shop/_git/payments").as_deref(),
            Some("dev.azure.com/acme/web shop/payments")
        );
        assert_eq!(remote_key("https://dev.azure.com/acme/shop"), None);
        assert_eq!(remote_key("git@ssh.dev.azure.com:v3/acme"), None);
    }

    #[test]
    fn a_folder_is_an_address_too() {
        assert_eq!(remote_key("/srv/git/payments.git").as_deref(), Some("file:/srv/git/payments"));
        assert_eq!(remote_key("file:///srv/git/payments.git"), remote_key("/srv/git/payments/"));
        assert!(remote_key("C:\\git\\payments").is_some());
        for nothing in
            ["", "  ", "payments", "../payments", "https://", "https://git.example.com", "https://git.example.com/"]
        {
            assert_eq!(remote_key(nothing), None, "{nothing}");
        }
    }

    #[test]
    fn no_password_and_no_token_is_stored() {
        for (url, kept) in [
            ("https://noor:t0ken@git.example.com/acme/payments.git", "https://git.example.com/acme/payments.git"),
            ("https://t0ken@git.example.com/acme/payments", "https://git.example.com/acme/payments"),
            ("https://noor:a@b@git.example.com/x", "https://git.example.com/x"),
            ("https://git.example.com/acme/a@b", "https://git.example.com/acme/a@b"),
            ("git@git.example.com:acme/payments.git", "git@git.example.com:acme/payments.git"),
            ("ssh://git:t0ken@git.example.com/acme/payments", "ssh://git@git.example.com/acme/payments"),
        ] {
            assert_eq!(without_credentials(url), kept);
            assert_eq!(remote_key(url), remote_key(kept));
        }
    }

    #[test]
    fn home_has_the_terms_of_the_delegation() {
        let mut state = State::new("orders", "Orders", "app");
        state.delegation.branch = "trunk".into();
        state.delegation.commit.larger_than_kb = 77;
        (state.limits.builders, state.limits.testers) = (3, 2);
        let home = state.terms(None);
        assert_eq!((home.branch.as_str(), &home.landing), ("trunk", &LandingMode::Merge));
        assert_eq!((home.builders, home.testers, home.commit.larger_than_kb), (3, 2, 77));
        assert_eq!((home.build.clone(), home.tests.clone()), (None, None));
        assert_eq!(state.terms(Some(HOME)), home);
        assert!(!state.has_others() && state.knows(None) && state.knows(Some(HOME)));
        assert_eq!(state.repository_name(None), "Orders");
    }

    #[test]
    fn work_elsewhere_always_goes_out_by_pull_request() {
        let mut state = State::new("orders", "Orders", "app");
        state.delegation.commit.larger_than_kb = 77;
        let mut record = payments(&state);
        // Whatever was stored.
        record.terms.landing = LandingMode::Merge;
        state.repositories.push(record);
        let there = state.terms(Some("payments"));
        assert_eq!(there.landing, LandingMode::PullRequest { target: Some("develop".into()) });
        assert_eq!((there.builders, there.testers, there.commit.larger_than_kb), (1, 1, 77));
        assert!(state.has_others() && state.repository(Some("payments")).is_some());
        assert!(state.repository(None).is_none() && state.repository(Some(HOME)).is_none());
    }

    #[test]
    fn nobody_works_in_a_repository_nobody_knows() {
        let state = State::new("orders", "Orders", "app");
        let terms = state.terms(Some("gone"));
        assert_eq!((terms.builders, terms.testers), (0, 0));
        assert!(matches!(terms.landing, LandingMode::PullRequest { .. }));
        assert!(!state.knows(Some("gone")));
    }
}
