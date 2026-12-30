//! What people see of a member's conversation has no secret in it, whole or in pieces.

use super::*;
use ide_core::CancellationToken;
use ide_factory::secrets::{self, Hidden};

/// Made up, and in two pieces, so that nothing takes this file for one that holds a secret.
fn token() -> String {
    format!("ghp_{}", "4Kd9Xz2Lq7Rm5Tn8Vb3W")
}

/// A factory that knows the secret files of one folder.
struct Seats(Hidden);

impl FactorySeats for Seats {
    fn tools(&self) -> Vec<ide_mcp::Tool> {
        Vec::new()
    }

    fn call(
        &self,
        _session: &str,
        _seat: &AgentTaskFactory,
        name: &str,
        _args: Value,
        _cancel: CancellationToken,
    ) -> Result<String, String> {
        Err(format!("no tool {name}"))
    }

    fn permit(&self, _session: &str, _seat: &AgentTaskFactory, _call: &FactoryCall) -> Result<(), String> {
        Ok(())
    }

    fn hide(&self, _seat: &AgentTaskFactory, text: &str) -> Option<String> {
        secrets::hide(text, &self.0)
    }
}

/// An idle session of a Builder.
async fn member(mgr: &Arc<AgentManager>, hidden: Hidden) -> Arc<Task> {
    mgr.attach_factory(Arc::new(Seats(hidden)));
    let request =
        NewAgentTask { provider: "cursor".into(), prompt: text("Refund twice"), idle: true, ..Default::default() };
    let seat = AgentTaskFactory {
        project: "orders".into(),
        member: "Builder-1".into(),
        role: "builder".into(),
        task: Some(7),
        candidate: None,
        rules: None,
    };
    let made = mgr.create_member(request, "Builder".into(), seat, String::new()).await.unwrap();
    mgr.task(&made.id).unwrap()
}

type Events = Arc<Mutex<Vec<AgentEvent>>>;

fn watch(mgr: &AgentManager) -> Events {
    let events = Events::default();
    let sink = events.clone();
    mgr.subscribe_as(
        "",
        Arc::new(move |event| {
            sink.lock().push(event);
        }),
    );
    events
}

/// The window's copy of the conversation, put together as the window does it. `look` sees it after
/// every event.
fn copy(events: &Events, look: impl FnMut(&[AgentEntry])) -> Vec<AgentEntry> {
    copy_of(events, None, look)
}

/// The same of the conversation of `session`, a subagent.
fn copy_of(events: &Events, session: Option<&str>, mut look: impl FnMut(&[AgentEntry])) -> Vec<AgentEntry> {
    let mut out: Vec<AgentEntry> = Vec::new();
    for event in events.lock().iter() {
        match event {
            AgentEvent::Entry { subagent, .. }
            | AgentEvent::Append { subagent, .. }
            | AgentEvent::ToolOutput { subagent, .. }
                if subagent.as_deref() == session => {}
            AgentEvent::Truncated { .. } if session.is_none() => {}
            _ => continue,
        }
        match event.clone() {
            AgentEvent::Truncated { length, .. } => out.truncate(length as usize),
            AgentEvent::Entry { index, entry, .. } => {
                let index = index as usize;
                assert!(index <= out.len(), "an entry before {index} was never sent");
                if index == out.len() { out.push(entry) } else { out[index] = entry }
            }
            AgentEvent::Append { index, from, text, .. } => {
                let (AgentEntry::Agent { text: have, .. } | AgentEntry::Thought { text: have, .. }) =
                    &mut out[index as usize]
                else {
                    panic!("no text at {index}")
                };
                assert_eq!(from as usize, have.encode_utf16().count());
                have.push_str(&text);
            }
            AgentEvent::ToolOutput { index, from, text, .. } => {
                let AgentEntry::Tool { output, .. } = &mut out[index as usize] else { panic!("no tool at {index}") };
                let have = output.get_or_insert_default();
                assert_eq!(from as usize, have.encode_utf16().count());
                have.push_str(&text);
            }
            _ => unreachable!(),
        }
        look(&out);
    }
    out
}

fn say(task: &Arc<Task>, text: &str) {
    task.on_update(None, &json!({"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": text}}));
}

fn run(task: &Arc<Task>, id: &str, status: &str, output: &str) {
    let new = !task
        .state
        .lock()
        .history
        .conversation
        .main
        .entries
        .iter()
        .any(|e| matches!(e, AgentEntry::Tool { id: known, .. } if known == id));
    let kind = if new { "tool_call" } else { "tool_call_update" };
    task.on_update(
        None,
        &json!({"sessionUpdate": kind, "toolCallId": id, "title": "cargo test", "kind": "execute", "status": status,
            "content": [{"type": "content", "content": {"type": "text", "text": output}}]}),
    );
}

/// Waits until nothing is held back any more.
async fn settled(task: &Arc<Task>) {
    for _ in 0..500 {
        tokio::time::sleep(Duration::from_millis(10)).await;
        if task.shown_whole() && task.dirty.lock().is_empty() {
            return;
        }
    }
    panic!("the end of a text was never shown");
}

fn said(entries: &[AgentEntry]) -> String {
    serde_json::to_string(entries).unwrap()
}

/// `entries` without the times their messages were sent, which no test can know.
fn unsent<'a>(entries: impl IntoIterator<Item = &'a AgentEntry>) -> Vec<AgentEntry> {
    entries
        .into_iter()
        .map(|e| match e {
            AgentEntry::Agent { text, .. } => AgentEntry::Agent { text: text.clone(), sent_ms: None },
            other => other.clone(),
        })
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_secret_in_two_chunks_is_in_no_event() {
    let tmp = tempfile::tempdir().unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    let task = member(&mgr, Hidden::default()).await;
    let events = watch(&mgr);
    task.state.lock().busy = true;
    let token = token();
    for cut in 1..token.len() {
        for chunk in [format!("I use {}", &token[..cut]), format!("{} for", &token[cut..]), " the clone.".into()] {
            say(&task, &chunk);
            task.flush();
        }
        // Ends the message.
        run(&task, &format!("t{cut}"), "completed", "ok");
        task.flush();
    }
    say(&task, &format!("Last: {token}"));
    task.flush();
    // Four characters are shown of it, and never one more.
    let piece = &token[..5];
    let seen = copy(&events, |entries| assert!(!said(entries).contains(piece), "{}", said(entries)));
    assert_eq!(seen, mgr.entries(&task.id, None).unwrap(), "who opens it now sees the same");
    assert_eq!(
        unsent(seen.last()),
        [AgentEntry::Agent { text: String::new(), sent_ms: None }],
        "its last line may go on"
    );

    task.state.lock().busy = false;
    settled(&task).await;
    let seen = copy(&events, |entries| assert!(!said(entries).contains(piece)));
    let shown = format!("I use {} for the clone.", secrets::mask(&token));
    let messages: Vec<&AgentEntry> = seen.iter().filter(|e| matches!(e, AgentEntry::Agent { .. })).collect();
    assert_eq!(messages.len(), token.len());
    assert_eq!(unsent([messages[0]]), [AgentEntry::Agent { text: shown, sent_ms: None }]);
    assert_eq!(
        unsent(messages.last().copied()),
        [AgentEntry::Agent { text: format!("Last: {}", secrets::mask(&token)), sent_ms: None }]
    );
    assert_eq!(seen, mgr.entries(&task.id, None).unwrap());
    for event in events.lock().iter() {
        let event = serde_json::to_string(event).unwrap();
        assert!(!event.contains(&token[4..10]) && !event.contains(&token[token.len() - 6..]), "{event}");
    }

    // The conversation itself is as the agent wrote it.
    let raw = mgr.read_raw_entries(&task.id, None, <[AgentEntry]>::to_vec).unwrap();
    assert_eq!(said(&raw).matches(&token).count(), token.len());
}

#[tokio::test(flavor = "multi_thread")]
async fn growing_output_shows_no_piece_of_a_value_of_a_secret_file() {
    let tmp = tempfile::tempdir().unwrap();
    std::fs::write(tmp.path().join(".env.test"), "SHOP_PHRASE=blue-kettle-song\n").unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    let task = member(&mgr, Hidden::of_folder(tmp.path())).await;
    let events = watch(&mgr);
    let whole = "$ cargo test\nsaid: blue-kettle-song\nblue-kettle-song\n12 passed\n";
    for cut in 0..=whole.len() {
        run(&task, "t", "in_progress", &whole[..cut]);
        task.flush();
    }
    let masked = secrets::hide(whole, &Hidden::of_folder(tmp.path())).unwrap();
    let output = |entries: &[AgentEntry]| match entries {
        [AgentEntry::Tool { output, .. }] => output.clone().unwrap_or_default(),
        other => panic!("{other:?}"),
    };
    let seen = copy(&events, |entries| {
        let output = output(entries);
        assert!(!output.contains("blue-") && masked.starts_with(&output), "{output}");
    });
    assert_eq!(output(&seen), masked);
    let grew = events.lock().iter().filter(|e| matches!(e, AgentEvent::ToolOutput { .. })).count();
    assert!((1..=whole.len()).contains(&grew), "it still comes as appends: {grew}");
    run(&task, "t", "completed", &format!("{whole}blue-kettle-song"));
    task.flush();
    let seen = copy(&events, |entries| assert!(!output(entries).contains("blue-")));
    assert!(output(&seen).ends_with(&secrets::hide("blue-kettle-song", &Hidden::of_folder(tmp.path())).unwrap()));
}

#[tokio::test(flavor = "multi_thread")]
async fn other_sessions_are_shown_as_they_are() {
    let tmp = tempfile::tempdir().unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    mgr.attach_factory(Arc::new(Seats(Hidden::default())));
    let task = idle_cursor(&mgr).await;
    let events = watch(&mgr);
    let token = token();
    for chunk in ["use \u{1b}[1m", &token[..9], &token[9..]] {
        say(&task, chunk);
        task.flush();
    }
    run(&task, "t", "in_progress", &format!("TOKEN={token}"));
    task.flush();
    let seen = copy(&events, |_| {});
    assert_eq!(unsent([&seen[0]]), [AgentEntry::Agent { text: format!("use \u{1b}[1m{token}"), sent_ms: None }]);
    assert!(matches!(&seen[1], AgentEntry::Tool { output: Some(o), .. } if *o == format!("TOKEN={token}")));
    assert_eq!(seen, mgr.entries(&task.id, None).unwrap());
    let events = events.lock();
    let events: Vec<_> =
        events.iter().filter(|e| matches!(e, AgentEvent::Entry { .. } | AgentEvent::Append { .. })).collect();
    assert!(matches!(&events[1], AgentEvent::Append { from: 8, text, .. } if *text == token[..9]), "{events:?}");
    assert!(matches!(&events[2], AgentEvent::Append { from: 17, text, .. } if *text == token[9..]), "{events:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_conversation_that_was_saved_before_is_masked_when_it_is_read() {
    let tmp = tempfile::tempdir().unwrap();
    std::fs::write(tmp.path().join(".env"), "SHOP_PHRASE=blue-kettle-song\n").unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let id = {
        let task = member(&mgr, Hidden::default()).await;
        say(&task, &format!("[board a1] {} and blue-kettle-song", token()));
        task.push_entry(AgentEntry::User {
            text: format!("[board b2] use {}", token()),
            attachments: Vec::new(),
            images: Vec::new(),
            sent_ms: None,
            done_ms: None,
            steered: false,
            recovery: None,
            retry_attempt: None,
            turn_tokens: None,
            turn_diffs: Vec::new(),
            turn_summary: None,
        });
        task.persist();
        task.id.clone()
    };
    mgr.shutdown();
    drop(mgr);

    // Its factory doesn't run: the secret files of its own folder are known all the same.
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    let read = said(&mgr.entries(&id, None).unwrap());
    assert!(!read.contains(&token()) && !read.contains("blue-kettle") && read.contains("[board b2]"), "{read}");
    // Every other way out of the manager is the same.
    let selected = mgr.read_entries(&id, None, said).unwrap();
    assert_eq!(selected, read);
    // What the factory looks for in it is looked for in what was really sent.
    assert_eq!(mgr.message_reached(&id, &token()).unwrap(), Some(true));

    mgr.attach_factory(Arc::new(Seats(Hidden::default())));
    assert!(!said(&mgr.entries(&id, None).unwrap()).contains(&token()));
}

fn tool(title: &str, output: Option<String>, diffs: Vec<AgentToolDiff>) -> AgentEntry {
    AgentEntry::Tool {
        id: "t".into(),
        title: title.into(),
        kind: "execute".into(),
        status: AgentToolStatus::Completed,
        locations: Vec::new(),
        images: Vec::new(),
        output,
        diffs,
        started_ms: None,
        ended_ms: None,
        command: Some(title.into()),
        focus: None,
        surface: None,
        outside_commit: false,
        raw_command: Some(Box::new(title.into())),
        description: Some(Box::new(title.into())),
        attribution: None,
        compaction: None,
    }
}

#[test]
fn every_text_of_an_entry_is_masked() {
    let token = token();
    let text = || format!("use {token} here");
    let hide = |text: &str| secrets::hide(text, &Hidden::default());
    let mut diff = AgentToolDiff::new(IpcPath("src/Shop.cs".into()), 1, 1);
    diff.old_text = Some(text());
    diff.new_text = Some(text());
    diff.preview = Some(AgentDiffPreview {
        patch: format!("@@ -1 +1 @@\n-{}\n+{}", text(), text()),
        numbered: true,
        truncated: false,
    });
    let entries = [
        AgentEntry::Agent { text: text(), sent_ms: None },
        AgentEntry::Thought { text: text(), started_ms: None },
        tool(&text(), Some(text()), vec![diff]),
        AgentEntry::Plan {
            items: vec![AgentPlanItem { content: text(), status: "pending".into() }],
            explanation: Some(text()),
        },
        AgentEntry::Question {
            id: "q".into(),
            title: text(),
            questions: vec![AgentQuestion {
                answer_key: None,
                header: text(),
                question: text(),
                multi_select: false,
                options: vec![AgentQuestionOption { label: text(), description: text(), preview: Some(text()) }],
            }],
            chosen: Some(text()),
        },
        AgentEntry::Subagent {
            id: "s".into(),
            title: Some(text()),
            description: Some(text()),
            status: AgentSubagentStatus::Done,
            error: Some(text()),
            prompt: Some(text()),
            reply: Some(text()),
            tools: 1,
            activity: Some(text()),
            started_ms: 0.0,
            ended_ms: None,
            cancellable: false,
            // A model's name, not the person's text.
            model: Some("sonnet".into()),
            context: None,
        },
        AgentEntry::Message { incoming: true, text: text() },
        AgentEntry::Permission {
            id: 1,
            title: text(),
            command: Some(text()),
            reason: None,
            options: vec![AgentPermissionOption { id: "a".into(), name: text(), kind: "allow_once".into() }],
            questions: Vec::new(),
            form: None,
            url_elicitation: Some(AgentUrlElicitation {
                elicitation_id: "e".into(),
                url: format!("https://ida:{token}@orders.local"),
            }),
            chosen: Some(text()),
        },
        AgentEntry::Notice {
            title: text(),
            description: text(),
            severity: "info".into(),
            meta: Some(json!({ "list": [text()], "password": "lakeside" })),
        },
        AgentEntry::Error { message: text(), warning: false },
    ];
    for entry in entries {
        let before = said(std::slice::from_ref(&entry));
        assert!(before.contains(&token));
        let (shown, held) = hidden(entry, false, &hide);
        let shown = said(&[shown]);
        assert!(!shown.contains(&token) && !shown.contains("lakeside") && !held, "{shown}");
        assert_eq!(shown.matches("ghp_").count(), before.matches("ghp_").count(), "nothing else is gone: {shown}");
    }
}

#[test]
fn nothing_of_a_secret_file_and_of_a_cut_line_is_shown() {
    let hide = |text: &str| secrets::hide(text, &Hidden::default());
    let mut diff = AgentToolDiff::new(IpcPath("web/.env.test".into()), 1, 0);
    diff.new_text = Some("SHOP_CLOCK=22:00".into());
    let (entry, _) = hidden(tool("Edit", None, vec![diff]), false, &hide);
    assert!(!said(&[entry]).contains("22:00"));

    let mut read = tool("Read", Some("SHOP_CLOCK=22:00".into()), Vec::new());
    if let AgentEntry::Tool { locations, kind, .. } = &mut read {
        *kind = "read".into();
        locations.push(IpcPath("web/.env.test".into()));
    }
    assert!(!said(&[hidden(read, false, &hide).0]).contains("22:00"));

    let token = token();
    let shown = |output: String| match hidden(tool("cat", Some(output), Vec::new()), false, &hide).0 {
        AgentEntry::Tool { output, .. } => output.unwrap(),
        other => panic!("{other:?}"),
    };
    assert_eq!(shown(format!("…{}\n12 passed\n… and 3 more", &token[9..])), "…\n12 passed\n… and 3 more");
    // Not every agent marks the cut.
    let long = format!("{}\n{}", &token[9..], "ok\n".repeat(30_000));
    let cut = shown(long[..64 * 1024].to_owned());
    assert!(cut.starts_with("…\nok\n"), "{}", &cut[..20]);
}

#[tokio::test(flavor = "multi_thread")]
async fn words_that_were_shown_do_not_go_away_again() {
    let tmp = tempfile::tempdir().unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    let task = member(&mgr, Hidden::default()).await;
    let events = watch(&mgr);
    task.state.lock().busy = true;
    for chunk in ["The next ", "step", ": read ", "(all of) ", "it"] {
        say(&task, chunk);
        task.flush();
    }
    let mut before = String::new();
    copy(&events, |entries| {
        let [AgentEntry::Agent { text, .. }] = entries else { panic!("{entries:?}") };
        assert!(text.starts_with(&before), "{before:?}, then {text:?}");
        before.clone_from(text);
    });
    assert_eq!(before, "The next ");
}

/// Nothing sent so far has a piece of `token` in it.
fn no_event_has(events: &Events, token: &str) {
    for event in events.lock().iter() {
        let event = serde_json::to_string(event).unwrap();
        assert!(!event.contains(&token[..5]) && !event.contains(&token[token.len() - 6..]), "{event}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_subagents_conversation_is_masked_while_it_grows() {
    let tmp = tempfile::tempdir().unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    let task = member(&mgr, Hidden::default()).await;
    let events = watch(&mgr);
    task.on_update(Some("new"), &cursor_spawn("child"));
    let token = token();
    for chunk in ["I use ", &token[..9], &token[9..], " for the clone. Last: ", &token[..12], &token[12..]] {
        task.on_update(Some("child"), &agent_chunk(chunk));
        task.flush();
        let now = mgr.entries(&task.id, Some("child".into())).unwrap();
        assert!(!said(&now).contains(&token[..5]), "{now:?}");
    }
    task.on_update(
        Some("new"),
        &json!({"sessionUpdate": "subagent_update", "sessionId": "child",
            "state": {"state": "idle", "stopReason": "end_turn"}}),
    );
    settled(&task).await;
    let masked = secrets::mask(&token);
    let whole = [AgentEntry::Agent { text: format!("I use {masked} for the clone. Last: {masked}"), sent_ms: None }];
    assert_eq!(unsent(&copy_of(&events, Some("child"), |_| {})), whole);
    assert_eq!(unsent(&mgr.entries(&task.id, Some("child".into())).unwrap()), whole);
    // Its card in the main conversation may repeat what it said.
    no_event_has(&events, &token);
}

#[test]
fn cards_and_forms_are_masked_and_their_answers_stay_whole() {
    let token = token();
    let text = || format!("use {token} here");
    let hide = |text: &str| secrets::hide(text, &Hidden::default());
    let card = AgentEntry::Card {
        card: Box::new(WorkflowCard {
            id: "c".into(),
            kind: WorkflowCardKind::Findings,
            stage: Some(text()),
            title: Some(text()),
            state: WorkflowCardState::Active,
            data: json!({ "findings": [{ "text": text(), "line": 7 }], "password": "lakeside" }),
            actions: vec![WorkflowCardAction { id: "fix".into(), label: text(), primary: true }],
            updated_ms: 1.0,
        }),
    };
    let AgentEntry::Card { card } = hidden(card, false, &hide).0 else { panic!("another kind") };
    let shown = serde_json::to_string(&card).unwrap();
    assert!(!shown.contains(&token) && !shown.contains("lakeside"), "{shown}");
    assert_eq!(shown.matches("ghp_").count(), 4);
    assert_eq!((card.id.as_str(), &card.data["findings"][0]["line"]), ("c", &json!(7)));

    let field = |default: Vec<String>| AgentFormField {
        name: "clone".into(),
        title: text(),
        description: text(),
        required: true,
        kind: AgentFormFieldKind::Choice,
        options: vec![AgentFormOption { value: "first".into(), label: text(), description: text() }],
        default,
        min: None,
        max: None,
    };
    let asked = AgentEntry::Permission {
        id: 1,
        title: "Clone".into(),
        command: None,
        reason: None,
        options: Vec::new(),
        questions: Vec::new(),
        form: Some(AgentForm { fields: vec![field(vec![token.clone()]), field(vec!["first".into()])] }),
        url_elicitation: None,
        chosen: None,
    };
    let (asked, _) = hidden(asked, false, &hide);
    assert!(!said(std::slice::from_ref(&asked)).contains(&token));
    let AgentEntry::Permission { form: Some(form), .. } = asked else { panic!("another kind") };
    assert!(form.fields[0].default.is_empty(), "dots would be sent as the answer");
    assert_eq!(form.fields[1].default, ["first"]);
    assert_eq!((form.fields[0].name.as_str(), form.fields[0].options[0].value.as_str()), ("clone", "first"));
}

/// Cuts the conversation once, while its texts are being hidden.
struct Cutter(Mutex<Option<Arc<Task>>>);

impl FactorySeats for Cutter {
    fn tools(&self) -> Vec<ide_mcp::Tool> {
        Vec::new()
    }

    fn call(
        &self,
        _session: &str,
        _seat: &AgentTaskFactory,
        name: &str,
        _args: Value,
        _cancel: CancellationToken,
    ) -> Result<String, String> {
        Err(format!("no tool {name}"))
    }

    fn permit(&self, _session: &str, _seat: &AgentTaskFactory, _call: &FactoryCall) -> Result<(), String> {
        Ok(())
    }

    fn hide(&self, _seat: &AgentTaskFactory, text: &str) -> Option<String> {
        let armed = self.0.lock().take();
        if let Some(task) = armed {
            // As a rollback does it.
            task.state.lock().history.conversation.truncate(1);
            task.streamed.lock().clear();
            task.shared.emit(AgentEvent::Truncated { task: task.id.clone(), length: 1 });
        }
        secrets::hide(text, &Hidden::default())
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_conversation_cut_during_a_flush_is_shown_as_it_is_then() {
    let tmp = tempfile::tempdir().unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    let task = member(&mgr, Hidden::default()).await;
    let events = watch(&mgr);
    let token = token();
    run(&task, "first", "completed", "ok");
    task.flush();
    mgr.attach_factory(Arc::new(Cutter(Mutex::new(Some(task.clone())))));
    {
        let mut s = task.state.lock();
        let main = &mut s.history.conversation.main;
        main.push(AgentEntry::Agent { text: format!("I use {token} for the clone."), sent_ms: None });
        main.push(tool("git clone", Some(format!("cloned with {token}")), Vec::new()));
    }
    task.mark_dirty([(None, 1), (None, 2)]);
    task.flush();
    let cut = copy(&events, |_| {});
    assert_eq!(cut.len(), 1, "nothing of what was cut off is sent: {cut:?}");
    assert_eq!(cut, mgr.entries(&task.id, None).unwrap());

    // It goes on from there.
    task.state.lock().busy = true;
    say(&task, &token[..9]);
    task.flush();
    say(&task, &format!("{} again", &token[9..]));
    task.flush();
    task.state.lock().busy = false;
    settled(&task).await;
    let seen = copy(&events, |_| {});
    assert_eq!(
        unsent(seen.last()),
        [AgentEntry::Agent { text: format!("{} again", secrets::mask(&token)), sent_ms: None }]
    );
    assert_eq!(seen, mgr.entries(&task.id, None).unwrap());
    no_event_has(&events, &token);
}

fn queued(id: &str, prompt: String) -> AgentQueued {
    AgentQueued { id: id.into(), prompt: text(&prompt), scheduled: None }
}

/// Puts `said` into every text of the session itself.
fn fill(task: &Arc<Task>, said: &str) {
    let mut s = task.state.lock();
    s.task.title = said.into();
    s.task.error = Some(said.into());
    s.task.queue = vec![queued("q", format!("[board b2] {said}"))];
    s.task.steering = vec![queued("s", said.into())];
    s.task.retry = Some(AgentRetry {
        attempt: 1,
        max_retries: None,
        retry_at_ms: 0.0,
        error: Some(said.into()),
        deadline_ms: None,
    });
    *s.task.background = vec![AgentBackgroundTask {
        id: "b".into(),
        kind: "monitor".into(),
        description: said.into(),
        started_ms: 0.0,
        has_output: false,
    }];
    *s.task.prompt_suggestions = vec![said.into()];
}

#[tokio::test(flavor = "multi_thread")]
async fn the_session_itself_is_sent_without_secrets() {
    let tmp = tempfile::tempdir().unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    let task = member(&mgr, Hidden::default()).await;
    let events = watch(&mgr);
    let token = token();
    let line = format!("use {token} here");
    fill(&task, &line);
    task.emit_task();
    task.on_update(None, &json!({"sessionUpdate": "notice", "title": line, "description": line}));
    no_event_has(&events, &token);
    let sent = serde_json::to_string(&*events.lock()).unwrap();
    assert_eq!(sent.matches("ghp_").count(), 9, "nothing else is gone: {sent}");
    assert!(sent.contains("[board b2]"));

    // Who opens the project, and who changes a setting, gets the same.
    let listed = serde_json::to_string(&mgr.subscribe_as("late", Arc::new(|_| {}))).unwrap();
    let set = serde_json::to_string(&mgr.set_skill_overrides(&task.id, BTreeMap::new()).unwrap()).unwrap();
    for shown in [listed, set] {
        assert!(!shown.contains(&token[..5]) && shown.contains("ghp_"), "{shown}");
    }

    // The factory looks for its marks in what is really there, and a message goes out as written.
    assert_eq!(mgr.task_snapshot(&task.id).unwrap().title, line);
    assert_eq!(mgr.unqueue(&task.id, "q").unwrap().prompt.text, format!("[board b2] {line}"));

    // Another session is sent as it is.
    let other = idle_cursor(&mgr).await;
    fill(&other, &line);
    let events = watch(&mgr);
    other.emit_task();
    assert_eq!(serde_json::to_string(&*events.lock()).unwrap().matches(&token).count(), 7);
}

#[tokio::test(flavor = "multi_thread")]
async fn reports_and_their_export_have_no_secret() {
    let tmp = tempfile::tempdir().unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    let token = token();
    let line = format!("use {token} here");
    let user = |text: String| AgentEntry::User {
        text,
        attachments: Vec::new(),
        images: Vec::new(),
        sent_ms: Some(1_000.0),
        done_ms: Some(9_000.0),
        steered: false,
        recovery: None,
        retry_attempt: None,
        turn_tokens: None,
        turn_diffs: Vec::new(),
        turn_summary: None,
    };
    // Reports cut a prompt after 120 characters, here in the middle of the token.
    let prompt = format!("{} {token}", "again ".repeat(18).trim_end());
    let output = format!("failed: {line}");
    let mut failed = tool(&line, Some(output.clone()), Vec::new());
    if let AgentEntry::Tool { status, started_ms, ended_ms, attribution, .. } = &mut failed {
        *status = AgentToolStatus::Failed;
        (*started_ms, *ended_ms) = (Some(2_000.0), Some(3_000.0));
        *attribution = Some(Box::new(AgentToolAttribution {
            raw_name: "shell".into(),
            category: AgentToolCategory::Builtin,
            ..Default::default()
        }));
    }
    let put = |task: &Arc<Task>| {
        fill(task, &line);
        task.on_update(Some("new"), &cursor_spawn("child"));
        task.on_update(Some("child"), &agent_chunk(&line));
        let mut s = task.state.lock();
        let entries = &mut s.history.conversation.main.entries;
        entries.insert(0, user(prompt.clone()));
        entries.push(failed.clone());
        s.ide_mcp_invocations.push(McpInvocationRecord {
            tool_name: "check_files".into(),
            plugin: None,
            started_ms: 4_000.0,
            duration_ms: 5,
            confirm_wait_ms: 0,
            ok: false,
            error: Some(line.clone()),
            result_bytes: 3,
            turn_index: 1,
        });
    };
    let task = member(&mgr, Hidden::default()).await;
    put(&task);
    let ids = [task.id.clone()];
    let mut snaps = vec![mgr.task_observability_snapshot(&task.id).unwrap()];
    snaps.extend(mgr.task_observability_snapshots_for(&ids).into_iter().map(|(snap, _, _)| snap));
    snaps.extend(mgr.all_task_observability_snapshots());
    assert_eq!(snaps.len(), 3);
    for snap in &snaps {
        let report = build_session_report(snap, &ObservabilityCatalog::default(), ObservabilityScope::Session);
        let (export, spans, _) = export_otel_trace_json(std::slice::from_ref(&report));
        assert!(spans > 0);
        for out in [format!("{snap:?}"), serde_json::to_string(&report).unwrap(), export] {
            assert!(!out.contains(&token[..5]) && !out.contains(&token[token.len() - 6..]), "{out}");
            assert!(out.contains("ghp_"), "{out}");
        }
        assert_eq!(report.turns.len(), 1);
        let bytes: Vec<u64> = report.builtin_tools.iter().map(|t| t.output_bytes).collect();
        assert!(bytes.contains(&(output.len() as u64)), "figures are of the real output: {bytes:?}");
    }

    let other = idle_cursor(&mgr).await;
    put(&other);
    let raw = mgr.task_observability_snapshot(&other.id).unwrap();
    assert!(format!("{raw:?}").contains(&token));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_copy_of_a_members_conversation_has_no_secret() {
    let tmp = tempfile::tempdir().unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    let task = member(&mgr, Hidden::default()).await;
    let token = token();
    let line = format!("use {token} here");
    task.state.lock().task.title = line.clone();
    say(&task, &line);
    run(&task, "t", "completed", &line);
    let events = watch(&mgr);
    let copy = mgr.fork(&task.id, None).await.unwrap();
    assert!(copy.factory.is_none());
    let read = said(&mgr.entries(&copy.id, None).unwrap());
    assert!(read.contains("ghp_") && !read.contains(&token[..5]), "{read}");
    assert!(!serde_json::to_string(&copy).unwrap().contains(&token[..5]));
    no_event_has(&events, &token);
}

/// A factory whose secret files are still being read, until it is told that they were.
struct Reader(AtomicBool, Hidden);

impl FactorySeats for Reader {
    fn tools(&self) -> Vec<ide_mcp::Tool> {
        Vec::new()
    }

    fn call(
        &self,
        _session: &str,
        _seat: &AgentTaskFactory,
        name: &str,
        _args: Value,
        _cancel: CancellationToken,
    ) -> Result<String, String> {
        Err(format!("no tool {name}"))
    }

    fn permit(&self, _session: &str, _seat: &AgentTaskFactory, _call: &FactoryCall) -> Result<(), String> {
        Ok(())
    }

    fn knows(&self, _session: &str, _seat: &AgentTaskFactory, _cwd: &Path) -> bool {
        self.0.load(Ordering::Acquire)
    }

    fn hide(&self, _seat: &AgentTaskFactory, text: &str) -> Option<String> {
        secrets::hide(text, &self.1)
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn no_text_is_shown_until_the_secret_files_are_read() {
    const PHRASE: &str = "blue-kettle-song";
    let tmp = tempfile::tempdir().unwrap();
    let folder = tempfile::tempdir().unwrap();
    std::fs::write(folder.path().join(".env.test"), format!("SHOP_PHRASE={PHRASE}\n")).unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    let task = member(&mgr, Hidden::default()).await;
    let reader = Arc::new(Reader(AtomicBool::new(false), Hidden::of_folder(folder.path())));
    mgr.attach_factory(reader.clone());
    let events = watch(&mgr);
    let line = format!("we say {PHRASE} at the door");
    task.state.lock().task.title = line.clone();
    task.emit_task();
    say(&task, &line);
    task.flush();
    say(&task, " and go in");
    task.flush();
    run(&task, "t", "completed", &line);
    task.flush();
    let everything =
        |events: &Events| events.lock().iter().map(|e| serde_json::to_string(e).unwrap()).collect::<String>();
    let seen = everything(&events);
    // Not only the value: no word of it, because nobody knows yet which words are secret.
    assert!(!seen.contains(PHRASE) && !seen.contains("at the door") && !seen.contains("go in"), "{seen}");
    let blank = mgr.entries(&task.id, None).unwrap();
    assert!(blank.iter().all(AgentEntry::is_withheld), "{blank:?}");
    assert_eq!(copy(&events, |_| {}), blank, "who opens it now sees the same");
    let AgentEntry::Tool { status, .. } = &blank[1] else { panic!("{blank:?}") };
    assert_eq!(*status, AgentToolStatus::Completed, "what was done is shown");

    // Then everything comes by itself, also what was only read.
    reader.0.store(true, Ordering::Release);
    settled(&task).await;
    let shown = copy(&events, |_| {});
    assert_eq!(shown, mgr.entries(&task.id, None).unwrap());
    assert!(said(&shown).contains("at the door and go in") && !shown.iter().any(AgentEntry::is_withheld));
    for _ in 0..500 {
        let last = events.lock().iter().rev().find_map(|e| match e {
            AgentEvent::Task { task } => Some(task.title.contains("at the door")),
            _ => None,
        });
        if last == Some(true) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    let titles: Vec<String> = events
        .lock()
        .iter()
        .filter_map(|e| if let AgentEvent::Task { task } = e { Some(task.title.clone()) } else { None })
        .collect();
    assert_eq!(titles.first().map(String::as_str), Some(WITHHELD));
    assert!(titles.last().unwrap().contains("at the door"), "{titles:?}");
    assert!(!everything(&events).contains(PHRASE));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_copy_waits_until_the_texts_can_be_shown() {
    let tmp = tempfile::tempdir().unwrap();
    let mgr = Arc::new(manager(tmp.path(), Arc::default()));
    let _down = ShutDown(&mgr);
    let task = member(&mgr, Hidden::default()).await;
    say(&task, "Refund it twice");
    let reader = Arc::new(Reader(AtomicBool::new(false), Hidden::default()));
    mgr.attach_factory(reader.clone());
    let read = async {
        tokio::time::sleep(Duration::from_millis(200)).await;
        reader.0.store(true, Ordering::Release);
    };
    let (copy, ()) = tokio::join!(mgr.fork(&task.id, None), read);
    assert!(said(&mgr.entries(&copy.unwrap().id, None).unwrap()).contains("Refund it twice"));
}
