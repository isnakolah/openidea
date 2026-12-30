//! What was read about a project, before anything is concluded from it. Everything here came from
//! this machine or from a source the person already connected.

use crate::model::*;
use serde::{Deserialize, Serialize};

macro_rules! facts {
    ($(#[$m:meta])* struct $name:ident { $($(#[$f:meta])* $field:ident: $ty:ty),* $(,)? }) => {
        $(#[$m])*
        #[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
        #[serde(rename_all = "camelCase", default)]
        pub struct $name { $($(#[$f])* pub $field: $ty),* }
    };
}

facts! {
    struct ProjectFacts {
        name: String,
        /// The branch finished work goes to.
        branch: String,
        /// The branch the person worked on when the reading began; the main one when none was checked
        /// out. The other branches have only what it has not either. Empty: not known.
        here: String,
        /// [`FactoryKind::id`] the files point to.
        kind: String,
        /// The file that decided it, relative to the project.
        kind_from: String,
        /// "TypeScript, React, Vite".
        stack: Vec<String>,
        tests: Vec<Command>,
        /// Files that describe the automatic build.
        ci: Vec<String>,
        /// Folders that hold the code, most used first.
        areas: Vec<String>,
        /// Paths only the person may change: payments, secrets, deployment.
        protected: Vec<String>,
        /// Work goes out through pull requests: the workflow file names Azure DevOps, or `origin` is there.
        pull_requests: bool,
        /// The project's own command that captures its screens.
        capture: Option<String>,
        /// What a design book that is there already says.
        design: Option<SetupDesign>,
    }
}
facts! {
    struct Command {
        command: String,
        /// The file that declares it.
        from: String,
    }
}
facts! {
    struct CommitFact {
        id: String,
        subject: String,
        /// `You` for the person whose Git identity this is.
        author: String,
        /// The person made it, or an agent that wrote it under its own name and had them commit it.
        /// `None`: not known, because an older version read it, or their address or login is missing.
        own: Option<bool>,
        /// The agent its trailers name.
        helper: Option<String>,
        at_ms: f64,
        files: Vec<String>,
        /// The branch it is on when it is not part of the main one.
        branch: Option<String>,
        landed: bool,
        merge: bool,
        /// Tickets it names: `#12`, `TFT-3`.
        refs: Vec<String>,
        /// Tickets it says it closes.
        closes: Vec<String>,
    }
}
facts! {
    /// The branch the person works on with commits the main one does not have, or another branch
    /// with commits that neither of the two has.
    struct BranchFact {
        name: String,
        /// Its newest commit.
        commit: String,
        /// Those commits, whoever wrote them.
        ahead: u32,
        /// Those of them that are the person's work, see [`CommitFact::is_work`]. `None`: not known.
        own: Option<u32>,
        /// When the newest of the person's own was made; the newest of all when they have none.
        last_ms: f64,
        /// The person made at least one of them. Merging what others wrote is not enough.
        mine: bool,
    }
}
facts! {
    /// A past conversation with an agent.
    struct SessionFact {
        id: String,
        /// "Claude Code".
        provider: String,
        title: String,
        from_ms: f64,
        to_ms: f64,
        branch: Option<String>,
        files: Vec<String>,
        refs: Vec<String>,
        /// Commits its transcript names.
        commits: Vec<String>,
        /// Tests its last recorded run passed; `None` without a recorded passing run.
        tests: Option<u32>,
        /// False when only its dates are known.
        transcript: bool,
        /// Its first request, shortened.
        opening: String,
    }
}
/// Why a ticket is the person's or related to them.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tie {
    Assigned,
    Author,
    /// Asked to review it.
    Reviewer,
    /// Mentioned in it, or commented on it: GitHub's search doesn't say which.
    Involved,
    /// Jira has them among those who follow it.
    Following,
}

facts! {
    struct TicketFact {
        /// "GitHub", "Jira", "Azure DevOps".
        provider: String,
        label: String,
        title: String,
        /// The provider's own word.
        state: String,
        open: bool,
        /// Closed as finished, not as abandoned.
        done: bool,
        url: Option<String>,
        created_ms: f64,
        updated_ms: f64,
        /// Its unticked boxes.
        asks: Vec<String>,
        labels: Vec<String>,
        /// Set for a pull request: whether it was merged.
        merged: Option<bool>,
        branch: Option<String>,
        /// Tickets a pull request belongs to.
        refs: Vec<String>,
        /// Who it is assigned to; who opened it, for a pull request. `None`: nobody, or not known.
        assignee: Option<String>,
        /// Theirs to do: assigned to the person, or a pull request they opened.
        mine: bool,
        /// See [`TicketFact::is_related`].
        ties: Vec<Tie>,
        /// The board's column for its state.
        column: Option<TaskState>,
        comments: Option<u32>,
        /// Who wrote the newest comment, and what.
        comment_by: Option<String>,
        comment: Option<String>,
        /// A pull request that waits for the person's review.
        asks_review: bool,
        /// Comments on the person's own pull request that nobody answered yet.
        threads: u32,
        /// The newest commit of a pull request.
        commit: Option<String>,
        /// An older version put it on the board without saying why it is the person's. It stays until
        /// the tracker is read again.
        unsure: bool,
    }
}
facts! {
    struct WorktreeFact {
        name: String,
        path: String,
        branch: Option<String>,
        main: bool,
        /// Files with uncommitted changes.
        dirty: Vec<String>,
    }
}
facts! {
    /// A note left in the code.
    struct NoteFact {
        path: String,
        line: u32,
        text: String,
        /// The added source it came from; empty for the project's own.
        from: String,
    }
}
facts! {
    struct DocFact {
        path: String,
        title: String,
        /// Its first paragraph.
        text: String,
        open: Vec<String>,
        /// The line of each open item, from 1, in the order of `open`; empty when not known.
        lines: Vec<u32>,
        done: Vec<String>,
        /// The added source it came from; empty for the project's own.
        from: String,
    }
}
facts! {
    struct Evidence {
        project: ProjectFacts,
        commits: Vec<CommitFact>,
        branches: Vec<BranchFact>,
        sessions: Vec<SessionFact>,
        tickets: Vec<TicketFact>,
        worktrees: Vec<WorktreeFact>,
        notes: Vec<NoteFact>,
        docs: Vec<DocFact>,
        /// Rows of work that stood on the card of a ticket that went when an older setup was opened:
        /// `branch:receipts`. It is never too old for the board.
        begun: Vec<String>,
        /// Who the person is on GitHub, whose address their commits made there have.
        login: Option<String>,
    }
}

impl CommitFact {
    /// Made by the person, or by an agent that worked for them. What is not known counts, so that no
    /// work of theirs is lost.
    pub fn is_persons(&self) -> bool {
        self.own.unwrap_or(true)
    }

    /// Work of the person: a merge only brings what others wrote.
    pub fn is_work(&self) -> bool {
        self.own.is_none_or(|own| own && !self.merge)
    }
}

impl TicketFact {
    /// The one test of what belongs on the person's board: they are assigned, opened it, were asked
    /// to review it, are mentioned in it or commented on it. A ticket nobody has is not theirs.
    pub fn is_related(&self) -> bool {
        self.mine || self.asks_review || !self.ties.is_empty()
    }

    /// Whether it has a card: it is related, or nobody can say yet that it is not.
    pub fn is_shown(&self) -> bool {
        self.is_related() || self.unsure
    }

    /// `github.com/ida/orders` of a ticket on GitHub.
    pub fn repository(&self) -> Option<String> {
        let url = self.url.as_deref().filter(|_| self.provider == "GitHub")?;
        let parts: Vec<&str> = url.split_once("://")?.1.splitn(4, '/').collect();
        (parts.len() == 4).then(|| parts[..3].join("/").to_lowercase())
    }
}

impl Evidence {
    /// Forgets what came from `source`, because the person left it out.
    pub fn forget(&mut self, source: &str) {
        match source {
            source::COMMITS => {
                self.commits.clear();
                self.branches.clear();
            }
            source::WORKTREES => self.worktrees.clear(),
            source::SESSIONS => self.sessions.clear(),
            source::DOCS => self.docs.retain(|d| !d.from.is_empty()),
            source::NOTES => self.notes.retain(|n| !n.from.is_empty()),
            source::CHECKS => {
                self.project.tests.clear();
                self.project.ci.clear();
            }
            source::GITHUB => {
                self.tickets.retain(|t| t.provider != "GitHub");
                self.login = None;
            }
            source::JIRA => self.tickets.retain(|t| t.provider != "Jira"),
            source::AZURE => self.tickets.retain(|t| t.provider != "Azure DevOps"),
            added => {
                self.docs.retain(|d| d.from != added);
                self.notes.retain(|n| n.from != added);
            }
        }
    }
}

/// Ids of the sources, in reading order.
pub mod source {
    pub const COMMITS: &str = "commits";
    pub const WORKTREES: &str = "worktrees";
    pub const DOCS: &str = "docs";
    pub const CHECKS: &str = "checks";
    pub const NOTES: &str = "notes";
    pub const SESSIONS: &str = "sessions";
    pub const GITHUB: &str = "github";
    pub const JIRA: &str = "jira";
    pub const AZURE: &str = "azure";
    /// The agent that reads the result for understanding; optional.
    pub const AGENT: &str = "agent";
    /// Those that are asked over the network, each with the provider its tickets name.
    pub const TRACKERS: &[(&str, &str)] = &[(GITHUB, "GitHub"), (JIRA, "Jira"), (AZURE, "Azure DevOps")];
    pub const ALL: &[(&str, &str)] = &[
        (COMMITS, "Commits"),
        (WORKTREES, "Worktrees"),
        (DOCS, "README and docs"),
        (CHECKS, "Tests and automatic builds"),
        (NOTES, "Notes in the code"),
        (SESSIONS, "Past agent sessions"),
        (GITHUB, "GitHub issues"),
        (JIRA, "Jira"),
        (AZURE, "Azure DevOps"),
        (AGENT, "Understanding"),
    ];
}

/// Prefix of the id of a folder or file the person added.
pub const ADDED: &str = "added:";
/// The detail of a source the person left out.
pub const LEFT_OUT: &str = "You left it out";
/// The detail of the person's own Jira while nothing of the project names a ticket of it. Nothing of
/// it is read until they add it.
pub const OFFERED: &str = "Jira is signed in here, and this project does not name its tickets";

/// What [`OFFERED`] was called before the source could be added; saved setups and factories that
/// were started then still have it.
pub(super) const NOTHING_TO_LOOK_UP: &str = "No commit or session names a Jira ticket, so there is nothing to look up";

/// The person left it out, as opposed to a source that could not be used.
pub fn is_left_out(source: &Source) -> bool {
    source.state == SourceState::Skipped && source.detail == LEFT_OUT
}

/// Whether the person left the source `id` out, so that nothing is asked of it.
pub fn leaves_out(sources: &[Source], id: &str) -> bool {
    sources.iter().any(|s| s.id == id && is_left_out(s))
}

/// Leaves a source out. What was read of it is the caller's to forget.
pub fn leave_out(source: &mut Source) {
    source.state = SourceState::Skipped;
    source.detail = LEFT_OUT.into();
    source.read = 0;
    source.total = None;
}

/// Whether the source could be read and waits for the person to add it.
pub fn is_offered(source: &Source) -> bool {
    source.state == SourceState::Skipped && source.detail == OFFERED
}

/// Has a source that was left out read again, or one that is offered read at all.
pub fn bring_back(source: &mut Source) {
    if is_left_out(source) || is_offered(source) {
        source.state = SourceState::Waiting;
        source.detail = String::new();
    }
}

/// The added folder or file a source stands for.
pub fn added_path(source: &str) -> Option<&str> {
    source.strip_prefix(ADDED)
}

/// A source that was not read yet.
pub fn waiting(id: &str) -> Source {
    Source {
        id: id.into(),
        title: source::ALL.iter().find(|(i, _)| *i == id).map_or(added_path(id).unwrap_or(id), |(_, t)| t).into(),
        detail: String::new(),
        state: SourceState::Waiting,
        read: 0,
        total: None,
        last_ms: None,
        changes: Vec::new(),
    }
}

/// Files that are never opened while reading a project.
pub fn is_secret_file(path: &str) -> bool {
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path).to_ascii_lowercase();
    let example = ["example", "sample", "template", "dist"].iter().any(|e| name.ends_with(e));
    (name.starts_with(".env") && !example)
        || ["id_rsa", "id_ed25519", "id_ecdsa", "id_dsa", ".npmrc", ".netrc", ".pypirc", ".htpasswd", "credentials"]
            .contains(&name.as_str())
        || [".pem", ".key", ".p12", ".pfx", ".keystore", ".jks", ".ppk", ".kdbx", ".mobileprovision"]
            .iter()
            .any(|e| name.ends_with(e))
        || name.starts_with("credentials.")
        || name.starts_with("secrets.")
}

const REDACTED: &str = "(removed)";

/// `text` without anything that looks like a secret. Applied to every line that is kept.
pub fn scrub(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut private_key = false;
    for (i, line) in text.split('\n').enumerate() {
        if i > 0 {
            out.push('\n');
        }
        if line.contains("-----BEGIN") && line.contains("PRIVATE KEY") {
            private_key = !line.contains("-----END");
            out.push_str(REDACTED);
            continue;
        }
        if private_key {
            private_key = !line.contains("-----END");
            continue;
        }
        let mut named = false;
        for (n, word) in line.split(' ').enumerate() {
            if n > 0 {
                out.push(' ');
            }
            out.push_str(&scrub_word(word, &mut named));
        }
    }
    out
}

/// `named`: the word before announced a secret (`token:`, `Bearer`).
fn scrub_word(word: &str, named: &mut bool) -> String {
    let was_named = std::mem::take(named);
    if word.is_empty() {
        *named = was_named;
        return String::new();
    }
    // user:password@host
    if let Some((scheme, rest)) = word.split_once("://")
        && let Some((login, host)) = rest.split_once('@')
        && login.contains(':')
        && !login.contains('/')
    {
        return format!("{scheme}://{REDACTED}@{host}");
    }
    let bare = word.trim_matches(|c: char| "\"'`,;()[]{}<>".contains(c));
    if let Some(at) = bare.find(['=', ':']) {
        let (name, value) = (&bare[..at], bare[at + 1..].trim_matches(['"', '\'']));
        if is_secret_name(name) {
            if value.is_empty() {
                *named = true;
                return word.to_owned();
            }
            if !value.starts_with(['$', '{', '<', '/']) {
                return format!("{name}{}{REDACTED}", &bare[at..=at]);
            }
        }
        if looks_secret(value) {
            return format!("{name}{}{REDACTED}", &bare[at..=at]);
        }
    }
    if looks_secret(bare) || (was_named && bare.len() >= 6 && !bare.starts_with(['$', '{', '<'])) {
        return REDACTED.into();
    }
    *named = bare.eq_ignore_ascii_case("bearer") || (was_named && matches!(bare, "=" | ":" | "is"));
    word.to_owned()
}

pub(crate) fn is_secret_name(name: &str) -> bool {
    let name = name.to_ascii_lowercase().replace(['-', '_', '.'], "");
    ["password", "passwd", "secret", "token", "apikey", "accesskey", "privatekey", "clientsecret", "credential"]
        .iter()
        .any(|s| name.ends_with(s))
}

pub(crate) fn looks_secret(word: &str) -> bool {
    const PREFIXES: &[&str] = &[
        "sk-",
        "sk_live_",
        "sk_test_",
        "rk_live_",
        "pk_live_",
        "ghp_",
        "gho_",
        "ghu_",
        "ghs_",
        "ghr_",
        "github_pat_",
        "glpat-",
        "xoxb-",
        "xoxp-",
        "xoxa-",
        "xapp-",
        "AKIA",
        "ASIA",
        "AIza",
        "ya29.",
        "npm_",
        "whsec_",
        "eyJhbGciOi",
    ];
    word.len() >= 16 && PREFIXES.iter().any(|p| word.starts_with(p))
}

/// One line, at most `max` characters, without secrets.
pub fn short(text: &str, max: usize) -> String {
    let flat = scrub(text).split_whitespace().collect::<Vec<_>>().join(" ");
    match flat.char_indices().nth(max) {
        Some((at, _)) => format!("{}…", flat[..at].trim_end()),
        None => flat,
    }
}

/// Names of standards, advisories and errors that are written like tickets.
const NOT_TICKETS: &[&str] = &[
    "UTF", "ISO", "SHA", "RFC", "CVE", "CWE", "GPT", "ES", "MD", "AES", "DSA", "ECMA", "HTTP", "ORA", "RUSTSEC",
    "COVID",
];

/// Tickets named in `text`: `#12` and `TFT-12`, in order, once each.
pub fn refs(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for word in text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '#' || c == '-')) {
        let word = word.trim_matches('-');
        let ticket = if let Some(at) = word.rfind('#') {
            let digits: String = word[at + 1..].chars().take_while(char::is_ascii_digit).collect();
            (!digits.is_empty() && digits.len() < 8 && digits.len() == word.len() - at - 1)
                .then(|| format!("#{digits}"))
        } else {
            word.split_once('-').and_then(|(key, number)| {
                let digits: String = number.chars().take_while(char::is_ascii_digit).collect();
                let key_ok = (2..=10).contains(&key.len())
                    && key.starts_with(|c: char| c.is_ascii_uppercase())
                    && key.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
                    && !NOT_TICKETS.contains(&key);
                (key_ok && !digits.is_empty() && digits.len() < 7 && digits.len() == number.len())
                    .then(|| format!("{key}-{digits}"))
            })
        };
        if let Some(ticket) = ticket
            && !out.contains(&ticket)
        {
            out.push(ticket);
        }
    }
    out
}

/// Tickets `text` says it closes ("Closes #12").
pub fn closes(text: &str) -> Vec<String> {
    let words: Vec<&str> = text.split_whitespace().collect();
    let mut out = Vec::new();
    for pair in words.windows(2) {
        let verb = pair[0].trim_end_matches(':').to_ascii_lowercase();
        if ["close", "closes", "closed", "fix", "fixes", "fixed", "resolve", "resolves", "resolved"]
            .contains(&verb.as_str())
        {
            out.extend(refs(pair[1]));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secrets_never_survive() {
        for (text, gone) in [
            ("API_TOKEN=abcd1234efgh in the env", "abcd1234efgh"),
            ("password: hunter2hunter2", "hunter2hunter2"),
            ("Authorization: Bearer abcdefghijkl", "abcdefghijkl"),
            ("use ghp_0123456789abcdefghij please", "ghp_"),
            ("postgres://me:pw123@db/app", "pw123"),
            ("-----BEGIN RSA PRIVATE KEY-----\nMIIEabc\n-----END RSA PRIVATE KEY-----\nafter", "MIIE"),
        ] {
            let clean = scrub(text);
            assert!(!clean.contains(gone), "{clean}");
        }
        assert_eq!(scrub("Fix the token refresh: retry once"), "Fix the token refresh: retry once");
        assert_eq!(scrub("password: ${DB_PASSWORD}"), "password: ${DB_PASSWORD}");
        assert!(scrub("a\n-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\nb").ends_with("\nb"));
    }

    #[test]
    fn secret_files_are_not_read() {
        for path in [".env", "app/.env.production", "deploy/server.pem", "credentials.json", "home/id_rsa"] {
            assert!(is_secret_file(path), "{path}");
        }
        for path in [".env.example", "src/token.ts", "docs/keys.md"] {
            assert!(!is_secret_file(path), "{path}");
        }
    }

    #[test]
    fn tickets_are_found_in_text() {
        assert_eq!(refs("Merge pull request #27 (TFT-12), UTF-8, #27"), ["#27", "TFT-12"]);
        assert_eq!(refs("owner/repo#9 and colour #0a7f"), ["#9"]);
        assert_eq!(closes("Table plan. Fixes #27, see #30"), ["#27"]);
    }

    #[test]
    fn names_of_standards_and_advisories_are_no_tickets() {
        // Each has the shape of a ticket: a key, one dash and a number.
        let names = [
            "UTF-8",
            "ISO-8601",
            "SHA-256",
            "RFC-9110",
            "CVE-2024",
            "CWE-79",
            "GPT-5",
            "ES-2022",
            "MD-5",
            "AES-256",
            "DSA-5678",
            "ECMA-262",
            "HTTP-404",
            "ORA-12154",
            "RUSTSEC-2024",
            "COVID-19",
        ];
        for name in names {
            assert_eq!(refs(&format!("Mend {name} for ORD-123")), ["ORD-123"], "{name}");
        }
        let keys: Vec<&str> = names.iter().filter_map(|name| Some(name.split_once('-')?.0)).collect();
        assert_eq!(keys, NOT_TICKETS, "each has its example");
    }
}
