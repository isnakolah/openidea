//! Moves Jira tickets because the person told the Lead to ([`ide_factory::engine::on_word`]), the way
//! their own click in the window does: `ide_jira::api::transition` asks the ticket's workflow. Nothing is
//! asked of Jira before the record holds the person's own message, and each move can be undone.

use super::{mirror, review};
use crate::Host;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use ide_factory::engine::on_word;
use ide_factory::{AskedFor, Factory, FactoryAction, State, TicketStep, policy};
use ide_jira::{JiraClient, api, normalize_issue_key};
use ide_workspace::workflow::Workflow;
use serde::Deserialize;
use std::path::Path;
use std::sync::Arc;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MoveTickets {
    /// How the board's other actions are told apart; read already.
    #[serde(rename = "type")]
    _type: String,
    pub tickets: Vec<String>,
    /// A status, in Jira's own word.
    pub to: String,
    /// The person's message that asks for it.
    pub message: String,
}

/// The project's Jira, for the Lead's order or its undo.
pub struct Site {
    pub client: JiraClient,
    pub workflow: Option<Workflow>,
}

impl Site {
    pub async fn of(host: &Host, root: &Path) -> IdeResult<Self> {
        let (client, workflow) = review::jira(host, root).await?;
        Ok(Self { client, workflow })
    }
}

/// The keys to move, once each. The person's message is looked at first.
fn meant(state: &State, lead: &str, a: &MoveTickets, now: f64) -> IdeResult<(AskedFor, Vec<Result<String, String>>)> {
    let asked = on_word::order(state, lead, &a.message, now)?;
    if a.tickets.is_empty() || a.to.trim().is_empty() {
        return Err(IdeError::invalid("Name the tickets and the status they go to."));
    }
    let mut keys: Vec<Result<String, String>> = Vec::new();
    for ticket in &a.tickets {
        let key = normalize_issue_key(ticket).map_err(|e| e.message).and_then(|key| {
            let known = on_word::is_meant(state, &asked, &key);
            let unknown = || format!("{key} is not on the board and the person did not name it");
            if known { Ok(key) } else { Err(unknown()) }
        });
        if !keys.contains(&key) {
            keys.push(key);
        }
    }
    Ok((asked, keys))
}

/// Moves each ticket that can be moved and says of every one how it went.
pub async fn move_tickets(
    site: &Site,
    factory: &Factory,
    lead: &str,
    a: &MoveTickets,
    cancel: &CancellationToken,
) -> IdeResult<String> {
    let (asked, keys) = factory.read(|s| meant(s, lead, a, super::now_ms())).await??;
    let to = a.to.trim();
    let (mut moved, mut there, mut not) = (Vec::new(), Vec::new(), Vec::new());
    let mut out_of_reach = false;
    for key in keys {
        let key = match key {
            Ok(key) => key,
            Err(why) => {
                not.push(why);
                continue;
            }
        };
        if out_of_reach {
            not.push(format!("{key} was not tried"));
            continue;
        }
        match move_one(site, factory, lead, &asked, &key, to, cancel).await {
            Ok(Some(step)) => moved.push(format!("{key} from {} to {}", step.from, step.to)),
            Ok(None) => there.push(key),
            Err(e) => {
                out_of_reach = matches!(e.kind, ErrorKind::Io | ErrorKind::TimedOut | ErrorKind::Cancelled);
                let about = if e.message.contains(&key) { String::new() } else { format!("{key}: ") };
                not.push(format!("{about}{}", e.message.trim_end_matches('.')));
            }
        }
    }
    let said = |title: &str, list: &[String]| {
        if list.is_empty() { String::new() } else { format!("{title}: {}.\n", list.join("; ")) }
    };
    let not = said("Not moved", &not);
    if moved.is_empty() && there.is_empty() {
        return Err(IdeError::invalid(not.trim_end()));
    }
    Ok(format!(
        "{}{}{not}Tell the person how each of them went. They can undo each move.",
        said("Moved in Jira", &moved),
        said("In that status already", &there),
    ))
}

/// `None`: it was in that status already.
async fn move_one(
    site: &Site,
    factory: &Factory,
    lead: &str,
    asked: &AskedFor,
    key: &str,
    to: &str,
    cancel: &CancellationToken,
) -> IdeResult<Option<TicketStep>> {
    let from = api::status(&site.client, key, cancel).await?;
    let outcome = api::transition(&site.client, key, to, cancel).await?;
    if !outcome.moved {
        return Ok(None);
    }
    let shown = mirror::moved_ticket(key, &outcome, site.workflow.as_ref());
    let step = TicketStep { key: key.to_owned(), from: from.clone(), to: outcome.status.clone() };
    let (lead, asked) = (lead.to_owned(), asked.clone());
    factory
        .record(move |c| on_word::ticket_moved(c, &lead, &asked, &from, &shown))
        .await
        .map_err(|e| IdeError::new(e.kind, format!("{key} is moved in Jira, but not on the record: {}", e.message)))?;
    Ok(Some(step))
}

/// The move the person takes back with this action, if it is one of the Lead's in Jira.
pub async fn undoes(factory: &Factory, action: &FactoryAction) -> IdeResult<Option<TicketStep>> {
    let FactoryAction::UndoChange { change } = action else { return Ok(None) };
    factory.read(|s| on_word::move_to_undo(s, change)).await
}

/// Moves the ticket back in Jira. The record is taken back after it, with the action itself. A
/// ticket that went on since is left where it is.
pub async fn move_back(site: &Site, factory: &Factory, action: &FactoryAction, step: &TicketStep) -> IdeResult<()> {
    let action = action.clone();
    factory.read(move |s| policy::check(s, &ide_factory::Actor::Person, &action)).await??;
    let cancel = CancellationToken::new();
    let now = api::status(&site.client, &step.key, &cancel).await?;
    let is = |status: &str| now.eq_ignore_ascii_case(status);
    if !is(&step.to) && !is(&step.from) {
        return Err(IdeError::new(
            ErrorKind::OutOfSync,
            format!("{} is in {now} now, so it was not moved back to {}.", step.key, step.from),
        ));
    }
    let outcome = api::transition(&site.client, &step.key, &step.from, &cancel).await?;
    let shown = mirror::moved_ticket(&step.key, &outcome, site.workflow.as_ref());
    factory.record(move |c| ide_factory::engine::mirror::moved(c, &shown)).await
}

/// The person takes back a move of the Lead's: first in Jira, then on the record.
pub async fn undo(
    host: &Arc<Host>,
    root: &Path,
    factory: &Factory,
    action: &FactoryAction,
    step: &TicketStep,
) -> IdeResult<()> {
    move_back(&Site::of(host, root).await?, factory, action, step).await
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use ide_factory::engine::mirror::{MirroredTicket, sync};
    use ide_factory::{Actor, FactoryPaths, FactoryRequest, Mirror, MirrorKind, TaskState};
    use ide_jira::{Auth, JiraSite};
    use parking_lot::Mutex;
    use serde_json::{Value, json};
    use std::collections::BTreeMap;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// A Jira with one workflow: Testing goes to Done and back, Review only to Testing, and Blocked asks for a field.
    #[derive(Default)]
    struct Jira {
        tickets: BTreeMap<String, String>,
        writes: Vec<String>,
    }

    impl Jira {
        fn answer(&mut self, method: &str, path: &str, body: &str) -> (u16, Value) {
            let path = path.split('?').next().unwrap().trim_start_matches("/rest/api/2/issue/");
            let (key, rest) = path.split_once('/').unwrap_or((path, ""));
            let Some(status) = self.tickets.get(key).cloned() else {
                return (404, json!({ "errorMessages": ["Issue does not exist"], "errors": {} }));
            };
            let to = |id: &str, name: &str, category: &str| {
                json!({ "id": id, "name": format!("Move to {name}"),
                        "to": { "id": id, "name": name, "statusCategory": { "key": category, "name": category } } })
            };
            let moves = match status.as_str() {
                "Testing" | "Blocked" => vec![to("31", "Done", "done")],
                "Review" | "Done" => vec![to("21", "Testing", "indeterminate")],
                _ => vec![],
            };
            match (method, rest) {
                ("GET", "") => (200, json!({ "key": key, "fields": { "status": { "name": status } } })),
                ("GET", "transitions") => (200, json!({ "transitions": moves })),
                ("POST", "transitions") if status == "Blocked" => {
                    (400, json!({ "errorMessages": [], "errors": { "resolution": "Resolution is required." } }))
                }
                ("POST", "transitions") => {
                    let body: Value = serde_json::from_str(body).unwrap();
                    let chosen = moves.iter().find(|m| m["id"] == body["transition"]["id"]).unwrap();
                    let status = chosen["to"]["name"].as_str().unwrap().to_owned();
                    self.writes.push(format!("{key} {status}"));
                    self.tickets.insert(key.to_owned(), status);
                    (204, Value::Null)
                }
                _ => panic!("{method} {path}"),
            }
        }
    }

    async fn serve(jira: Arc<Mutex<Jira>>) -> Site {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            while let Ok((mut stream, _)) = listener.accept().await {
                let mut read = Vec::new();
                let (head, body) = loop {
                    let mut part = [0u8; 4096];
                    let n = stream.read(&mut part).await.unwrap();
                    read.extend_from_slice(&part[..n]);
                    let text = String::from_utf8_lossy(&read).into_owned();
                    let Some((head, body)) = text.split_once("\r\n\r\n") else { continue };
                    let length = head.to_ascii_lowercase();
                    let length = length.lines().find_map(|l| l.strip_prefix("content-length:")?.trim().parse().ok());
                    if n == 0 || body.len() >= length.unwrap_or(0) {
                        break (head.to_owned(), body.to_owned());
                    }
                };
                let mut first = head.split(' ');
                let (method, path) = (first.next().unwrap(), first.next().unwrap());
                let (code, answer) = jira.lock().answer(method, path, &body);
                let answer = if code == 204 { String::new() } else { answer.to_string() };
                let reply = format!(
                    "HTTP/1.1 {code} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{answer}",
                    answer.len()
                );
                stream.write_all(reply.as_bytes()).await.unwrap();
            }
        });
        let client = JiraClient::new(JiraSite::parse(&url).unwrap(), Auth::only_pat("x".into()));
        Site { client, workflow: None }
    }

    struct Place {
        _dir: tempfile::TempDir,
        factory: Factory,
        jira: Arc<Mutex<Jira>>,
        site: Site,
    }

    fn ticket(key: &str, status: &str) -> MirroredTicket {
        MirroredTicket {
            title: format!("Ticket {key}"),
            url: format!("https://jira.example/browse/{key}"),
            state: TaskState::Testing,
            mirror: Mirror {
                kind: MirrorKind::Assigned,
                key: key.into(),
                status: status.into(),
                category: None,
                issue_type: None,
                assignee: None,
                updated: None,
                pull_requests: vec![],
                comments: None,
                gone: false,
                parent: None,
            },
            last_comment: None,
        }
    }

    /// A small project with a Lead, a Builder and a Tester, and no task.
    pub fn setup() -> ide_factory::Setup {
        let role = |role: &str| {
            json!({ "role": role, "count": 1, "provider": "test", "fallback": [], "when": "", "responsibility": "",
                    "tools": [] })
        };
        serde_json::from_value(json!({
            "id": "shop", "revision": 1, "reading": false, "sources": [], "found": [], "corrections": [],
            "questions": [], "kind": ide_factory::kinds::built_in()[0], "design": { "by": "browser", "capture": null },
            "host": { "kind": "thisComputer", "name": "here", "connected": true, "asOfMs": 0.0, "enforcesLimits": false },
            "plan": { "revision": 1, "outcome": "A shop", "summary": "", "firstWorking": "", "riskiest": "",
                      "inScope": [], "later": [], "outOfScope": [], "text": "", "changes": [] },
            "delegation": { "goal": "A shop", "mayChange": ["src/**"], "byRequest": [], "protected": [],
                            "alwaysAsk": [], "autoLand": true, "branch": "main", "leadMayAddTasks": true,
                            "leadMayAddSpecialists": true },
            "team": [role("lead"), role("builder"), role("tester")],
            "limits": { "builders": 1, "testers": 1 },
            "files": [], "skills": [], "untouched": [], "external": "none"
        }))
        .unwrap()
    }

    impl Place {
        /// A project whose board shows these tickets of the person.
        async fn new(tickets: &[(&str, &str)]) -> Self {
            let dir = tempfile::tempdir().unwrap();
            let (root, data) = (dir.path().join("root"), dir.path().join("data"));
            std::fs::create_dir_all(&root).unwrap();
            let factory = Factory::activate(FactoryPaths { root, data }, setup()).await.unwrap();
            let shown = tickets.iter().map(|(key, status)| ticket(key, status)).collect();
            factory.record(|c| sync(c, shown)).await.unwrap();
            let tickets = tickets.iter().map(|(k, s)| ((*k).to_owned(), (*s).to_owned())).collect();
            let jira = Arc::new(Mutex::new(Jira { tickets, writes: vec![] }));
            let site = serve(jira.clone()).await;
            Self { _dir: dir, factory, jira, site }
        }

        async fn you(&self, action: FactoryAction) -> IdeResult<()> {
            let request = FactoryRequest { id: uuid(), action };
            self.factory.act(Actor::Person, request).await.map(drop)
        }

        async fn says(&self, text: &str) -> String {
            self.you(FactoryAction::AskLead { text: text.into(), about: None, proof: vec![] }).await.unwrap();
            let last = |s: &State| s.messages.iter().rfind(|m| m.author == "You").unwrap().id.clone();
            self.factory.read(last).await.unwrap()
        }

        async fn order(&self, tickets: &[&str], to: &str, message: &str) -> IdeResult<String> {
            let tickets = tickets.iter().map(|t| (*t).to_owned()).collect();
            let a = MoveTickets { _type: "moveTickets".into(), tickets, to: to.into(), message: message.into() };
            move_tickets(&self.site, &self.factory, "Lead", &a, &CancellationToken::new()).await
        }

        /// The window's Undo, as `factory_act` carries it out.
        async fn undo(&self, change: &str) -> IdeResult<()> {
            let action = FactoryAction::UndoChange { change: change.into() };
            let step = undoes(&self.factory, &action).await?.expect("a move in Jira");
            move_back(&self.site, &self.factory, &action, &step).await?;
            self.you(action).await
        }

        async fn moves(&self) -> Vec<(String, TicketStep)> {
            let of = |s: &State| s.changes.iter().filter_map(|ch| Some((ch.id.clone(), ch.ticket.clone()?))).collect();
            self.factory.read(of).await.unwrap()
        }

        async fn stands(&self, key: &str) -> TaskState {
            let of = |s: &State| {
                let is = |t: &&ide_factory::TaskRecord| t.card.mirror.as_ref().is_some_and(|m| m.key == key);
                s.tasks.values().find(is).unwrap().card.state
            };
            self.factory.read(of).await.unwrap()
        }

        fn writes(&self) -> Vec<String> {
            self.jira.lock().writes.clone()
        }
    }

    fn uuid() -> String {
        static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        format!("r{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed))
    }

    #[tokio::test]
    async fn the_persons_order_moves_the_ticket_and_undo_moves_it_back() {
        let p = Place::new(&[("ABC-1", "Testing")]).await;
        let message = p.says("move my ticket to done").await;
        let told = p.order(&["abc-1"], "done", &message).await.unwrap();
        assert!(told.contains("Moved in Jira: ABC-1 from Testing to Done."), "{told}");
        assert_eq!((p.writes(), p.stands("ABC-1").await), (vec!["ABC-1 Done".to_owned()], TaskState::Done));
        let moves = p.moves().await;
        let step = TicketStep { key: "ABC-1".into(), from: "Testing".into(), to: "Done".into() };
        assert_eq!(moves.iter().map(|m| &m.1).collect::<Vec<_>>(), [&step]);

        // Once more changes nothing.
        let told = p.order(&["ABC-1"], "Done", &message).await.unwrap();
        assert!(told.contains("In that status already: ABC-1"), "{told}");
        assert_eq!((p.writes().len(), p.moves().await.len()), (1, 1));

        p.undo(&moves[0].0).await.unwrap();
        assert_eq!(p.writes(), ["ABC-1 Done", "ABC-1 Testing"]);
        assert_ne!(p.stands("ABC-1").await, TaskState::Done);
        let action = FactoryAction::UndoChange { change: moves[0].0.clone() };
        assert_eq!(undoes(&p.factory, &action).await.unwrap(), None, "it is undone once");
    }

    #[tokio::test]
    async fn what_the_workflow_refuses_stays_and_the_rest_moves() {
        let p = Place::new(&[("ABC-1", "Testing"), ("ABC-2", "Review"), ("ABC-3", "Blocked"), ("ABC-4", "Done")]).await;
        let message = p.says("those tickets are all done, also ABC-9").await;
        let keys = ["ABC-1", "ABC-2", "ABC-3", "ABC-4", "ABC-9", "XYZ-5", "nonsense"];
        let told = p.order(&keys, "Done", &message).await.unwrap();
        assert!(told.contains("Moved in Jira: ABC-1 from Testing to Done.\n"), "{told}");
        assert!(told.contains("In that status already: ABC-4.\n"), "{told}");
        let not = told.lines().find(|l| l.starts_with("Not moved: ")).unwrap();
        assert!(not.contains("ABC-2 can't move from Review to Done; its workflow allows Move to Testing"), "{not}");
        assert!(not.contains("ABC-3: ") && not.contains("Resolution is required"), "{not}");
        assert!(not.contains("ABC-9"), "{not}");
        assert!(not.contains("XYZ-5 is not on the board and the person did not name it"), "{not}");
        assert_eq!(p.writes(), ["ABC-1 Done"]);
        assert_eq!(p.moves().await.len(), 1, "only what moved is on the record");

        let e = p.order(&["ABC-2"], "Done", &message).await.unwrap_err();
        assert!(e.message.contains("can't move from Review"), "{}", e.message);
    }

    #[tokio::test]
    async fn nothing_is_asked_of_jira_without_the_persons_message() {
        let p = Place::new(&[("ABC-1", "Testing")]).await;
        let note =
            FactoryAction::Post { task: None, text: "ABC-1 is done".into(), reply_to: None, proof: vec![], pin: None };
        let lead = Actor::Member { name: "Lead".into(), role: ide_factory::Role::Lead };
        p.factory.act(lead, FactoryRequest { id: uuid(), action: note }).await.unwrap();
        let own = p.factory.read(|s| s.messages.last().unwrap().id.clone()).await.unwrap();
        for message in [own.as_str(), "", "m999"] {
            assert!(p.order(&["ABC-1"], "Done", message).await.is_err());
        }
        assert!(p.writes().is_empty() && p.moves().await.is_empty());
    }

    #[tokio::test]
    async fn a_ticket_that_went_on_is_not_moved_back() {
        let p = Place::new(&[("ABC-1", "Testing")]).await;
        let message = p.says("ABC-1 to done please").await;
        p.order(&["ABC-1"], "Done", &message).await.unwrap();
        p.jira.lock().tickets.insert("ABC-1".into(), "Released".into());
        let change = p.moves().await[0].0.clone();
        let e = p.undo(&change).await.unwrap_err();
        assert_eq!(e.message, "ABC-1 is in Released now, so it was not moved back to Testing.");
        assert_eq!(p.writes(), ["ABC-1 Done"]);
        assert!(p.factory.read(|s| s.changes.iter().all(|ch| !ch.undone)).await.unwrap());
    }

    #[tokio::test]
    async fn the_command_line_shows_what_never_ran() {
        let p = Place::new(&[]).await;
        let task = serde_json::from_value(json!({
            "title": "Sign in", "goal": "", "size": "small", "priority": "normal", "checks": ["It opens", "It saves"],
            "includes": [], "excludes": [], "mayTouch": ["src/**"], "after": []
        }));
        let lead = Actor::Member { name: "Lead".into(), role: ide_factory::Role::Lead };
        let act = |action| p.factory.act(lead.clone(), FactoryRequest { id: uuid(), action });
        let id = act(FactoryAction::AddTask { task: task.unwrap() }).await.unwrap().task.unwrap();
        let message = p.says("that one is done").await;
        let done = act(FactoryAction::MarkDone { tasks: vec![id], message: Some(message) }).await.unwrap();
        assert!(done.next.unwrap().contains("Nothing was merged and no check passed by it."));
        let text = crate::factory::cli::task_text(&p.factory.task(id).await.unwrap());
        assert!(text.contains("Marked done by you. Its checks did not run."), "{text}");
        assert_eq!(text.matches("  not run  ").count(), 2, "{text}");
    }
}
