//! What the Git host knows: which repositories there are, whom a branch asks for a review, who merges
//! and which files hold a word. Only questions, and only to Azure DevOps. No answer is never told as
//! "there is none".

use super::super::resources::Places;
use super::super::{blocking, now_ms, review};
use crate::Host;
use ide_azure_devops::model::AdoRepository;
use ide_azure_devops::{AdoClient, AdoRepoRef, Auth, api, parse_remote};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::repositories::{remote_key, without_credentials};
use ide_factory::{Factory, HOME, Owner, Reading, RepositoryId, State};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

/// The most repositories a search by name answers with.
const MOST_NAMED: usize = 50;
/// Repositories that are not in the project's list are asked for one by one, at most this many.
const MOST_ASKED: usize = 20;
/// A look at a repository doesn't wait longer for its reviewers.
const REVIEWERS_IN: Duration = Duration::from_secs(10);
/// Fewer merges say nothing about who a repository belongs to.
const FEWEST_MERGES: u32 = 3;
const YEAR_MS: f64 = 365.0 * 24.0 * 3_600_000.0;
/// Where a repository says who owns it, the first one that is there.
const OWNERS_FILES: [&str; 5] =
    ["CODEOWNERS", ".github/CODEOWNERS", ".azuredevops/CODEOWNERS", ".gitlab/CODEOWNERS", "docs/CODEOWNERS"];
/// A longer one is not read.
const LONGEST_FILE: u64 = 256 * 1024;

/// A repository by the name the Git host has for it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NamedRepository {
    pub name: String,
    /// Without a user name or a token. Empty when the factory knows none.
    pub remote: String,
    /// Whether the account may read it.
    pub access: bool,
    /// Its id, when the factory knows it already; `home` for home.
    pub known: Option<RepositoryId>,
}

/// The repositories there are, for [`super::matching::join`].
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Listed {
    pub repositories: Vec<NamedRepository>,
    /// Why the Git host could not be asked. `repositories` are then those the factory knows already.
    pub trouble: Option<String>,
}

// ---------------------------------------------------------------------------------------------
// The repositories

/// Those of home's project and those the factory knows, home included, by their names. A repository
/// that `readings` name by its address is in it too, also one the account has no access to.
pub async fn all(
    host: &Arc<Host>,
    home: &Places,
    factory: &Factory,
    readings: &[Reading],
    cancel: &CancellationToken,
) -> IdeResult<Listed> {
    let (at, known) = known(host, home, factory).await?;
    listed(&auth(host), at.as_ref(), known, readings, cancel).await
}

/// The repositories whose name has `text` in it, or the one at the address `text`. Home is left out.
pub async fn named(
    host: &Arc<Host>,
    home: &Places,
    factory: &Factory,
    text: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<NamedRepository>> {
    let (at, known) = known(host, home, factory).await?;
    search(&auth(host), at.as_ref(), known, text, cancel).await
}

/// The repositories of home's project with a file that holds `text`, home left out, by the search over
/// code. `None`: it can't be told, since many organizations have no such search. That one of them has
/// the word is a reason to read it, not that it is the other end.
pub async fn mentions(
    host: &Arc<Host>,
    home: &Places,
    text: &str,
    cancel: &CancellationToken,
) -> IdeResult<Option<Vec<String>>> {
    match of_home(host, home).await {
        Some(at) => mentioned(&auth(host), &at, text, cancel).await,
        None => Ok(None),
    }
}

/// Home on Azure DevOps, if it is there, and what the factory knows of its repositories.
async fn known(
    host: &Arc<Host>,
    home: &Places,
    factory: &Factory,
) -> IdeResult<(Option<AdoRepoRef>, Vec<NamedRepository>)> {
    let at = of_home(host, home).await;
    let address = at.as_ref().map(address_of);
    let known = factory.read(move |s| known_in(s, address)).await?;
    Ok((at, known))
}

fn known_in(state: &State, home: Option<String>) -> Vec<NamedRepository> {
    let one = |id: &str, name: &str, remote: &str| NamedRepository {
        name: name.to_owned(),
        remote: without_credentials(remote),
        access: true,
        known: Some(id.to_owned()),
    };
    // Without an address home still has its name, which its neighbours' code may use.
    let name = home.as_deref().and_then(parse_remote).map_or_else(|| state.repository_name(None), |r| r.repo);
    let mut out = vec![one(HOME, &name, &home.unwrap_or_default())];
    let added = state.repositories.iter().map(|r| (&r.id, &r.name, &r.remote));
    let read = state.network.iter().map(|r| (&r.id, &r.name, &r.remote));
    for (id, name, remote) in added.chain(read) {
        if !out.iter().any(|k| k.known.as_ref() == Some(id)) {
            out.push(one(id, name, remote.as_deref().unwrap_or_default()));
        }
    }
    out
}

async fn of_home(host: &Arc<Host>, home: &Places) -> Option<AdoRepoRef> {
    let (at, root) = (host.clone(), home.root.clone());
    match blocking(move || review::ado(&at, &root).map(|(_, repo)| repo)).await {
        Ok(repo) => Some(repo),
        Err(e) => {
            tracing::info!("factory: the Git host of the project can't be asked for repositories: {}", e.message);
            None
        }
    }
}

async fn listed(
    auth: &Auth,
    home: Option<&AdoRepoRef>,
    known: Vec<NamedRepository>,
    readings: &[Reading],
    cancel: &CancellationToken,
) -> IdeResult<Listed> {
    let (mut out, mut trouble) = (Vec::new(), None);
    match of_project(auth, home, cancel).await {
        Ok(all) => out = all,
        Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
        Err(e) => trouble = Some(e.message),
    }
    let missing = with_known(&mut out, known);
    // The host has said nothing about any of them: it is not asked again for each.
    if trouble.is_some() {
        out.extend(missing);
    } else {
        let mut asked = missing;
        for hint in readings.iter().flat_map(|r| &r.uses).flat_map(|u| &u.hints) {
            let Some(repo) = parse_remote(hint) else { continue };
            let there =
                NamedRepository { name: repo.repo.clone(), remote: address_of(&repo), access: true, known: None };
            let key = remote_key(&there.remote);
            if !out.iter().chain(&asked).any(|k| remote_key(&k.remote) == key) {
                asked.push(there);
            }
        }
        for (i, mut one) in asked.into_iter().enumerate() {
            if i < MOST_ASKED
                && let Some(repo) = parse_remote(&one.remote)
            {
                one.access = may_read(auth, &repo, cancel).await?;
            }
            out.push(one);
        }
    }
    in_order(&mut out);
    Ok(Listed { repositories: out, trouble })
}

async fn search(
    auth: &Auth,
    home: Option<&AdoRepoRef>,
    known: Vec<NamedRepository>,
    text: &str,
    cancel: &CancellationToken,
) -> IdeResult<Vec<NamedRepository>> {
    let text = text.trim();
    if let Some(repo) = parse_remote(text) {
        return at_address(auth, &repo, &known, cancel).await.map(|one| vec![one]);
    }
    if text.contains("://") || text.contains('@') {
        return Err(IdeError::unavailable("Only a repository on Azure DevOps can be looked up by its address."));
    }
    let mut out = Vec::new();
    match of_project(auth, home, cancel).await {
        Ok(all) => out = all,
        // What the factory knows can still be chosen.
        Err(e) if e.kind != ErrorKind::Cancelled && known.iter().any(|k| k.known.as_deref() != Some(HOME)) => {
            tracing::info!("factory: the repositories of the project: {}", e.message);
        }
        Err(e) => return Err(e),
    }
    let missing = with_known(&mut out, known);
    out.extend(missing);
    let wanted = text.to_lowercase();
    // One without an address can't be told from another of its name.
    out.retain(|r| r.known.as_deref() != Some(HOME) && !r.remote.is_empty() && r.name.to_lowercase().contains(&wanted));
    in_order(&mut out);
    // Those that begin with it first; the sort keeps the rest as it is.
    out.sort_by_key(|r| !r.name.to_lowercase().starts_with(&wanted));
    out.truncate(MOST_NAMED);
    Ok(out)
}

/// The repository at an address a person gives, also when it was renamed or moved there.
async fn at_address(
    auth: &Auth,
    repo: &AdoRepoRef,
    known: &[NamedRepository],
    cancel: &CancellationToken,
) -> IdeResult<NamedRepository> {
    let found = api::repository(&client(auth, &repo.org)?, repo, cancel).await;
    let (name, access) = match found {
        Ok(w) => (w.name, w.is_disabled != Some(true)),
        Err(e) if e.kind == ErrorKind::PermissionDenied => (repo.repo.clone(), false),
        Err(e) if e.kind == ErrorKind::NotFound => {
            return Err(IdeError::not_found(format!(
                "There is no repository {} in {}, or your account has no access to it.",
                repo.repo, repo.project
            )));
        }
        Err(e) => return Err(e),
    };
    let remote = address_of(&AdoRepoRef { repo: name.clone(), ..repo.clone() });
    let key = remote_key(&remote);
    let known = known.iter().find(|k| remote_key(&k.remote) == key).and_then(|k| k.known.clone());
    Ok(NamedRepository { name, remote, access, known })
}

async fn mentioned(
    auth: &Auth,
    home: &AdoRepoRef,
    text: &str,
    cancel: &CancellationToken,
) -> IdeResult<Option<Vec<String>>> {
    let hits = api::code_search(&client(auth, &home.org)?, &home.project, text, cancel).await?;
    Ok(hits.map(|hits| {
        let mut names: Vec<String> = hits.into_iter().map(|h| h.repository).collect();
        names.retain(|name| !name.eq_ignore_ascii_case(&home.repo));
        names.sort();
        names.dedup();
        names
    }))
}

async fn of_project(
    auth: &Auth,
    home: Option<&AdoRepoRef>,
    cancel: &CancellationToken,
) -> IdeResult<Vec<NamedRepository>> {
    let home = home.ok_or_else(|| {
        IdeError::unavailable("The project is not on Azure DevOps, so its other repositories can't be listed.")
    })?;
    let all = api::repositories(&client(auth, &home.org)?, &home.project, cancel).await?;
    Ok(all.into_iter().map(|r| named_as(&home.org, r)).collect())
}

fn named_as(org: &str, r: AdoRepository) -> NamedRepository {
    let remote = address_of(&AdoRepoRef { org: org.to_owned(), project: r.project, repo: r.name.clone() });
    NamedRepository { name: r.name, remote, access: !r.disabled, known: None }
}

/// Gives those of `known` that are in `all` their ids, and returns the others.
fn with_known(all: &mut [NamedRepository], known: Vec<NamedRepository>) -> Vec<NamedRepository> {
    let mut missing = Vec::new();
    for k in known {
        let key = remote_key(&k.remote);
        match all.iter_mut().find(|r| key.is_some() && remote_key(&r.remote) == key) {
            Some(r) => r.known = k.known,
            None => missing.push(k),
        }
    }
    missing
}

/// Whether the account may read a repository that is known to be there. Only the host's own "no" is
/// one: without an answer reading it will tell.
async fn may_read(auth: &Auth, repo: &AdoRepoRef, cancel: &CancellationToken) -> IdeResult<bool> {
    let found = match client(auth, &repo.org) {
        Ok(client) => api::repository(&client, repo, cancel).await,
        Err(e) => Err(e),
    };
    match found {
        Ok(w) => Ok(w.is_disabled != Some(true)),
        Err(e) if e.kind == ErrorKind::Cancelled => Err(e),
        // It hides from an account what the account may not see.
        Err(e) if matches!(e.kind, ErrorKind::PermissionDenied | ErrorKind::NotFound) => Ok(false),
        Err(e) => {
            tracing::info!("factory: asking for {}: {}", repo.repo, e.message);
            Ok(true)
        }
    }
}

fn in_order(all: &mut [NamedRepository]) {
    all.sort_by_cached_key(|r| (r.name.to_lowercase(), r.remote.clone()));
}

/// The address it is cloned from, without a user.
fn address_of(repo: &AdoRepoRef) -> String {
    let plain = |part: &str| part.replace('%', "%25").replace(' ', "%20");
    let org = AdoRepoRef { org: plain(&repo.org), ..repo.clone() }.org_url();
    format!("{org}/{}/_git/{}", plain(&repo.project), plain(&repo.repo))
}

// ---------------------------------------------------------------------------------------------
// Whose it is

/// Who has the repository at `remote`, and how that is known, as a sentence: whom its branch asks for a
/// review of every change, else its owners file in `copy`, else who merged most of the last year.
/// `None`: nobody can be named. `branch`: its main one when `None`.
pub async fn owner(
    host: &Arc<Host>,
    remote: Option<&str>,
    branch: Option<&str>,
    copy: Option<&Path>,
    cancel: &CancellationToken,
) -> IdeResult<Option<(Owner, String)>> {
    let copy = copy.map(Path::to_path_buf);
    let file = blocking(move || Ok(copy.as_deref().and_then(owners_file))).await?;
    owner_of(&auth(host), remote.and_then(parse_remote), branch, file.as_deref(), now_ms(), cancel).await
}

/// Whom the Git host asks for a review of every change in `branch` (`None`: the main one). Empty also
/// when it could not be asked: what is shown with it goes on without.
pub async fn reviewers(
    host: &Arc<Host>,
    remote: &str,
    branch: Option<&str>,
    cancel: &CancellationToken,
) -> Vec<String> {
    let Some(repo) = parse_remote(remote) else { return Vec::new() };
    let auth = auth(host);
    let asked = tokio::time::timeout(REVIEWERS_IN, required(&auth, &repo, branch, cancel)).await;
    match asked {
        Ok(Ok(people)) => people.into_iter().map(|p| p.name).collect(),
        Ok(Err(e)) => {
            tracing::info!("factory: the reviewers of {}: {}", repo.repo, e.message);
            Vec::new()
        }
        Err(_) => {
            tracing::info!("factory: the reviewers of {}: no answer in time", repo.repo);
            Vec::new()
        }
    }
}

async fn owner_of(
    auth: &Auth,
    repo: Option<AdoRepoRef>,
    branch: Option<&str>,
    file: Option<&str>,
    now: f64,
    cancel: &CancellationToken,
) -> IdeResult<Option<(Owner, String)>> {
    let unless_stopped = |what: &str, e: IdeError| {
        if e.kind == ErrorKind::Cancelled {
            return Err(e);
        }
        tracing::info!("factory: {what}: {}", e.message);
        Ok(())
    };
    if let Some(repo) = &repo {
        match required(auth, repo, branch, cancel).await {
            Ok(people) => {
                // A team stays when a person goes.
                let first = people.iter().find(|p| !p.person).or(people.first()).cloned();
                if let Some(owner) = first {
                    let why = format!("{} is asked to review every change.", owner.name);
                    return Ok(Some((owner, why)));
                }
            }
            Err(e) => unless_stopped("the required reviewers", e)?,
        }
    }
    let written = file.and_then(code_owner);
    if let Some(Written::Name(owner)) = written {
        return Ok(Some((owner, IN_FILE.into())));
    }
    let mut merged = Vec::new();
    if let Some(repo) = &repo {
        match merges(auth, repo, branch, now, cancel).await {
            Ok(found) => merged = found,
            Err(e) => unless_stopped("who merges", e)?,
        }
    }
    if let Some(Written::Email(email)) = written {
        let known = merged.iter().find(|(who, _)| who.unique_name.eq_ignore_ascii_case(&email));
        let name = known.map_or(email, |(who, _)| who.display_name.clone());
        return Ok(Some((Owner { name, person: true, why: None }, IN_FILE.into())));
    }
    let all: u32 = merged.iter().map(|(_, n)| n).sum();
    // Most of it: more than everybody else together.
    let most = merged.into_iter().next().filter(|(_, n)| *n >= FEWEST_MERGES && n * 2 > all);
    Ok(most.map(|(who, _)| {
        let why = format!("{} merged most of it in the last year.", who.display_name);
        (Owner { name: who.display_name, person: true, why: None }, why)
    }))
}

const IN_FILE: &str = "Its owners file says so.";

async fn required(
    auth: &Auth,
    repo: &AdoRepoRef,
    branch: Option<&str>,
    cancel: &CancellationToken,
) -> IdeResult<Vec<Owner>> {
    let client = client(auth, &repo.org)?;
    let branch = branch_of(&client, repo, branch, cancel).await?;
    let found = api::required_reviewers(&client, repo, &branch, cancel).await?;
    if found.unnamed > 0 {
        tracing::info!("factory: {} reviewers of {} have no name yet", found.unnamed, repo.repo);
    }
    let owner = |p: ide_azure_devops::model::AdoRequiredReviewer| Owner {
        name: without_scope(&p.identity.display_name).to_owned(),
        person: !p.is_group,
        why: None,
    };
    Ok(found.people.into_iter().map(owner).collect())
}

async fn merges(
    auth: &Auth,
    repo: &AdoRepoRef,
    branch: Option<&str>,
    now: f64,
    cancel: &CancellationToken,
) -> IdeResult<Vec<(ide_azure_devops::AdoIdentity, u32)>> {
    let client = client(auth, &repo.org)?;
    let branch = branch_of(&client, repo, branch, cancel).await?;
    api::merged_by(&client, repo, &branch, &day(now - YEAR_MS), cancel).await
}

async fn branch_of(
    client: &AdoClient,
    repo: &AdoRepoRef,
    branch: Option<&str>,
    cancel: &CancellationToken,
) -> IdeResult<String> {
    if let Some(branch) = branch.filter(|b| !b.is_empty()) {
        return Ok(branch.to_owned());
    }
    let main = api::connection(client, repo, cancel).await?.default_branch;
    main.ok_or_else(|| IdeError::not_found(format!("{} has no branch yet", repo.repo)))
}

/// `[shop]\Payments Team` is how Azure DevOps names the team of a project.
fn without_scope(name: &str) -> &str {
    match name.split_once("]\\") {
        Some((scope, team)) if scope.starts_with('[') && !team.is_empty() => team,
        _ => name,
    }
}

/// `2025-12-24T00:00:00Z`, the day `ms` is in (Howard Hinnant's algorithm).
fn day(ms: f64) -> String {
    let z = (ms / 86_400_000.0).floor() as i64 + 719_468;
    let (era, doe) = (z.div_euclid(146_097), z.rem_euclid(146_097));
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let (year, day) = (yoe + era * 400 + i64::from(month <= 2), doy - (153 * mp + 2) / 5 + 1);
    format!("{year:04}-{month:02}-{day:02}T00:00:00Z")
}

fn owners_file(copy: &Path) -> Option<String> {
    OWNERS_FILES.iter().find_map(|name| {
        let path = copy.join(name);
        // Not through a link, which may lead out of the copy.
        std::fs::symlink_metadata(&path).ok().filter(|m| m.is_file() && m.len() <= LONGEST_FILE)?;
        std::fs::read(&path).ok().map(|read| String::from_utf8_lossy(&read).into_owned())
    })
}

/// Who an owners file names.
#[derive(Clone, Debug, PartialEq)]
enum Written {
    Name(Owner),
    Email(String),
}

/// The owner of everything in a `CODEOWNERS`: its last rule for all files counts, and one that names
/// nobody takes the owner away. Rules for single folders say nothing about the whole.
fn code_owner(text: &str) -> Option<Written> {
    let mut out = None;
    for line in text.lines() {
        let line = line.split_once(" #").map_or(line, |(rule, _)| rule).trim();
        // `[Payments]` begins a section.
        if line.is_empty() || line.starts_with(['#', '[', '^']) {
            continue;
        }
        let mut words = line.split_whitespace();
        if !matches!(words.next(), Some("*" | "/" | "/*" | "**" | "/**" | "**/*" | "/**/*")) {
            continue;
        }
        let owners: Vec<Written> = words.filter_map(written).collect();
        let team = owners.iter().find(|o| matches!(o, Written::Name(owner) if !owner.person));
        out = team.or(owners.first()).cloned();
    }
    out
}

/// `@acme/payments-team`, `@noor` or `noor@example.org`.
fn written(word: &str) -> Option<Written> {
    let name = |name: &str, person: bool| {
        (!name.is_empty()).then(|| Written::Name(Owner { name: name.to_owned(), person, why: None }))
    };
    match word.strip_prefix('@') {
        Some(team) if team.contains('/') => name(team.rsplit('/').next().unwrap_or_default(), false),
        Some(person) => name(person, true),
        None => {
            let (user, place) = word.split_once('@')?;
            (!user.is_empty() && place.contains('.')).then(|| Written::Email(word.to_owned()))
        }
    }
}

// ---------------------------------------------------------------------------------------------
// The client

fn auth(host: &Host) -> Auth {
    let pats = host.ado_pats.clone();
    Auth::new(Arc::new(move |org| pats.get(org)))
}

#[cfg(not(test))]
fn client(auth: &Auth, org: &str) -> IdeResult<AdoClient> {
    Ok(AdoClient::new(org, auth.clone()))
}

/// In a test only a stand-in that was started for the organization, never a real host.
#[cfg(test)]
fn client(_: &Auth, org: &str) -> IdeResult<AdoClient> {
    #[cfg(debug_assertions)]
    if let Some(client) = review::stand_in::client_of(org) {
        return Ok(client);
    }
    Err(IdeError::unavailable(format!("No stand-in was started for {org}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn team(name: &str) -> Option<Written> {
        Some(Written::Name(Owner { name: name.into(), person: false, why: None }))
    }

    #[test]
    fn an_owners_file_names_one_for_everything() {
        let noor = Some(Written::Name(Owner { name: "noor".into(), person: true, why: None }));
        for (text, owner) in [
            ("* @acme/payments-team", team("payments-team")),
            ("# all\n*  @noor  # since May\n/docs/ @ida\n", noor.clone()),
            ("* @noor @acme/payments-team", team("payments-team")),
            ("* @noor\n* @acme/payments-team", team("payments-team")),
            ("* noor.bakr@example.org", Some(Written::Email("noor.bakr@example.org".into()))),
            ("[Payments]\n* @noor", noor),
            // Single folders say nothing about the whole.
            ("/docs/ @ida\n*.cs @noor", None),
            ("* @noor\n*", None),
            ("* nobody", None),
            ("", None),
        ] {
            assert_eq!(code_owner(text), owner, "{text}");
        }
    }

    #[test]
    fn an_owners_file_is_read_where_it_may_be_and_not_through_a_link() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(owners_file(dir.path()), None);
        std::fs::create_dir(dir.path().join("docs")).unwrap();
        std::fs::write(dir.path().join("docs/CODEOWNERS"), "* @noor").unwrap();
        assert_eq!(owners_file(dir.path()).as_deref(), Some("* @noor"));
        #[cfg(unix)]
        {
            let other = tempfile::tempdir().unwrap();
            std::fs::write(other.path().join("secret"), "* @ida").unwrap();
            std::os::unix::fs::symlink(other.path().join("secret"), dir.path().join("CODEOWNERS")).unwrap();
            assert_eq!(owners_file(dir.path()).as_deref(), Some("* @noor"));
        }
    }

    #[test]
    fn days_and_names_are_written_as_azure_has_them() {
        assert_eq!(day(0.0), "1970-01-01T00:00:00Z");
        assert_eq!(day(951_782_400_000.0), "2000-02-29T00:00:00Z");
        assert_eq!(day(1_798_156_799_999.0), "2026-12-24T00:00:00Z");
        assert_eq!(without_scope("[shop]\\Payments Team"), "Payments Team");
        assert_eq!(without_scope("Noor Bakr"), "Noor Bakr");
        let repo = AdoRepoRef { org: "acme".into(), project: "web shop".into(), repo: "Payments".into() };
        assert_eq!(parse_remote(&address_of(&repo)), Some(repo));
    }

    #[test]
    fn home_and_what_was_added_or_read_are_known() {
        let mut state = State::new("orders", "Orders", "app");
        let names = |all: &[NamedRepository]| -> Vec<(String, Option<String>)> {
            all.iter().map(|r| (r.name.clone(), r.known.clone())).collect()
        };
        assert_eq!(names(&known_in(&state, None)), [("Orders".to_owned(), Some(HOME.to_owned()))]);
        let loyalty = ide_factory::NetworkRepository {
            id: "loyalty".into(),
            name: "Loyalty".into(),
            remote: Some("https://noor:pa55@dev.azure.com/acme/shop/_git/Loyalty".into()),
            home: false,
            depth: ide_factory::Depth::Name,
            state: ide_factory::ReadState::NotRead,
            what: None,
            what_by: ide_factory::KnownBy::Rules,
            owner: None,
            owner_by: ide_factory::KnownBy::Rules,
            built_with: vec![],
            provides: vec![],
            places: vec![],
            good: vec![],
            commit: None,
            read_ms: None,
            trouble: None,
            why: None,
        };
        state.network.push(loyalty);
        let all = known_in(&state, Some("https://dev.azure.com/acme/shop/_git/orders-api".into()));
        assert_eq!(
            names(&all),
            [("orders-api".to_owned(), Some(HOME.to_owned())), ("Loyalty".to_owned(), Some("loyalty".to_owned()))]
        );
        assert_eq!(all[1].remote, "https://dev.azure.com/acme/shop/_git/Loyalty");
    }

    #[test]
    fn a_test_never_reaches_a_real_host() {
        assert!(client(&Auth::without_saved_pats(), "an-org-nobody-started").is_err());
    }

    #[cfg(debug_assertions)]
    mod asked {
        use super::*;
        use crate::factory::review::stand_in::{Pr, StandIn, person};
        use ide_factory::{CodePlace, ConnectionKind, Use};
        use serde_json::json;

        /// 2026-12-24, noon.
        const NOW: f64 = 1_798_113_600_000.0;

        fn start(org: &str, repos: &[&str]) -> (StandIn, AdoRepoRef) {
            let there = StandIn::start(org);
            for repo in repos {
                there.add(repo, Pr::new(1, "feature/a", "c1"));
            }
            let home = there.repo("orders");
            (there, home)
        }

        fn known(repo: &AdoRepoRef, id: &str) -> NamedRepository {
            NamedRepository { name: repo.repo.clone(), remote: address_of(repo), access: true, known: Some(id.into()) }
        }

        fn naming(address: String) -> Reading {
            let at = CodePlace { path: "azure-pipelines.yml".into(), line: 3, commit: "c1".into(), digest: "d".into() };
            let used = Use { kind: ConnectionKind::Pipeline, name: "build.yml".into(), at, hints: vec![address] };
            Reading {
                repository: HOME.into(),
                commit: "c1".into(),
                what: None,
                owner: None,
                built_with: vec![],
                provides: vec![],
                uses: vec![used],
                places: vec![],
                cost_usd: 0.0,
                trouble: None,
            }
        }

        fn stop() -> CancellationToken {
            CancellationToken::new()
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn the_projects_repositories_are_listed_with_those_nobody_may_read() {
            let (there, home) = start("list", &["orders", "payments", "customer-data", "notify"]);
            there.forbid("customer-data");
            there.forbid("notify");
            let auth = Auth::without_saved_pats();
            let all = vec![known(&home, HOME), known(&there.repo("customer-data"), "customers")];
            let readings = [naming(address_of(&there.repo("notify")))];
            let found = listed(&auth, Some(&home), all, &readings, &stop()).await.unwrap();
            let short: Vec<_> =
                found.repositories.iter().map(|r| (r.name.as_str(), r.access, r.known.as_deref())).collect();
            assert_eq!(
                short,
                [
                    ("customer-data", false, Some("customers")),
                    ("notify", false, None),
                    ("orders", true, Some(HOME)),
                    ("payments", true, None),
                ]
            );
            assert_eq!(found.trouble, None);
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn a_host_that_does_not_answer_is_trouble_and_not_an_empty_list() {
            let auth = Auth::without_saved_pats();
            let home = AdoRepoRef { org: "nobody-there".into(), project: "shop".into(), repo: "orders".into() };
            let found = listed(&auth, Some(&home), vec![known(&home, HOME)], &[], &stop()).await.unwrap();
            assert!(found.trouble.is_some());
            assert_eq!((found.repositories.len(), found.repositories[0].access), (1, true));
            assert!(listed(&auth, None, vec![], &[], &stop()).await.unwrap().trouble.is_some());
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn a_repository_is_found_by_a_part_of_its_name_or_its_address() {
            let (there, home) = start("search", &["orders", "payments", "old-payments", "menu", "notify"]);
            there.forbid("notify");
            let auth = Auth::without_saved_pats();
            let all = || vec![known(&home, HOME), known(&there.repo("payments"), "payments")];
            let search = async |text: &str| search(&auth, Some(&home), all(), text, &stop()).await;
            let names = |found: Vec<NamedRepository>| found.into_iter().map(|r| r.name).collect::<Vec<_>>();
            assert_eq!(names(search("Pay").await.unwrap()), ["payments", "old-payments"]);
            assert!(names(search("orders").await.unwrap()).is_empty(), "home is no answer");
            assert_eq!(names(search("").await.unwrap()), ["menu", "old-payments", "payments"]);

            let one = search(&address_of(&there.repo("payments"))).await.unwrap();
            assert_eq!((one.len(), one[0].known.as_deref(), one[0].access), (1, Some("payments"), true));
            let shut = search(&address_of(&there.repo("notify"))).await.unwrap();
            assert_eq!((shut[0].access, shut[0].known.as_deref()), (false, None));
            let gone = search(&address_of(&there.repo("moved"))).await.unwrap_err();
            assert_eq!(gone.kind, ErrorKind::NotFound);
            let other = search("https://git.example.com/acme/payments").await.unwrap_err();
            assert_eq!(other.kind, ErrorKind::Unavailable);
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn a_stopped_question_is_no_answer() {
            let (_, home) = start("stopped", &["orders"]);
            let cancel = CancellationToken::new();
            cancel.cancel();
            let auth = Auth::without_saved_pats();
            let asked = listed(&auth, Some(&home), vec![known(&home, HOME)], &[], &cancel).await;
            assert_eq!(asked.unwrap_err().kind, ErrorKind::Cancelled);
            let asked = owner_of(&auth, Some(home), Some("main"), Some("* @noor"), NOW, &cancel).await;
            assert_eq!(asked.unwrap_err().kind, ErrorKind::Cancelled);
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn the_owner_is_who_must_review_then_the_file_then_who_merges() {
            let (there, _) = start("owner", &["payments"]);
            let (ida, noor) = (person("Ida Holm"), person("Noor Bakr"));
            for (id, who) in [(2, &ida), (3, &ida), (4, &ida), (5, &noor)] {
                there.add("payments", Pr::merged(id, "feature/b", "2026-11-02T08:00:00Z", who.clone()));
            }
            for id in 6..16 {
                there.add("payments", Pr::merged(id, "feature/c", "2024-01-02T08:00:00Z", noor.clone()));
            }
            let auth = Auth::without_saved_pats();
            let owner = async |file: Option<&str>| {
                let found = owner_of(&auth, Some(there.repo("payments")), None, file, NOW, &stop()).await;
                found.unwrap().map(|(owner, why)| (owner.name, owner.person, why))
            };
            let said = |name: &str, person: bool, why: &str| Some((name.to_owned(), person, why.to_owned()));
            assert_eq!(owner(None).await, said("Ida Holm", true, "Ida Holm merged most of it in the last year."));
            assert_eq!(owner(Some("* @acme/tills")).await, said("tills", false, IN_FILE));
            // An address becomes the name the host has for it.
            assert_eq!(owner(Some("* noor.bakr@example.org")).await, said("Noor Bakr", true, IN_FILE));
            assert_eq!(owner(Some("* sam@example.org")).await, said("sam@example.org", true, IN_FILE));

            // Asked for by the branch, but nobody has seen the name yet.
            there.require("payments", &["team"]);
            assert_eq!(owner(Some("* @acme/tills")).await, said("tills", false, IN_FILE));
            let team = json!({ "id": "team", "displayName": "[shop]\\Payments Team", "isContainer": true });
            there.change("payments", 1, |pr| pr.reviewers.push(team));
            let why = "Payments Team is asked to review every change.";
            assert_eq!(owner(Some("* @acme/tills")).await, said("Payments Team", false, why));
            let people = required(&auth, &there.repo("payments"), Some("main"), &stop()).await.unwrap();
            assert_eq!(people, [Owner { name: "Payments Team".into(), person: false, why: None }]);
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn without_most_of_the_merges_nobody_is_named() {
            let (there, _) = start("nobody", &["menu", "loyalty"]);
            let (ida, noor) = (person("Ida Holm"), person("Noor Bakr"));
            for (id, who) in [(2, &ida), (3, &ida), (4, &ida), (5, &noor), (6, &noor), (7, &noor)] {
                there.add("menu", Pr::merged(id, "feature/b", "2026-11-02T08:00:00Z", who.clone()));
            }
            there.add("loyalty", Pr::merged(2, "feature/b", "2026-11-02T08:00:00Z", ida));
            let auth = Auth::without_saved_pats();
            for repo in ["menu", "loyalty"] {
                let found = owner_of(&auth, Some(there.repo(repo)), Some("main"), None, NOW, &stop()).await;
                assert_eq!(found.unwrap(), None, "{repo}");
            }
            // A host that fails takes nothing away from the file, and there may be no host at all.
            there.refuse("menu");
            for repo in [Some(there.repo("menu")), None] {
                let found = owner_of(&auth, repo.clone(), None, Some("* @noor"), NOW, &stop()).await.unwrap();
                assert_eq!(found.map(|(o, _)| o.name).as_deref(), Some("noor"));
                assert_eq!(owner_of(&auth, repo, None, None, NOW, &stop()).await.unwrap(), None);
            }
        }

        #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
        async fn without_a_search_over_code_nothing_is_said() {
            let (there, home) = start("code", &["orders"]);
            let auth = Auth::without_saved_pats();
            assert_eq!(mentioned(&auth, &home, "guest-mail", &stop()).await.unwrap(), None);
            there.finds(&[("notify", "/src/a.ts"), ("orders", "/src/b.cs"), ("notify", "/src/c.ts")]);
            let found = mentioned(&auth, &home, "guest-mail", &stop()).await.unwrap();
            assert_eq!(found, Some(vec!["notify".to_owned()]));
        }
    }
}
