use super::files::{Edit, edits, path_of, render, unreadable};
use super::merge::{Words, merge};
use super::*;
use crate::model::HOME;
use crate::repositories::tests::payments;
use crate::state::State;
use std::collections::HashMap;

pub(crate) fn place(path: &str, line: u32, commit: &str) -> CodePlace {
    CodePlace { path: path.into(), line, commit: commit.into(), digest: "0123456789abcdef".into() }
}

/// A connection with a line at the end that uses it.
pub(crate) fn link(from: &str, to: &str, name: &str) -> RepositoryLink {
    RepositoryLink {
        id: String::new(),
        from: from.into(),
        to: Some(to.into()),
        kind: ConnectionKind::Endpoint,
        name: name.into(),
        mark: LinkMark::None,
        uses: Some(place("src/Client.cs", 41, "")),
        gives: None,
        by: KnownBy::Rules,
        steps: vec!["Both ends have the same name.".into()],
        unused: false,
    }
}

pub(crate) fn neighbour(name: &str) -> Neighbour {
    Neighbour {
        id: name.into(),
        name: name.into(),
        remote: Some(format!("https://git.example.com/acme/{name}")),
        access: true,
        why: Some("Called in 1 place".into()),
    }
}

pub(crate) fn reading(repository: &str, commit: &str) -> Reading {
    Reading {
        repository: repository.into(),
        commit: commit.into(),
        what: None,
        owner: None,
        built_with: vec![],
        provides: vec![],
        uses: vec![],
        places: vec![],
        cost_usd: 0.0,
        trouble: None,
    }
}

fn entry(id: &str) -> NetworkRepository {
    NetworkRepository {
        id: id.into(),
        name: if id == HOME { "orders".into() } else { id.into() },
        remote: Some(format!("https://git.example.com/acme/{id}")),
        home: id == HOME,
        depth: Depth::Full,
        state: ReadState::NotRead,
        what: None,
        what_by: KnownBy::Rules,
        owner: None,
        owner_by: KnownBy::Rules,
        built_with: vec![],
        provides: vec![],
        places: vec![],
        good: vec![],
        commit: None,
        read_ms: None,
        trouble: None,
        why: None,
    }
}

fn network(ids: &[&str]) -> Network {
    Network {
        repositories: ids.iter().map(|id| entry(id)).collect(),
        connections: vec![],
        changes: vec![],
        run: None,
        estimate: None,
        unreadable: vec![],
    }
}

fn provided(name: &str) -> Provided {
    Provided { kind: ConnectionKind::Endpoint, name: name.into(), at: Some(place("src/Api.cs", 9, "")) }
}

fn owned(name: &str, by: KnownBy) -> Option<(Owner, KnownBy)> {
    Some((Owner { name: name.into(), person: false, why: None }, by))
}

/// The network with the notes about it, read one after the other.
#[derive(Clone)]
struct Known {
    network: Network,
    words: Words,
    now: f64,
}

impl Known {
    fn new(ids: &[&str]) -> Self {
        Self { network: network(ids), words: Words::default(), now: 1e12 }
    }

    fn read(&mut self, reading: &Reading, links: Vec<RepositoryLink>) -> Vec<String> {
        self.now += 1000.0;
        let news = merge(&mut self.network, &mut self.words, reading, links, self.now);
        news.into_iter().map(|c| c.text).collect()
    }

    fn of(&self, id: &str) -> &NetworkRepository {
        self.network.repositories.iter().find(|r| r.id == id).unwrap()
    }

    fn asked(&self) -> Vec<&str> {
        self.network.changes.iter().filter(|c| c.conflict).map(|c| c.text.as_str()).collect()
    }
}

#[test]
fn what_was_read_first_is_no_news_and_what_changes_is() {
    let mut k = Known::new(&[HOME, "payments", "notify"]);
    let uses = |name: &str| link(HOME, "payments", name);
    assert!(k.read(&reading(HOME, "h1"), vec![uses("GET /refunds")]).is_empty());
    let news = k.read(&reading(HOME, "h2"), vec![uses("POST /refunds")]);
    assert_eq!(
        news,
        ["`orders` uses `POST /refunds` of `payments` now", "`orders` no longer uses `GET /refunds` of `payments`"]
    );
    assert_eq!(k.network.connections[0].id, "home>payments:endpoint:post-refunds");
    assert!(k.read(&reading(HOME, "h2"), vec![uses("POST /refunds")]).is_empty(), "nothing twice");
}

#[test]
fn what_is_gone_says_whether_anybody_used_it() {
    let mut k = Known::new(&[HOME, "payments"]);
    let used = || vec![link(HOME, "payments", "GET /refunds/{id}")];
    k.read(&reading(HOME, "h1"), used());
    let gives = |names: &[&str], commit: &str| Reading {
        provides: names.iter().map(|n| provided(n)).collect(),
        ..reading("payments", commit)
    };
    k.read(&gives(&["GET /refunds/{id}", "GET /old"], "p1"), used());
    assert!(k.read(&gives(&["GET /refunds/{refund}", "GET /old"], "p2"), used()).is_empty(), "the same route");
    let news = k.read(&gives(&[], "p3"), used());
    assert_eq!(
        news,
        [
            "`payments` no longer has `GET /refunds/{refund}`. `orders` still uses it",
            "`payments` no longer has `GET /old`. Nothing here used it",
        ]
    );
    k.read(&gives(&["GET /a", "GET /b", "GET /c", "GET /d", "GET /e", "GET /f"], "p4"), used());
    let news = k.read(&gives(&[], "p5"), used());
    assert_eq!(news, ["`payments` no longer has 6 things it provided. Nothing here used them"]);
}

#[test]
fn what_could_not_be_read_takes_nothing_away() {
    let mut k = Known::new(&[HOME, "payments"]);
    k.read(&reading(HOME, "h1"), vec![link(HOME, "payments", "GET /refunds")]);
    let failed = Reading { trouble: Some("The sign-in has expired".into()), ..reading(HOME, "") };
    assert!(k.read(&failed, vec![]).is_empty());
    assert_eq!((k.of(HOME).state, k.of(HOME).commit.as_deref()), (ReadState::Failed, Some("h1")));
    assert_eq!(k.network.connections.len(), 1);
}

#[test]
fn a_reading_in_part_takes_nothing_away() {
    let mut k = Known::new(&[HOME, "payments"]);
    let both =
        || vec![RepositoryLink { gives: Some(place("src/Api.cs", 9, "")), ..link(HOME, "payments", "GET /refunds") }];
    let nobody = || vec![RepositoryLink { to: None, ..link(HOME, "payments", "GET /refunds") }];
    let gives = |names: &[&str], commit: &str| Reading {
        provides: names.iter().map(|n| provided(n)).collect(),
        ..reading("payments", commit)
    };
    let in_part = |r: Reading| Reading { trouble: Some("Only a part of it was read.".into()), ..r };
    let names = |k: &Known| k.of("payments").provides.iter().map(|p| p.name.clone()).collect::<Vec<_>>();
    k.read(&reading(HOME, "h1"), both());
    k.read(&gives(&["GET /refunds", "GET /old"], "p1"), both());

    // The end that was not seen this time is still known.
    assert!(k.read(&in_part(gives(&["GET /new"], "p2")), nobody()).is_empty());
    assert_eq!(names(&k), ["GET /new", "GET /old", "GET /refunds"]);
    let known = &k.network.connections[0];
    assert_eq!((known.to.as_deref(), known.mark), (Some("payments"), LinkMark::Both));
    // Neither does what uses it go away, nor when another one is read after it.
    assert!(k.read(&in_part(reading(HOME, "h2")), vec![]).is_empty());
    assert!(k.read(&in_part(gives(&["GET /new"], "p2")), vec![]).is_empty());
    assert_eq!(k.network.connections.len(), 1);

    // Read as a whole again, what is gone is told.
    let news = k.read(&gives(&["GET /new"], "p3"), vec![]);
    assert_eq!(
        news,
        [
            "`payments` no longer has `GET /refunds`. `orders` still uses it",
            "`payments` no longer has `GET /old`. Nothing here used it",
        ]
    );
    assert_eq!(k.read(&reading(HOME, "h3"), vec![]), ["`orders` no longer uses `GET /refunds` of `payments`"]);
    assert!(k.network.connections.is_empty());
}

#[test]
fn an_agent_describes_better_than_rules_and_rules_know_the_owner_better() {
    let mut k = Known::new(&[HOME]);
    let said = |what: &str, owner: &str, by: KnownBy, commit: &str| Reading {
        what: Some((what.into(), by)),
        owner: owned(owner, by),
        ..reading(HOME, commit)
    };
    k.read(&said("From the readme", "Team Harbour", KnownBy::Rules, "h1"), vec![]);
    k.read(&said("Keeps the orders", "Somebody", KnownBy::Architect, "h2"), vec![]);
    k.read(&said("From the readme", "Team Harbour", KnownBy::Rules, "h3"), vec![]);
    let home = k.of(HOME);
    assert_eq!((home.what.as_deref(), home.what_by), (Some("Keeps the orders"), KnownBy::Architect));
    assert_eq!((home.owner.as_ref().unwrap().name.as_str(), home.owner_by), ("Team Harbour", KnownBy::Rules));
    let news = k.read(&said("", "Team Quay", KnownBy::Rules, "h4"), vec![]);
    assert_eq!(news, ["Team Quay owns `orders` now"]);
    // Nobody who reads may claim to be the person.
    k.read(&said("Mine", "Me", KnownBy::You, "h5"), vec![]);
    assert_eq!(k.of(HOME).what_by, KnownBy::Architect);
}

#[test]
fn the_persons_word_survives_ten_readings_and_is_asked_about_once() {
    let mut k = Known::new(&[HOME, "payments", "notify"]);
    k.read(&reading(HOME, "h0"), vec![link(HOME, "payments", "GET /refunds")]);
    let home = &mut k.network.repositories[0];
    (home.owner, home.owner_by) = (Some(Owner { name: "Ida Holm".into(), person: true, why: None }), KnownBy::You);
    (home.what, home.what_by) = (Some("Keeps the orders".into()), KnownBy::You);
    let mine = &mut k.network.connections[0];
    (mine.to, mine.by) = (Some("notify".into()), KnownBy::You);
    super::merge::finish(mine);
    for n in 1..=10 {
        let read = Reading {
            what: Some(("Something else".into(), KnownBy::Architect)),
            owner: owned("Team Harbour", KnownBy::Rules),
            ..reading(HOME, &format!("h{n}"))
        };
        k.read(&read, vec![link(HOME, "payments", "GET /refunds")]);
    }
    let home = k.of(HOME);
    assert_eq!((home.owner.as_ref().unwrap().name.as_str(), home.owner_by), ("Ida Holm", KnownBy::You));
    assert_eq!(home.what.as_deref(), Some("Keeps the orders"));
    assert_eq!(k.network.connections.len(), 1);
    assert_eq!(k.network.connections[0].to.as_deref(), Some("notify"));
    assert_eq!(
        k.asked(),
        [
            "You said Ida Holm owns `orders`. The code says Team Harbour now.",
            "You said `GET /refunds` belongs to `notify`. The code says `payments` now.",
        ]
    );
}

#[test]
fn one_name_of_two_repositories_is_two_connections() {
    let mut k = Known::new(&[HOME, "payments", "notify"]);
    let both = || vec![link(HOME, "payments", "GET /health"), link(HOME, "notify", "GET /health")];
    k.read(&reading(HOME, "h1"), both());
    assert_eq!(k.network.connections.len(), 2);
    assert!(k.read(&reading(HOME, "h2"), both()).is_empty());
    k.read(&reading(HOME, "h3"), vec![link(HOME, "notify", "GET /health")]);
    let to: Vec<_> = k.network.connections.iter().map(|l| l.to.as_deref()).collect();
    assert_eq!(to, [Some("notify")]);
}

#[test]
fn what_an_agent_found_stays_until_its_line_moves() {
    let mut k = Known::new(&[HOME, "payments"]);
    let mut found = link(HOME, "payments", "GET /refunds");
    (found.by, found.uses) = (KnownBy::Architect, Some(place("src/Client.cs", 41, "h1")));
    k.read(&reading(HOME, "h1"), vec![found]);
    k.read(&reading("payments", "p1"), vec![]);
    assert_eq!(k.network.connections.len(), 1, "the rules never saw it");
    k.read(&reading(HOME, "h2"), vec![]);
    assert!(k.network.connections.is_empty());
}

#[test]
fn the_order_of_reading_changes_nothing() {
    let ids = [HOME, "payments", "notify"];
    let all = || {
        vec![
            link(HOME, "payments", "GET /refunds"),
            link("payments", "notify", "GET /mail"),
            link("notify", HOME, "GET /orders"),
        ]
    };
    let in_order = |order: [usize; 3]| {
        let mut k = Known::new(&ids);
        for (n, at) in order.into_iter().enumerate() {
            // The rules join only what was read by then.
            let read: Vec<&str> = order[..=n].iter().map(|i| ids[*i]).collect();
            let links = all().into_iter().filter(|l| read.contains(&l.from.as_str())).collect();
            k.read(&Reading { provides: vec![provided("GET /x")], ..reading(ids[at], "c1") }, links);
        }
        k.network.repositories.iter_mut().for_each(|r| r.read_ms = None);
        k.network
    };
    let one = in_order([0, 1, 2]);
    assert_eq!(one.connections.len(), 3);
    for other in [[0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] {
        assert_eq!(in_order(other), one, "{other:?}");
    }
}

// ---------------------------------------------------------------------------------------------
// The files

const TOKEN: &str = concat!("gh", "p_", "Zk4Qw8Rt2Yp6Ns1Vb7Xc3Mf9Hd5Jg0LaTe");

fn state() -> State {
    let mut state = State::new("p", "orders", "web");
    state.repositories.push(payments(&state));
    let mut k = Known::new(&[HOME, "payments"]);
    let read = Reading {
        what: Some(("Takes payments".into(), KnownBy::Architect)),
        owner: owned("Team Harbour", KnownBy::Rules),
        provides: vec![provided("GET /refunds")],
        ..reading("payments", "p1")
    };
    k.read(&reading(HOME, "h1"), vec![link(HOME, "payments", "GET /refunds")]);
    k.read(&read, vec![link(HOME, "payments", "GET /refunds")]);
    (state.network, state.connections) = (k.network.repositories, k.network.connections);
    state
}

const PAYMENTS: &str = "repositories/payments.toml";
const CONNECTIONS: &str = "repositories/connections.toml";

fn file(state: &State, path: &str) -> String {
    render(state, &HashMap::new())[path].clone()
}

#[test]
fn nothing_is_written_while_home_is_alone() {
    let mut state = state();
    assert_eq!(render(&state, &HashMap::new()).len(), 4);
    state.repositories.clear();
    assert!(render(&state, &HashMap::new()).is_empty());
}

#[test]
fn no_file_holds_a_secret_or_credentials() {
    let mut state = state();
    let at = state.network.iter().position(|r| r.id == "payments").unwrap();
    let r = &mut state.network[at];
    r.remote = Some(format!("https://ida:{TOKEN}@git.example.com/acme/payments"));
    r.what = Some(format!("Signs in with {TOKEN}"));
    r.good.push(GoodToKnow {
        id: "g1".into(),
        text: format!("token: {TOKEN}"),
        by: "You".into(),
        task: None,
        at_ms: 1.0,
    });
    state.connections[0].name = format!("GET /x {TOKEN}");
    for (path, text) in render(&state, &HashMap::new()) {
        assert!(!text.contains(TOKEN) && !text.contains("ida:"), "{path}: {text}");
    }
}

#[test]
fn places_are_written_as_an_editor_counts_and_without_the_line_itself() {
    let text = file(&state(), CONNECTIONS);
    assert!(text.contains("src/Client.cs:42"), "{text}");
}

#[test]
fn an_id_never_takes_the_place_of_a_list() {
    assert_eq!(path_of("index"), "repositories/index_.toml");
    assert_eq!(path_of("payments"), PAYMENTS);
}

#[test]
fn what_is_theirs_to_say_is_taken_in() {
    let state = state();
    assert_eq!(edits(&state, PAYMENTS, &file(&state, PAYMENTS)), Ok(vec![]), "nothing was changed");
    let text = file(&state, PAYMENTS).replace("Takes payments", "Pays back").replace("Team Harbour", "Ida Holm");
    let id = || "payments".to_owned();
    assert_eq!(
        edits(&state, PAYMENTS, &text),
        Ok(vec![
            Edit::What { repository: id(), what: "Pays back".into() },
            Edit::Owner { repository: id(), name: "Ida Holm".into() },
        ])
    );
    let text = file(&state, CONNECTIONS);
    let start = text.find("[[connection]]").unwrap();
    let connection = state.connections[0].id.clone();
    assert_eq!(edits(&state, CONNECTIONS, &text[..start]), Ok(vec![Edit::NotConnected { connection }]));
}

#[test]
fn a_file_that_says_more_is_left_alone_and_named() {
    let state = state();
    let ours = file(&state, PAYMENTS);
    for theirs in [
        ours.replace("format = 1", "format = 1\ncolour = \"red\""),
        ours.replace("format = 1", "format = 9"),
        ours.replace("commit = \"p1\"", "commit = \"p2\""),
        ours.replace("# State ", "# State 0"),
        "not toml at all".into(),
    ] {
        assert!(edits(&state, PAYMENTS, &theirs).is_err(), "{theirs}");
        let dir = tempfile::tempdir().unwrap();
        let at = dir.path().join(".openidea/factory").join(PAYMENTS);
        std::fs::create_dir_all(at.parent().unwrap()).unwrap();
        std::fs::write(&at, &theirs).unwrap();
        assert_eq!(unreadable(dir.path(), &state, &HashMap::new()), [format!(".openidea/factory/{PAYMENTS}")]);
        std::fs::write(&at, &ours).unwrap();
        assert!(unreadable(dir.path(), &state, &HashMap::new()).is_empty());
    }
}
