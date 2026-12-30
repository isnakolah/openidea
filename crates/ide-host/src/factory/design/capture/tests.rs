use super::super::tests::{Shop, bar};
use super::*;
use ide_factory::{DesignPicture, DesignScreenState, FactoryAction, Landing, TaskState};

const LIST: &str = r#"{ "title": "Orders", "page": "Orders", "address": "/orders", "width": 1280, "states": [
  { "id": "usual", "title": "Usual" }, { "id": "empty", "title": "Empty", "address": "/orders?none=1" } ] }"#;
const DETAIL: &str = r#"{ "title": "Order", "page": "Orders", "address": "/orders/1", "width": 1280, "states": [
  { "id": "usual", "title": "Usual" } ] }"#;
const QUICK: Waits = Waits { claim: Duration::from_secs(3), whole: Duration::from_secs(600) };
/// A made-up address of a host nobody declared to be one.
/// Put together here, so that this file has none.
const MAIL: &str = concat!("noor", "@", "initrode.dev");

/// A shop whose list has two screens on one page and one on another.
async fn shop() -> Shop {
    let shop = Shop::with(&[
        ("book.json", "{\n  \"format\": 2,\n  \"built\": \"browser\"\n}\n".into()),
        ("screens/open.json", "{\n  \"run\": \"Shop\"\n}\n".into()),
        ("screens/orders/list.json", LIST.into()),
        ("screens/bag/detail.json", DETAIL.into()),
    ])
    .await;
    shop.start().await;
    shop
}

type Asked = (Arc<Line>, u32, oneshot::Receiver<IdeResult<Outcome>>);

/// A job as a window has it.
async fn job(shop: &Shop, change: impl FnOnce(Order) -> Order + Send + 'static, screens: &[&str]) -> Asked {
    let line = line(&shop.paths);
    let root = shop.paths.root.clone();
    let wanted = DesignCaptureWanted { screens: screens.iter().map(|s| (*s).to_owned()).collect(), find: false };
    let order = move || IdeResult::Ok(change(Order { may_start: true, ..order(&root, true, &wanted)? }));
    let claims = line.clone();
    let tell = move |id| assert!(claim(&claims, id).is_some());
    let (id, outcome) = open(&line, &shop.paths.data, order, QUICK, tell).await.unwrap();
    (line, id, outcome)
}

fn file(name: &str, text: impl Into<String>) -> DesignRawFile {
    DesignRawFile { name: name.into(), text: Some(text.into()), base64: None }
}

/// The files of a drop with these states, given as `page/frame/state` and markup.
fn drop_of(states: &[(&str, String)], more: Value) -> Vec<DesignRawFile> {
    let mut frames: BTreeMap<&str, Vec<Value>> = BTreeMap::new();
    let mut files = Vec::new();
    for (i, (spot, html)) in states.iter().enumerate() {
        let (screen, state) = spot.rsplit_once('/').unwrap();
        let name = format!("html/{i}.html");
        frames.entry(screen).or_default().push(json!({ "id": state, "title": state, "file": name }));
        files.push(file(&name, html.clone()));
    }
    let pages: BTreeSet<&str> = frames.keys().map(|f| f.split('/').next().unwrap()).collect();
    let pages: Vec<Value> = pages.into_iter().map(|p| json!({ "id": p, "title": p })).collect();
    let frames: Vec<Value> = frames
        .into_iter()
        .map(|(id, states)| json!({ "id": id, "title": id, "width": 1280, "height": 800, "states": states }))
        .collect();
    let mut drop = json!({ "pages": pages, "frames": frames });
    drop.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    files.push(file("drop.json", drop.to_string()));
    files
}

async fn finish(shop: &Shop, (line, id, outcome): Asked, files: Vec<DesignRawFile>, said: Said) -> Outcome {
    put(&line, id, files).await.unwrap();
    let answer = end(&shop.factory, &shop.paths, &line, id, said).await.unwrap();
    let outcome = outcome.await.unwrap().unwrap();
    assert_eq!(outcome.captured, answer);
    outcome
}

fn three() -> Vec<(&'static str, String)> {
    vec![("orders/list/usual", bar("List")), ("orders/list/empty", bar("None")), ("bag/detail/usual", bar("Bag"))]
}

fn jobs(shop: &Shop) -> usize {
    std::fs::read_dir(shop.paths.data.join(JOBS)).map_or(0, Iterator::count)
}

// ---------------------------------------------------------------------------------------------
// The line

#[tokio::test]
async fn a_job_is_claimed_once_and_ends_once() {
    let shop = shop().await;
    let line = line(&shop.paths);
    let root = shop.paths.root.clone();
    let order =
        move || IdeResult::Ok(Order { may_start: false, ..order(&root, true, &DesignCaptureWanted::default())? });
    let (first, second) = (line.clone(), Arc::new(Mutex::new(None)));
    let seen = second.clone();
    let tell = move |id| {
        assert!(claim(&first, id + 1).is_none(), "another job");
        *seen.lock() = claim(&first, id);
        assert!(claim(&first, id).is_none(), "a second window");
    };
    let (id, _outcome) = open(&line, &shop.paths.data, order, QUICK, tell).await.unwrap();
    let job = second.lock().take().unwrap();
    assert_eq!((job.job, job.main, job.find, job.themed), (id, true, false, true));
    assert!(!job.may_start, "the window hears that it may not start the product");
    assert_eq!(job.opening.run.as_deref(), Some("Shop"));
    assert_eq!(job.screens.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), ["bag/detail", "orders/list"]);
    assert_eq!(serde_json::to_value(&job).unwrap()["mayStart"], json!(false));

    let gone = Said { problem: Some("It did not start".into()), ..Said::default() };
    end(&shop.factory, &shop.paths, &line, id, gone.clone()).await.unwrap();
    assert!(end(&shop.factory, &shop.paths, &line, id, gone).await.unwrap_err().message.contains("has ended"));
    assert!(put(&line, id, vec![file("a", "a")]).await.is_err());
    assert_eq!(jobs(&shop), 0);
}

#[tokio::test]
async fn a_capture_that_may_not_start_the_product_never_does() {
    let shop = shop().await;
    let of = |may_start, runs| {
        let order = order(&shop.paths.root, true, &DesignCaptureWanted::default()).unwrap();
        allowed(order, may_start, runs)
    };
    // Not running: there is no job a window could start it for.
    assert_eq!(of(false, false).unwrap_err().message, NOT_RUNNING);
    // Running: the job still says it, for a product that ends before the window looks.
    assert!(!of(false, true).unwrap().may_start);
    assert!(of(true, false).unwrap().may_start);
    let refused = {
        let root = shop.paths.root.clone();
        let order = move || allowed(order(&root, true, &DesignCaptureWanted::default())?, false, false);
        let line = line(&shop.paths);
        open(&line, &shop.paths.data, order, QUICK, |_| panic!("a window hears of it")).await.err().unwrap()
    };
    assert_eq!(refused.message, NOT_RUNNING);

    // What a window claims carries it, and nothing else says so for it.
    for may_start in [true, false] {
        let line = line(&shop.paths);
        let root = shop.paths.root.clone();
        let order = move || allowed(order(&root, true, &DesignCaptureWanted::default())?, may_start, true);
        let (claims, seen) = (line.clone(), Arc::new(Mutex::new(None)));
        let sees = seen.clone();
        let tell = move |id| *sees.lock() = claim(&claims, id);
        let (id, _outcome) = open(&line, &shop.paths.data, order, QUICK, tell).await.unwrap();
        let job = seen.lock().take().unwrap();
        assert_eq!(serde_json::to_value(job).unwrap()["mayStart"], json!(may_start));
        end(&shop.factory, &shop.paths, &line, id, Said { problem: Some("over".into()), ..Said::default() })
            .await
            .unwrap();
    }
}

#[tokio::test]
async fn without_a_window_it_says_so_and_the_next_one_begins() {
    let shop = shop().await;
    let line = line(&shop.paths);
    let root = shop.paths.root.clone();
    let order = move || order(&root, true, &DesignCaptureWanted::default());
    let waits = Waits { claim: Duration::from_millis(1), ..QUICK };
    let refused = open(&line, &shop.paths.data, order, waits, |_| {}).await.err().unwrap();
    assert_eq!(refused.message, NO_WINDOW);
    assert!(line.now.lock().is_none());
    assert_eq!(jobs(&shop), 0);
    let (_, id, _outcome) = job(&shop, |o| o, &[]).await;
    assert!(line.is_current(id));
}

#[tokio::test]
async fn one_that_takes_too_long_ends_and_lets_the_next_begin() {
    let shop = shop().await;
    let line = line(&shop.paths);
    let root = shop.paths.root.clone();
    let order = move || order(&root, true, &DesignCaptureWanted::default());
    let claims = line.clone();
    let waits = Waits { whole: Duration::from_millis(20), ..QUICK };
    let tell = move |id| assert!(claim(&claims, id).is_some());
    let (id, outcome) = open(&line, &shop.paths.data, order, waits, tell).await.unwrap();
    assert_eq!(outcome.await.unwrap().unwrap_err().message, TOO_LONG);
    assert!(put(&line, id, vec![file("late", "x")]).await.is_err());
    assert!(end(&shop.factory, &shop.paths, &line, id, Said::default()).await.is_err());
    // It gets its turn only when the folder of the one before is gone.
    let (_, next, _outcome) = job(&shop, |o| o, &[]).await;
    assert_ne!(next, id);
    assert_eq!(jobs(&shop), 1);
}

#[tokio::test]
async fn a_file_stays_in_the_folder_of_its_job() {
    let shop = shop().await;
    let (line, id, _outcome) = job(&shop, |o| o, &[]).await;
    for name in ["../x", "/x", "a/../../x", "a//b", "", "..", ".x", "a/.git", "a\\b", "C:x", "a\nb", "a/", "a. "] {
        let refused = put(&line, id, vec![file("fine", "x"), file(name, "x")]).await.unwrap_err();
        assert!(name.is_empty() || name.len() < 3 || !refused.message.contains(name), "{name:?}");
    }
    let drop = shop.paths.data.join(JOBS).join(id.to_string()).join("drop");
    assert_eq!(std::fs::read_dir(&drop).unwrap().count(), 0, "nothing of a refused call is written");
    let picture = DesignRawFile { name: "p/a.png".into(), text: None, base64: Some("AAEC".into()) };
    put(&line, id, vec![picture, file("css/a.css", "a {}")]).await.unwrap();
    assert_eq!(std::fs::read(drop.join("p/a.png")).unwrap(), [0, 1, 2]);
    assert!(drop.join("css/a.css").is_file());

    line.now.lock().as_mut().unwrap().bytes = MOST_BYTES - 1;
    assert!(put(&line, id, vec![file("more", "xy")]).await.unwrap_err().message.contains("256 MB"));
    put(&line, id, vec![file("more", "x")]).await.unwrap();
}

#[tokio::test]
async fn only_listed_screens_are_captured() {
    let shop = shop().await;
    let root = &shop.paths.root;
    let of = |screens: &[&str]| {
        let screens = screens.iter().map(|s| (*s).to_owned()).collect();
        order(root, true, &DesignCaptureWanted { screens, find: false })
    };
    let ids = |o: &Order| o.screens.iter().map(|s| s.id.clone()).collect::<Vec<_>>();
    let page = of(&["orders"]).unwrap();
    assert_eq!((ids(&page), page.all), (vec!["orders/list".to_owned()], false));
    assert!(of(&[]).unwrap().all);
    assert!(of(&["orders/gone"]).is_err());

    // One that can't be read is said, and with it nothing leaves Built.
    shop.put("screens/bag/detail.json", "<<<<<<< HEAD\n");
    let rest = of(&[]).unwrap();
    assert_eq!((ids(&rest), rest.unread[0].screen.as_str()), (vec!["orders/list".to_owned()], "bag/detail"));
    assert!(rest.in_doubt);
    std::fs::remove_dir_all(shop.paths.root.join(FOLDER).join("screens")).unwrap();
    assert_eq!(of(&[]).unwrap_err().message, NOTHING_LISTED);
}

// ---------------------------------------------------------------------------------------------
// Taking

#[tokio::test]
async fn a_capture_says_what_changed_and_keeps_what_failed() {
    let shop = shop().await;
    let first = finish(&shop, job(&shop, |o| o, &[]).await, drop_of(&three(), json!({})), Said::default()).await;
    assert_eq!((first.captured.new.len(), first.captured.same), (3, 0));
    assert_eq!(shop.text("built/orders/list.usual.html"), Some(bar("List")));
    assert!(shop.book().await.frames.iter().any(|f| f.id == "orders/list"), "the record has it at once");
    assert!(shop.factory.read(|s| s.design_local.captured).await.unwrap());

    // The bag could not be drawn, the list is another one, and nothing else is asked.
    let states = [("orders/list/usual", bar("Orders")), ("orders/list/empty", bar("None"))];
    let failed = json!({ "failed": [{ "screen": "bag/detail", "why": "Opened /login instead of /orders/1." }] });
    let second = finish(&shop, job(&shop, |o| o, &[]).await, drop_of(&states, failed), Said::default()).await;
    assert_eq!((second.captured.changed.as_slice(), second.captured.same), (&["orders/list/usual".to_owned()][..], 1));
    assert!(second.captured.gone.is_empty());
    assert_eq!(shop.text("built/bag/detail.usual.html"), Some(bar("Bag")), "its old drawing stays");
    let said = told(&second);
    assert!(said.contains("bag/detail: Opened /login instead of /orders/1."), "{said}");
    assert!(said.contains("orders/list: empty same, usual 1 change ("), "{said}");

    // One screen alone takes nothing else away, and one nobody asked for is not taken.
    let states =
        [("orders/list/usual", bar("Other")), ("orders/list/empty", bar("None")), ("bag/detail/usual", bar("?"))];
    let one = finish(&shop, job(&shop, |o| o, &["orders/list"]).await, drop_of(&states, json!({})), Said::default());
    assert_eq!(one.await.captured.changed, ["orders/list/usual"]);
    assert_eq!(shop.text("built/bag/detail.usual.html"), Some(bar("Bag")));

    // Gone from the list, and everything was asked for: it leaves Built.
    std::fs::remove_file(shop.paths.root.join(FOLDER).join("screens/bag/detail.json")).unwrap();
    let states = [("orders/list/usual", bar("Other")), ("orders/list/empty", bar("None"))];
    let last = finish(&shop, job(&shop, |o| o, &[]).await, drop_of(&states, json!({})), Said::default()).await;
    assert_eq!(last.captured.gone, ["bag/detail/usual"]);
    assert_eq!(shop.text("built/bag/detail.usual.html"), None);
}

#[tokio::test]
async fn a_check_writes_nothing() {
    let shop = shop().await;
    finish(&shop, job(&shop, |o| o, &[]).await, drop_of(&three(), json!({})), Said::default()).await;
    let there = shop.all();
    let mut states = three();
    states[0].1 = bar("Changed");
    let dark = Said { scheme: Some(DesignScheme::Dark), ..Said::default() };
    let checks = |o: Order| Order { check: true, themed: true, ..o };
    let found = finish(&shop, job(&shop, checks, &[]).await, drop_of(&states, json!({})), dark).await;
    assert_eq!((found.captured.changed.len(), found.captured.same), (1, 2));
    assert_eq!(shop.all(), there);
    assert_eq!(jobs(&shop), 0);
}

#[tokio::test]
async fn the_scheme_of_the_first_capture_is_written_down() {
    for scheme in [DesignScheme::Dark, DesignScheme::Light] {
        let shop = shop().await;
        let said = |scheme| Said { scheme: Some(scheme), ..Said::default() };
        finish(&shop, job(&shop, |o| o, &[]).await, drop_of(&three(), json!({})), said(scheme)).await;
        let text = shop.text("screens/open.json").unwrap();
        assert_eq!(serde_json::from_str::<Value>(&text).unwrap()["scheme"], json!(scheme), "{text}");
        assert!(text.contains("\"run\": \"Shop\""), "{text}");
        assert!(!order(&shop.paths.root, true, &DesignCaptureWanted::default()).unwrap().themed);
        let (line, id, outcome) = job(&shop, |o| o, &[]).await;
        let order = line.now.lock().as_ref().unwrap().job.order.clone();
        assert_eq!((order.opening.scheme, order.themed), (Some(scheme), false));
        end(&shop.factory, &shop.paths, &line, id, Said { problem: Some("over".into()), ..Said::default() })
            .await
            .unwrap();
        drop(outcome);
        // Another theme later changes nothing.
        let other = if scheme == DesignScheme::Dark { DesignScheme::Light } else { DesignScheme::Dark };
        finish(&shop, job(&shop, |o| o, &[]).await, drop_of(&three(), json!({})), said(other)).await;
        assert_eq!(shop.text("screens/open.json"), Some(text));
    }
}

#[tokio::test]
async fn a_settled_scheme_is_never_overwritten() {
    let shop = shop().await;
    let root = &shop.paths.root;
    let themed = || order(root, true, &DesignCaptureWanted::default()).unwrap();
    assert_eq!((themed().opening.scheme, themed().themed), (None, true));
    for (settled, other) in [(DesignScheme::Light, DesignScheme::Dark), (DesignScheme::Dark, DesignScheme::Light)] {
        let text = format!("{{\n  \"run\": \"Shop\",\n  \"scheme\": {}\n}}\n", json!(settled));
        shop.put(OPEN, &text);
        assert_eq!((themed().opening.scheme, themed().themed), (Some(settled), false));
        let said = Said { scheme: Some(other), ..Said::default() };
        finish(&shop, job(&shop, |o| o, &[]).await, drop_of(&three(), json!({})), said).await;
        assert_eq!(shop.text(OPEN), Some(text.clone()));
        // Settled by somebody while the capture ran.
        keep_scheme(root, other).unwrap();
        assert_eq!(shop.text(OPEN), Some(text));
    }
}

#[tokio::test]
async fn a_product_that_did_not_start_changes_nothing_and_says_why() {
    let shop = shop().await;
    let there = shop.all();
    let (line, id, outcome) = job(&shop, |o| o, &[]).await;
    let problem = Some(format!("It ended with 1\nmail to {MAIL}"));
    let answer = end(&shop.factory, &shop.paths, &line, id, Said { problem, ..Said::default() }).await.unwrap();
    assert_eq!((answer.failed.len(), answer.failed[0].screen.as_str()), (1, ""));
    assert!(answer.failed[0].why.starts_with("It ended with 1") && !answer.failed[0].why.contains(MAIL));
    assert!(outcome.await.unwrap().unwrap().problem.is_some());
    assert_eq!(shop.all(), there);
    assert!(!shop.factory.read(|s| s.design_local.captured).await.unwrap(), "the first capture is still to come");
}

// ---------------------------------------------------------------------------------------------
// Private things

#[tokio::test]
async fn what_looks_private_is_left_out_without_being_repeated() {
    let shop = shop().await;
    let mut states = three();
    states[0].1 = bar(&format!("From {MAIL}"));
    let files = drop_of(&states, json!({ "notes": [format!("asked {MAIL}")] }));
    let left = finish(&shop, job(&shop, |o| o, &[]).await, files.clone(), Said::default()).await;
    let [refused] = &left.captured.refused[..] else { panic!("{:?}", left.captured.refused.len()) };
    assert_eq!((refused.spot.as_str(), refused.line), ("orders/list/usual", 2));
    assert_eq!(shop.text("built/orders/list.usual.html"), None);
    assert_eq!(shop.text("built/bag/detail.usual.html"), Some(bar("Bag")), "the others go in");
    let said = told(&left);
    assert!(said.contains("orders/list, state usual: a mail address. Use sample data"), "{said}");
    let everywhere = [format!("{:?}", left), said, shop.history().await];
    assert!(everywhere.iter().all(|text| !text.contains("initrode")), "the value is never shown");

    // The person accepts it by its place, and the same capture goes in.
    let (spot, line) = (refused.spot.clone(), refused.line);
    assert!(accept(&shop.factory, &shop.paths, &spot, line + 1).await.is_err());
    accept(&shop.factory, &shop.paths, &spot, line).await.unwrap();
    assert!(accept(&shop.factory, &shop.paths, &spot, line).await.is_err(), "once");
    crate::factory::design_changed(&shop.factory, &shop.paths).await;
    assert_eq!(shop.book().await.samples, ["initrode.dev"]);
    assert!(shop.text("book.json").unwrap().contains("initrode.dev"));
    assert!(!shop.history().await.contains("initrode"));
    let again = finish(&shop, job(&shop, |o| o, &[]).await, files, Said::default()).await;
    assert!(again.captured.refused.is_empty());
    assert!(shop.text("built/orders/list.usual.html").is_some());
}

#[test]
fn a_sample_is_the_part_that_others_share() {
    let of = |kind, value: &str| sample_of(kind, value);
    assert_eq!(of(Kind::Mail, MAIL), "initrode.dev");
    assert_eq!(of(Kind::Ticket, "SHOP-12"), "SHOP");
    assert_eq!(of(Kind::Organisation, "github.com/initrode"), "initrode");
    assert_eq!(of(Kind::Organisation, "initrode.atlassian.net"), "initrode");
    assert_eq!(of(Kind::Organisation, "initrode"), "initrode");
    assert_eq!(of(Kind::Home, "/home/noor"), "noor");
}

#[tokio::test]
async fn found_screens_are_added_and_none_is_changed() {
    let shop = shop().await;
    let screen = |id: &str, title: &str, address: &str| DesignScreen {
        id: id.into(),
        title: title.into(),
        page: "Shop".into(),
        address: address.into(),
        width: 1280.0,
        states: vec![DesignScreenState { id: "usual".into(), title: "Usual".into(), ..Default::default() }],
        ..Default::default()
    };
    let mut found = vec![
        screen("orders/list", "Mine", "/other"),
        screen("shop/again", "Again", "/orders"),
        screen("shop/people", &format!("Write to {MAIL}"), "/people"),
        screen("../out", "Out", "/out"),
    ];
    found.extend((0..50).map(|i| screen(&format!("shop/p{i}"), "Page", &format!("/p{i}"))));
    let (line, id, _outcome) = job(&shop, |o| Order { find: true, all: false, ..o }, &[]).await;
    let answer = end(&shop.factory, &shop.paths, &line, id, Said { found, ..Said::default() }).await.unwrap();
    assert_eq!((answer.new.len(), answer.new[0].as_str()), (MOST_FOUND, "shop/p0"));
    assert_eq!((answer.refused.len(), answer.refused[0].spot.as_str()), (1, "shop/people"));
    assert_eq!(shop.text("screens/orders/list.json").as_deref(), Some(LIST));
    assert!(shop.text("screens/shop/again.json").is_none() && shop.text("screens/shop/people.json").is_none());
    assert_eq!(shop.book().await.screens.len(), 2 + MOST_FOUND);
}

// ---------------------------------------------------------------------------------------------
// What an agent reads, and what nobody asked for

#[test]
fn an_answer_is_short_and_says_what_it_leaves_out() {
    let at = |n: usize| (0..n).map(|i| format!(".c{i}")).collect::<Vec<_>>();
    let states = |screen: &str, all: Vec<(&str, Became)>| {
        all.into_iter().map(|(state, became)| (screen.to_owned(), state.to_owned(), became)).collect::<Vec<_>>()
    };
    let list = states("orders/list", vec![("usual", Became::Same), ("refund", Became::New)]);
    let mut outcome = Outcome { states: list, ..Outcome::default() };
    outcome.states.extend(states("orders/detail", vec![("usual", Became::Changed(at(3)))]));
    assert_eq!(told(&outcome), "orders/list: usual same, refund new. orders/detail: usual 3 changes (.c0, .c1, +1).");
    for i in 0..200 {
        outcome.states.extend(states(&format!("orders/s{i}"), vec![("usual", Became::Changed(at(2)))]));
    }
    let said = told(&outcome);
    assert!(said.chars().count() <= MOST_SAID && said.ends_with("more. Name fewer screens."), "{}", said.len());
}

#[test]
fn an_unasked_capture_is_tried_once_per_commit() {
    let screen = |id: &str| DesignScreen { id: id.into(), ..Default::default() };
    let broken = DesignScreen { problem: Some("x".into()), ..screen("orders/bad") };
    let listed = [screen("orders/list"), screen("bag/detail"), broken];
    let awaited = ["orders/list".to_owned(), "orders/bad".to_owned(), "orders/unlisted".to_owned()];
    let mut tried = BTreeSet::new();
    assert_eq!(due(&listed, true, &[], &tried, "c1"), ["orders/list", "bag/detail"]);
    assert_eq!(due(&listed, false, &awaited, &tried, "c1"), ["orders/list"]);
    assert!(due(&listed, false, &[], &tried, "c1").is_empty());
    tried.insert("orders/list@c1".to_owned());
    assert!(due(&listed, false, &awaited, &tried, "c1").is_empty());
    assert_eq!(due(&listed, false, &awaited, &tried, "c2"), ["orders/list"]);
    assert_eq!(screen_of(".openidea/design/built/orders/list.usual.html").as_deref(), Some("orders/list"));
    assert_eq!(screen_of(".openidea/design/next/orders/list.usual.html"), None);
}

// ---------------------------------------------------------------------------------------------
// Pictures

#[tokio::test]
async fn a_picture_goes_on_built_when_its_candidate_has_landed() {
    let shop = shop().await;
    let action = FactoryAction::DesignBuiltBySet { by: DesignBuiltBy::Pictures, capture: None };
    shop.act(action).await.unwrap();
    super::super::filled(&shop.factory, &shop.paths).await.unwrap();
    let log = |text: &str| text.as_bytes().to_vec();
    let first = shop.factory.keep_proof(log("3 orders\n"), "text/plain").await.unwrap();
    let second = shop.factory.keep_proof(log("0 orders\n"), "text/plain").await.unwrap();
    let picture = |state: &str, proof: &str| DesignPicture {
        screen: "shop/orders".into(),
        state: state.into(),
        title: "Orders".into(),
        proof: proof.into(),
        task: 1,
        candidate: "A".into(),
    };
    let wait = async |all: Vec<DesignPicture>| {
        let with_task = |c: &mut ide_factory::Change<'_>| {
            let mut task = ide_factory::state::TaskRecord::new(1, "List orders", c.now_ms);
            task.card.state = TaskState::Building;
            task.card.candidate = Some("A".into());
            c.state.tasks.insert(1, task);
            all.into_iter().try_for_each(|p| engine::keep_picture(c, p))
        };
        shop.factory.record(with_task).await.unwrap();
    };
    let settle = || pictures::settle(&shop.factory, &shop.paths);
    let waiting = async || shop.factory.read(|s| s.design_local.pictures.len()).await.unwrap();
    let land = async |candidate: &'static str| {
        let landed = move |c: &mut ide_factory::Change<'_>| {
            c.state.tasks.get_mut(&1).unwrap().landing = Some(Landing {
                version: 1,
                commit: "c1".into(),
                branch: "main".into(),
                at_ms: 0.0,
                candidate: candidate.into(),
                rechecked: 0,
                suite_passed: None,
                suite_total: None,
                recovery_kept: false,
                unsteady: vec![],
                unchecked: vec![],
                built: false,
            });
            Ok(())
        };
        shop.factory.record(landed).await.unwrap();
    };

    wait(vec![picture("usual", &first)]).await;
    settle().await.unwrap();
    assert_eq!((waiting().await, shop.text("built/shop/orders.usual.html")), (1, None), "nothing has landed");
    land("A").await;
    settle().await.unwrap();
    assert_eq!(waiting().await, 0);
    assert!(shop.text("built/shop/orders.usual.html").unwrap().contains("3 orders"));
    let book = shop.book().await;
    assert!(book.pages.iter().any(|p| p.id == "shop" && p.own_styles));

    // A second state of the same screen leaves the first where it is.
    wait(vec![picture("empty", &second)]).await;
    land("A").await;
    settle().await.unwrap();
    assert!(shop.text("built/shop/orders.usual.html").unwrap().contains("3 orders"));
    assert!(shop.text("built/shop/orders.empty.html").unwrap().contains("0 orders"));

    // Another candidate landed: this picture shows something that never came.
    let there = shop.all();
    wait(vec![picture("late", &second)]).await;
    land("B").await;
    settle().await.unwrap();
    assert_eq!((waiting().await, shop.all()), (0, there));
}
