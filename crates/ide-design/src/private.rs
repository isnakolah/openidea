//! What must not be in a public repository: it names a person, an employer, a client or a machine.
//!
//! The patterns are here. Words only the owner knows are in a file outside the repository. A finding
//! says where and what kind, never the value: the check's output is public too.

use ide_core::{IdeError, IdeResult};
use regex::{Captures, Regex};
use std::path::Path;
use std::sync::LazyLock;

/// Names the file of private words, one per line, `#` before a remark.
pub const LIST: &str = "OPENIDEA_PRIVATE_WORDS";

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    Mail,
    Guid,
    Home,
    Network,
    Organisation,
    Ticket,
    Word,
}

impl Kind {
    pub fn text(self) -> &'static str {
        match self {
            Self::Mail => "a mail address that is not at example.com or another domain for examples",
            Self::Guid => "a GUID that does not begin with a0000000- or 00000000-",
            Self::Home => "somebody's home folder",
            Self::Network => "an address of a private network",
            Self::Organisation => "an organisation that is not among the book's samples",
            Self::Ticket => "a ticket whose prefix is not among the book's samples",
            Self::Word => "a word of the private list",
        }
    }
}

/// The words of the private list; `None` when no list is named.
pub fn listed() -> IdeResult<Option<Vec<String>>> {
    match std::env::var_os(LIST).filter(|path| !path.is_empty()) {
        Some(path) => words(Path::new(&path)).map(Some),
        None => Ok(None),
    }
}

/// The words in such a file.
pub fn words(path: &Path) -> IdeResult<Vec<String>> {
    // The message leaves the path out: it may name the person.
    let text = std::fs::read_to_string(path)
        .map_err(|e| IdeError::invalid(format!("The private list named by {LIST} can't be read: {e}")))?;
    let lines = text.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#'));
    Ok(lines.map(Into::into).collect())
}

fn regex(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a fixed pattern")
}

static MAIL: LazyLock<Regex> =
    LazyLock::new(|| regex(r"(?i)([a-z0-9._%+-]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.([a-z]{2,}))"));
static GUID: LazyLock<Regex> =
    LazyLock::new(|| regex(r"(?i)\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b"));
static HOME: LazyLock<Regex> =
    LazyLock::new(|| regex(r#"(?:/Users/|/home/|(?i:[a-z]:[\\/]+users[\\/]+))([^/\\\s"'<>&:;,)]+)"#));
static NETWORK: LazyLock<Regex> = LazyLock::new(|| {
    regex(r"(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})")
});
static ORGANISATION: LazyLock<Regex> = LazyLock::new(|| {
    regex(
        r"(?i)(?:dev\.azure\.com/|ssh\.dev\.azure\.com:v3/|github\.com[/:])([\w.-]+)|([\w-]+)\.(?:visualstudio\.com|atlassian\.net)",
    )
});
static TICKET: LazyLock<Regex> = LazyLock::new(|| regex(r"([A-Z][A-Z0-9]{1,9})-(\d{1,6})"));
/// Outlines of icons are full of numbers that look like addresses.
static OUTLINE: LazyLock<Regex> = LazyLock::new(|| regex(r#"\s(?:d|points|transform|viewBox)="[^"]*""#));

/// Files at `2x` and the like are no mail addresses.
const ENDINGS: [&str; 10] = ["png", "jpg", "jpeg", "webp", "gif", "svg", "css", "js", "ts", "html"];
/// Made-up names every project may use: prefixes of tickets, organisations and hosts. A book adds its own
/// in `book.json`, `samples`.
const SAMPLES: [&str; 4] = ["ORD", "Acme", "Contoso", "Orders"];
/// Domains kept for examples and tests (RFC 2606, RFC 6761), with everything under them. Nobody can own
/// one. `127.0.0.1` is no private network either: it is the same machine for everyone.
const SAMPLE_HOSTS: [&str; 7] =
    ["example.com", "example.org", "example.net", "test", "example", "invalid", "localhost"];
/// What Azure DevOps is called in every tenant.
const PUBLIC_GUID: &str = "499b84ac-1321-427f-aa17-267ca6975798";
/// Made-up GUIDs begin like this; no real one does.
const SAMPLE_GUIDS: [&str; 2] = ["a0000000-", "00000000-"];
/// Licences, written like a ticket when a version of one or two digits follows.
const LICENCES: [&str; 6] = ["AGPL", "BSD", "CC", "GPL", "LGPL", "MPL"];
/// Names of norms and models, written like a ticket.
const NORMS: [&str; 19] = [
    "AES", "CP", "CVE", "CWE", "ECMA", "GPT", "HTTP", "IEC", "IEEE", "ISO", "JEP", "JSR", "PEP", "RFC", "RSA", "SHA",
    "TLS", "UTF", "WCAG",
];
/// Hosts of the vendor itself.
const VENDOR: [&str; 2] = ["code", "marketplace"];

/// What is private in `text`, with its line counted from 1. `samples` are the book's own and are accepted
/// beside the built-in ones: a ticket's prefix, an organisation or host, or any other word.
pub fn scan(text: &str, samples: &[String], words: &[String]) -> Vec<(u32, Kind)> {
    let mut found: Vec<(u32, Kind)> =
        values(text, samples, words).into_iter().map(|(line, kind, _)| (line, kind)).collect();
    found.dedup();
    found
}

/// As [`scan`], with all of each as it is written in `text`: the whole address, the whole ticket. Nobody is
/// shown it and it is in no message: it is for the host, to take it out of a text, or to accept the part of
/// it that is a sample.
pub fn values(text: &str, samples: &[String], words: &[String]) -> Vec<(u32, Kind, String)> {
    // The owner says in the book that this word is made up.
    let is_sample = |word: &str| samples.iter().any(|s| s.trim().to_lowercase() == word.to_lowercase());
    let words = words.iter().map(|w| w.trim()).filter(|w| !w.is_empty() && !is_sample(w));
    let words: Vec<Regex> = words.map(|w| regex(&format!("(?i){}", regex::escape(w)))).collect();
    let mut found = Vec::new();
    for (i, line) in text.lines().enumerate() {
        let at = i as u32 + 1;
        let line = line.replace("&amp;", "&");
        let plain = OUTLINE.replace_all(&line, " ");
        found.extend(patterns(&plain, samples).into_iter().map(|(kind, value)| (at, kind, value)));
        for word in &words {
            let there = word.find_iter(&line).filter(|m| alone(&line, m.start(), m.len(), &[]));
            found.extend(there.map(|m| (at, Kind::Word, m.as_str().to_owned())));
        }
    }
    found.sort_unstable();
    found.dedup();
    found
}

/// Whether what is found stands by itself, not inside a longer word or beside one of `also`.
fn alone(text: &str, at: usize, length: usize, also: &[char]) -> bool {
    let free = |c: Option<char>| c.is_none_or(|c| !c.is_alphanumeric() && !also.contains(&c));
    free(text[..at].chars().next_back()) && free(text[at + length..].chars().next())
}

fn is_sample_host(host: &str) -> bool {
    SAMPLE_HOSTS.iter().any(|s| host.strip_suffix(s).is_some_and(|before| before.is_empty() || before.ends_with('.')))
}

fn patterns(line: &str, samples: &[String]) -> Vec<(Kind, String)> {
    let sample = |text: &str| {
        let built_in = SAMPLES.iter().copied();
        built_in.chain(samples.iter().map(String::as_str)).any(|s| s.eq_ignore_ascii_case(text))
    };
    let group = |c: &Captures<'_>, n: usize| c.get(n).map(|m| m.as_str().to_owned()).unwrap_or_default();
    let mut found = Vec::new();
    for c in MAIL.captures_iter(line) {
        let (user, host, ending) = (group(&c, 1), group(&c, 2).to_ascii_lowercase(), group(&c, 3).to_ascii_lowercase());
        if !is_sample_host(&host) && !sample(&host) && user != "git" && !ENDINGS.contains(&ending.as_str()) {
            found.push((Kind::Mail, group(&c, 0)));
        }
    }
    for m in GUID.find_iter(line) {
        let guid = m.as_str().to_ascii_lowercase();
        if !SAMPLE_GUIDS.iter().any(|s| guid.starts_with(s)) && guid != PUBLIC_GUID && !sample(&guid) {
            found.push((Kind::Guid, m.as_str().to_owned()));
        }
    }
    for c in HOME.captures_iter(line) {
        let at = c.get(0).map_or(0, |m| m.start());
        // `example.com/home/start` is a web address.
        let web = line[..at].chars().next_back().is_some_and(char::is_alphanumeric);
        let user = group(&c, 1);
        if !web && !sample(&user) {
            found.push((Kind::Home, group(&c, 0)));
        }
    }
    for m in NETWORK.find_iter(line) {
        if alone(line, m.start(), m.len(), &['.']) && !sample(m.as_str()) {
            found.push((Kind::Network, m.as_str().to_owned()));
        }
    }
    for c in ORGANISATION.captures_iter(line) {
        let host = c.get(1).is_none();
        let name = group(&c, if host { 2 } else { 1 });
        let name = name.trim_end_matches('.');
        // A host is often a sample with more behind it, `acme-dev`.
        let made_up = sample(name) || host && name.split(['-', '_']).any(sample);
        if !made_up && !VENDOR.contains(&name.to_ascii_lowercase().as_str()) {
            found.push((Kind::Organisation, group(&c, 0)));
        }
    }
    for c in TICKET.captures_iter(line) {
        let Some(whole) = c.get(0) else { continue };
        let prefix = group(&c, 1);
        let before = line[..whole.start()].chars().next_back();
        let after = line[whole.end()..].chars().next();
        // `U+FB01-02` is a range of letters and `x-AB-1` the end of something longer.
        let part = before.is_some_and(|c| c.is_alphanumeric() || "_+#-".contains(c))
            || after.is_some_and(|c| c.is_alphanumeric() || c == '_');
        let licence = LICENCES.contains(&prefix.as_str()) && group(&c, 2).len() <= 2;
        if !part && !licence && !sample(&prefix) && !NORMS.contains(&prefix.as_str()) {
            found.push((Kind::Ticket, whole.as_str().to_owned()));
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kinds(text: &str) -> Vec<Kind> {
        let samples = ["ORD".to_owned(), "Acme".to_owned(), "noor".to_owned()];
        scan(text, &samples, &["Globex Trading".to_owned(), "zed".to_owned()]).into_iter().map(|(_, k)| k).collect()
    }

    // The values that must be found are put together here, so this file has none of them.
    #[test]
    fn private_things_are_found() {
        let guid = ["12345678", "1234", "1234", "1234", "123456789012"].join("-");
        for (text, kind) in [
            (format!("write to ida{}initech.dev", '@'), Kind::Mail),
            (guid, Kind::Guid),
            (["", "Users", "someone", "dev"].join("/"), Kind::Home),
            (["", "home", "someone"].join("/"), Kind::Home),
            (["C:", "Users", "someone"].join("\\"), Kind::Home),
            ([10, 1, 2, 3].map(|n| n.to_string()).join("."), Kind::Network),
            ([192, 168, 0, 7].map(|n| n.to_string()).join("."), Kind::Network),
            ([172, 20, 0, 7].map(|n| n.to_string()).join("."), Kind::Network),
            (format!("https://dev.azure.com/{}/x", "initech"), Kind::Organisation),
            (format!("https://{}.atlassian.net", "initech"), Kind::Organisation),
            (format!("git@github.com:{}/x", "initech"), Kind::Organisation),
            (format!("see {}-42.", "ABC"), Kind::Ticket),
            ("At GLOBEX trading, today".into(), Kind::Word),
        ] {
            assert_eq!(kinds(&text), [kind], "{text}");
        }
    }

    #[test]
    fn samples_and_look_alikes_are_not() {
        for text in [
            "noor@example.com, ida@mail.example.com",
            "a0000000-0000-4000-8000-000000000001",
            "https://dev.azure.com/Acme/Orders and https://github.com/acme/shop",
            "ORD-123 and ord-9",
            "UTF-8, SHA-256, WCAG-2",
            "/Users/noor/orders",
            "https://example.com/home/start",
            "logo@2x.png",
            "version 10.0.100 and 110.1.2.3",
            "<path d=\"M1 10.5.5.5\"></path>",
            "unicode-range: U+FB01-02",
            "class=\"new__fromTicket\" x-AB-1",
            "organized",
        ] {
            assert!(kinds(text).is_empty(), "{text}: {:?}", kinds(text));
        }
    }

    #[test]
    fn the_built_in_samples_pass_without_a_list() {
        for text in [
            "ORD-123 of Acme, Contoso and Orders",
            "https://dev.azure.com/contoso/Orders and https://github.com/acme/orders",
            "https://acme-dev.visualstudio.com and https://contoso.atlassian.net",
            "noor@example.com, ida@mail.example.org, https://build.example.org/x",
            "a0000000-0000-4000-8000-000000000017",
            "00000000-0000-0000-0000-000000000000",
            "499b84ac-1321-427f-aa17-267ca6975798 and 499B84AC-1321-427F-AA17-267CA6975798",
            "GPL-3, GPL-3.0-only, LGPL-2, AGPL-3, MPL-2.0, BSD-3-Clause, CC-4, CC-BY-4",
            "UTF-8, ISO-8601, SHA-256, RFC-2606, HTTP-2",
        ] {
            assert_eq!(scan(text, &[], &[]), [], "{text}");
        }
    }

    #[test]
    fn domains_for_examples_and_tests_pass() {
        for host in [
            "example.com",
            "example.org",
            "example.net",
            "mail.example.net",
            "example.test",
            "shop.orders.test",
            "orders.example",
            "orders.invalid",
            "orders.localhost",
            "ORDERS.TEST",
        ] {
            let text = format!("noor@{host} https://{host}/orders http://{host}:8080");
            assert_eq!(scan(&text, &[], &[]), [], "{text}");
        }
        for text in ["http://localhost:5173/orders", "http://127.0.0.1:5173", "127.0.0.1", "noor@localhost"] {
            assert_eq!(scan(text, &[], &[]), [], "{text}");
        }
    }

    #[test]
    fn a_guid_that_begins_with_zeros_is_made_up() {
        for text in ["00000000-0000-0000-0000-00000000000a", "00000000-1234-4abc-8def-1234567890AB"] {
            assert_eq!(scan(text, &[], &[]), [], "{text}");
        }
    }

    #[test]
    fn what_only_looks_like_a_sample_still_stops() {
        for (text, kind) in [
            (format!("noor{}notexample.com", '@'), Kind::Mail),
            (format!("noor{}example.com.initech.dev", '@'), Kind::Mail),
            (format!("noor{}latest", "@initech."), Kind::Mail),
            (format!("noor{}", "@test.initech.dev"), Kind::Mail),
            (format!("http://{}:8080", [10, 0, 0, 1].map(|n| n.to_string()).join(".")), Kind::Network),
            (["00000001", "0000", "4000", "8000", "00000000000a"].join("-"), Kind::Guid),
            (["499b84ac", "1321", "427f", "aa17", "267ca6975799"].join("-"), Kind::Guid),
            (format!("https://{}.visualstudio.com", "initech-dev"), Kind::Organisation),
            (format!("https://github.com/{}/orders", "acme-initech"), Kind::Organisation),
            (format!("{}-4711", "GPL"), Kind::Ticket),
            (format!("{}-7", "ORDX"), Kind::Ticket),
        ] {
            assert_eq!(scan(&text, &[], &[]), [(1, kind)], "{text}");
        }
    }

    #[test]
    fn the_book_adds_its_own_samples() {
        let text = "initechshared and https://initechshared.visualstudio.com, SHOP-7";
        let words = ["initechshared".to_owned()];
        assert_eq!(scan(text, &[], &words), [(1, Kind::Organisation), (1, Kind::Ticket), (1, Kind::Word)]);
        let samples = ["InitechShared".to_owned(), "SHOP".to_owned()];
        assert_eq!(scan(text, &samples, &words), []);
    }

    #[test]
    fn a_value_is_all_of_it_as_it_was_written() {
        let mail = format!("Ida.Holm{}Initech.dev", '@');
        let guid = ["1234ABCD", "1234", "1234", "1234", "123456789012"].join("-");
        let home = ["", "Users", "Someone"].join("/");
        let network = [10, 1, 2, 3].map(|n| n.to_string()).join(".");
        let (project, site) = (format!("dev.azure.com/{}", "Initech"), format!("{}.atlassian.net", "Initech"));
        let ticket = format!("{}-42", "ABC");
        let words = ["globex trading".to_owned()];
        // The text, what is found in it, and the sample that lets it in.
        for (text, value, sample) in [
            (format!("write to {mail}, please"), mail.as_str(), "initech.dev"),
            (format!("id {guid}"), guid.as_str(), guid.as_str()),
            (format!("in {home}/dev"), home.as_str(), "Someone"),
            (format!("http://{network}:80"), network.as_str(), network.as_str()),
            (format!("https://{project}/x"), project.as_str(), "Initech"),
            (format!("https://{site}/x"), site.as_str(), "initech"),
            (format!("see {ticket}."), ticket.as_str(), "ABC"),
            ("At Globex Trading, today".into(), "Globex Trading", "globex trading"),
        ] {
            let found = values(&text, &[], &words);
            assert_eq!(
                found.iter().map(|(line, _, v)| (*line, v.as_str())).collect::<Vec<_>>(),
                [(1, value)],
                "{text}"
            );
            assert_eq!(scan(&text.replace(value, "…"), &[], &words), [], "{text}");
            assert_eq!(scan(&text, &[sample.to_owned()], &words), [], "{text}");
        }
        let two = format!("{ticket}\n{ticket} and {}-7", "ABC");
        assert_eq!(values(&two, &[], &[]).len(), 3);
        assert_eq!(scan(&two, &[], &[]), [(1, Kind::Ticket), (2, Kind::Ticket)]);
    }

    #[test]
    fn a_finding_has_its_line_once() {
        let text = format!("one\n{0}-1 {0}-2\nthree", "ABC");
        assert_eq!(scan(&text, &[], &[]), [(2, Kind::Ticket)]);
    }

    #[test]
    fn the_list_is_read_without_its_remarks() {
        let file = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(file.path(), "# clients\nGlobex\n\n  Initech \n").unwrap();
        assert_eq!(words(file.path()).unwrap(), ["Globex", "Initech"]);
        assert!(!words(Path::new("no-such-list")).unwrap_err().message.contains("no-such-list"));
    }
}
