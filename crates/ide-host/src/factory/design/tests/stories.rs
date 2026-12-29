use super::super::approvals::{load as approvals, story};
use super::*;
use ide_factory::{DesignApprove, DesignApproveRequest, DesignLeftOutWhy, DesignStanding, DesignState};

const STORY: &str = "As a guest, I want my money back, so that I order again.";
const APPROVALS: &str = "design-approvals.json";

/// A project with a design book and no factory.
fn project() -> (tempfile::TempDir, FactoryPaths) {
    let dir = tempfile::tempdir().unwrap();
    let base = ide_core::canonicalize(dir.path()).unwrap();
    let paths = FactoryPaths { root: base.join("shop"), data: base.join("data") };
    for (path, text) in &files() {
        put(&paths.root, path, text);
    }
    (dir, paths)
}

fn refunds(id: &str) -> DesignApproveRequest {
    DesignApproveRequest {
        id: id.into(),
        approve: DesignApprove { groups: vec!["shop".into()], ..DesignApprove::default() },
    }
}

async fn shown(paths: &FactoryPaths) -> DesignPage {
    let source = Source::files(paths).await.unwrap().unwrap();
    let book = read(source, paths, None).await.unwrap().book.unwrap();
    book.pages.into_iter().find(|p| p.id == "refunds").unwrap()
}

/// Nobody begins what is approved.
async fn pause(factory: &Factory) {
    factory.act(Actor::Person, request(FactoryAction::Pause { reason: None })).await.unwrap();
}

async fn started(paths: &FactoryPaths) -> Factory {
    let factory = Factory::activate(paths.clone(), crate::factory::on_word::tests::setup()).await.unwrap();
    pause(&factory).await;
    start(&factory, paths, CancellationToken::new()).await.unwrap();
    factory
}

async fn stories(factory: &Factory) -> Vec<(String, u32)> {
    let all = |s: &ide_factory::State| {
        let all = s.design_local.stories.iter().map(|one| (one.approval.clone(), one.task));
        all.collect::<Vec<_>>()
    };
    let (told, tasks) = factory.read(|s| (all(s), s.tasks.len())).await.unwrap();
    assert_eq!(told.len(), tasks, "every task is one of the stories");
    told
}

#[tokio::test]
async fn an_approval_without_a_factory_is_kept_and_taken_back() {
    let (_dir, paths) = project();
    let source = Source::files(&paths).await.unwrap().unwrap();
    let before = read(source, &paths, None).await.unwrap().stamp;
    let made = approve(None, &paths, refunds("one")).await.unwrap();
    assert!(made.kept && made.left_out.is_empty());
    let [kept] = made.stories.as_slice() else { panic!("{made:?}") };
    assert_eq!((kept.approval.as_str(), kept.title.as_str(), kept.number), ("one", "Shop", None));
    assert_eq!(kept.designs, ["refunds"]);
    assert_eq!(approve(None, &paths, refunds("one")).await.unwrap(), made, "the same request again");

    let page = shown(&paths).await;
    let approval = page.approval.unwrap();
    assert_eq!((page.standing, page.task, approval.story), (Some(DesignStanding::Task), None, None));
    assert!(approval.kept && approval.can_take_back && approval.by.as_deref() == Some("You"));
    let source = Source::files(&paths).await.unwrap().unwrap();
    assert_ne!(read(source, &paths, Some(&before)).await.unwrap().stamp, before);
    let book = std::fs::read_to_string(paths.root.join(FOLDER).join(JSON)).unwrap();
    assert_eq!(book, PAGE, "nothing of it is in the book");

    let twice = approve(None, &paths, refunds("two")).await.unwrap_err();
    assert_eq!(twice.message, "This design is approved already.");
    let again = take_back(None, &paths, "one".into()).await.unwrap().again;
    assert_eq!((again.groups, again.pages), (vec!["shop".to_owned()], vec!["refunds".to_owned()]));
    assert!(!paths.data.join(APPROVALS).exists());
    assert!(shown(&paths).await.approval.is_none());
    assert!(take_back(None, &paths, "one".into()).await.is_err());
}

#[tokio::test]
async fn the_story_of_a_group_is_written_without_a_factory() {
    let (_dir, paths) = project();
    set_story(None, &paths, "shop".into(), format!("  {STORY}\n")).await.unwrap();
    let book = || ide_design::read(&paths.root).unwrap().unwrap().book;
    assert_eq!(book().groups[0].story.as_deref(), Some(STORY));
    set_story(None, &paths, "shop".into(), String::new()).await.unwrap();
    assert_eq!(book().groups[0].story, None);
    assert!(set_story(None, &paths, "gone".into(), STORY.into()).await.is_err());

    let git = paths.root.join(".git");
    std::fs::create_dir_all(&git).unwrap();
    std::fs::write(git.join("MERGE_HEAD"), "").unwrap();
    assert!(set_story(None, &paths, "shop".into(), STORY.into()).await.is_err());
}

const OPTIONS: &str = r#"{
  "title": "Refund an Order", "group": "shop", "place": 10,
  "frames": [
    { "id": "bar", "title": "In the bar", "option": "A", "entry": "bar", "x": 0, "y": 0, "width": 980, "height": 40,
      "states": [{ "id": "usual", "title": "Usual" }] },
    { "id": "menu", "title": "In the menu", "option": "B", "entry": "menu", "x": 0, "y": 80, "width": 980,
      "height": 40, "states": [{ "id": "usual", "title": "Usual" }] }
  ],
  "choice": {
    "question": "Where does Refund go?",
    "options": [{ "letter": "A", "title": "In the bar" }, { "letter": "B", "title": "In the menu" }]
  }
}
"#;

/// The same project, with a page that asks which of two designs is built.
fn asking() -> (tempfile::TempDir, FactoryPaths) {
    let (dir, paths) = project();
    put(&paths.root, JSON, OPTIONS);
    put(&paths.root, "next/refunds/menu.usual.html", &bar("More"));
    let entries = "[\n  {\"id\": \"bar\", \"name\": \"Bar\", \"state\": \"proposed\"},\n  \
                   {\"id\": \"menu\", \"name\": \"Menu\", \"state\": \"proposed\"}\n]\n";
    put(&paths.root, "entries/components.json", entries);
    (dir, paths)
}

async fn picks(paths: &FactoryPaths, option: &str, note: Option<&str>) -> IdeResult<()> {
    choose(None, paths, "refunds".into(), option.into(), note.map(Into::into)).await
}

fn chosen(page: &DesignPage) -> Option<&str> {
    page.choice.as_ref().unwrap().chosen.as_deref()
}

#[tokio::test]
async fn an_option_is_chosen_without_a_factory_and_another_one_instead() {
    let (_dir, paths) = asking();
    let refused = approve(None, &paths, refunds("one")).await.unwrap_err();
    assert_eq!(refused.message, "Choose an option first.");
    let settings = std::fs::read(paths.root.join(FOLDER).join("book.json")).unwrap();

    picks(&paths, "B", Some(" Keep the icon. ")).await.unwrap();
    let page = shown(&paths).await;
    let choice = page.choice.as_ref().unwrap();
    assert_eq!((choice.state, chosen(&page)), (ide_factory::ChoiceState::Chosen, Some("B")));
    assert_eq!((choice.by.as_deref(), choice.note.as_deref()), (Some("You"), Some("Keep the icon.")));
    assert_eq!(page.standing, Some(DesignStanding::Chosen));
    let book = || ide_design::read(&paths.root).unwrap().unwrap().book;
    let noted: Vec<_> = book().comments.into_iter().filter(|c| c.messages[0].by == "You").collect();
    let [note] = noted.as_slice() else { panic!("{noted:?}") };
    assert_eq!((note.frame.as_deref(), note.messages[0].text.as_str()), (Some("refunds/menu"), "Keep the icon."));
    let state = |id: &str| book().entries.into_iter().find(|e| e.id == id).unwrap().state;
    assert_eq!((state("menu"), state("bar")), (DesignState::InUse, DesignState::Retired));
    assert_eq!(std::fs::read(paths.root.join(FOLDER).join("book.json")).unwrap(), settings);

    picks(&paths, "A", None).await.unwrap();
    assert_eq!(chosen(&shown(&paths).await), Some("A"));
    assert!(approve(None, &paths, refunds("one")).await.unwrap().kept, "nothing is in the way any more");
}

#[tokio::test]
async fn a_refused_choice_says_why_and_writes_nothing() {
    let (_dir, paths) = asking();
    let file = paths.root.join(FOLDER).join(JSON);
    assert_eq!(picks(&paths, "D", None).await.unwrap_err().message, "There is no design D here");
    let gone = choose(None, &paths, "gone".into(), "A".into(), None).await.unwrap_err();
    assert_eq!(gone.message, "There is no page gone");
    let git = paths.root.join(".git");
    std::fs::create_dir_all(&git).unwrap();
    std::fs::write(git.join("MERGE_HEAD"), "").unwrap();
    assert!(picks(&paths, "A", None).await.is_err());
    std::fs::remove_file(git.join("MERGE_HEAD")).unwrap();
    assert_eq!(std::fs::read_to_string(&file).unwrap(), OPTIONS);
    put(&paths.root, JSON, PAGE);
    assert_eq!(picks(&paths, "A", None).await.unwrap_err().message, "There is nothing to choose on this page");
}

#[tokio::test]
async fn a_factory_that_starts_later_has_the_choice() {
    let (_dir, paths) = asking();
    picks(&paths, "B", Some("Keep the icon.")).await.unwrap();
    let factory = started(&paths).await;
    let page = |s: &ide_factory::State| s.design.pages.iter().find(|p| p.id == "refunds").unwrap().clone();
    let known = factory.read(page).await.unwrap();
    assert_eq!(chosen(&known), Some("B"));
    assert!(!ide_factory::design::waits(&known), "it does not ask again");
    drop(factory);

    // One that was turned off and starts again takes the later choice over its own record.
    picks(&paths, "A", None).await.unwrap();
    let factory = Factory::open(paths.clone()).await.unwrap().unwrap();
    start(&factory, &paths, CancellationToken::new()).await.unwrap();
    assert_eq!(chosen(&factory.read(page).await.unwrap()), Some("A"));
    assert_eq!(chosen(&shown(&paths).await), Some("A"), "the files keep it");

    choose(Some(&factory), &paths, "refunds".into(), "B".into(), None).await.unwrap();
    assert_eq!(chosen(&shown(&paths).await), Some("B"), "with a factory it goes through the record");
}

#[tokio::test]
async fn a_kept_approval_is_a_story_once_the_factory_starts() {
    let (_dir, paths) = project();
    approve(None, &paths, refunds("one")).await.unwrap();
    // The sentence is the one of the moment the factory starts.
    set_story(None, &paths, "shop".into(), STORY.into()).await.unwrap();
    let factory = started(&paths).await;
    let made = stories(&factory).await;
    let [(approval, id)] = made.as_slice() else { panic!("{made:?}") };
    assert_eq!(approval, "one");
    let goal = factory.task(*id).await.unwrap().goal;
    assert_eq!(goal, STORY);
    assert!(!paths.data.join(APPROVALS).exists());
    let page = std::fs::read_to_string(paths.root.join(FOLDER).join(JSON)).unwrap();
    assert!(page.contains("\"task\""), "the files say that it is taken: {page}");

    start(&factory, &paths, CancellationToken::new()).await.unwrap();
    assert_eq!(stories(&factory).await, made);
}

#[tokio::test]
async fn a_factory_that_stops_before_the_approval_is_cleared_makes_its_story_once() {
    let (_dir, paths) = project();
    approve(None, &paths, refunds("one")).await.unwrap();
    let kept = approvals(&paths.data).unwrap();
    let factory = started(&paths).await;
    let made = stories(&factory).await;
    assert_eq!(made.len(), 1);
    drop(factory);
    // As it is when it stopped in between: the story is on record, and the approval still in its file.
    std::fs::write(paths.data.join(APPROVALS), serde_json::to_vec(&kept).unwrap()).unwrap();
    let factory = Factory::open(paths.clone()).await.unwrap().unwrap();
    assert!(factory.is_writer().await);
    start(&factory, &paths, CancellationToken::new()).await.unwrap();
    assert_eq!(stories(&factory).await, made, "not two, and not none");
    assert!(approvals(&paths.data).unwrap().is_empty());

    // Taken back in between, it does not come again either.
    assert!(take_back(Some(&factory), &paths, "one".into()).await.is_ok());
    std::fs::write(paths.data.join(APPROVALS), serde_json::to_vec(&kept).unwrap()).unwrap();
    assert_eq!(story(&factory, &kept[0]).await.unwrap(), None);
    start(&factory, &paths, CancellationToken::new()).await.unwrap();
    assert_eq!(stories(&factory).await, made);
}

#[tokio::test]
async fn with_a_factory_a_story_is_approved_and_taken_back() {
    let shop = Shop::new().await;
    pause(&shop.factory).await;
    set_story(Some(&shop.factory), &shop.paths, "shop".into(), STORY.into()).await.unwrap();
    assert!(shop.text("book.json").unwrap().contains(STORY));
    let made = approve(Some(&shop.factory), &shop.paths, refunds("one")).await.unwrap();
    let number = made.stories[0].number.unwrap();
    assert!(!made.kept && made.left_out.is_empty());
    assert_eq!(approve(Some(&shop.factory), &shop.paths, refunds("one")).await.unwrap(), made);
    let more = approve(Some(&shop.factory), &shop.paths, refunds("two")).await.unwrap_err();
    assert_eq!(more.message, format!("#{number} builds this design already."));

    let book = read(&shop.factory, &shop.paths, None).await.unwrap().book.unwrap();
    let page = book.pages.iter().find(|p| p.id == "refunds").unwrap();
    assert_eq!(page.approval.as_ref().unwrap().story, Some(number));
    let again = take_back(Some(&shop.factory), &shop.paths, "one".into()).await.unwrap().again;
    let approve_again = DesignApproveRequest { id: "three".into(), approve: again };
    let made = approve(Some(&shop.factory), &shop.paths, approve_again).await.unwrap();
    assert_ne!(made.stories[0].number, Some(number));
    assert!(!shop.paths.data.join(APPROVALS).exists());
}

#[tokio::test]
async fn what_can_not_be_approved_is_told_without_a_factory_too() {
    let (_dir, paths) = project();
    let empty = r#"{ "title": "Coupons", "group": "shop", "place": 20, "frames": [] }"#;
    put(&paths.root, "next/coupons/page.json", empty);
    let made = approve(None, &paths, refunds("one")).await.unwrap();
    let left: Vec<_> = made.left_out.iter().map(|l| (l.page.as_str(), l.why)).collect();
    assert_eq!(left, [("coupons", DesignLeftOutWhy::NoDrawing)]);
}

#[test]
fn an_agent_changes_the_story_and_the_parts_of_a_group() {
    let (_dir, paths) = project();
    let before = ide_design::read(&paths.root).unwrap().unwrap().book;
    let ask = |book: &DesignBook, asked: serde_json::Value| {
        let asked: PageInput = serde_json::from_value(asked).unwrap();
        arrange(&paths.root, book, &asked).unwrap().book
    };
    let after = ask(&before, serde_json::json!({ "page": "refunds", "story": STORY, "part": "Bar" }));
    let actions = arranging(&before, &after);
    let [FactoryAction::DesignGroups { groups }, FactoryAction::DesignPageChange { change, .. }] = actions.as_slice()
    else {
        panic!("{actions:?}")
    };
    assert_eq!((groups[0].story.as_deref(), groups[0].parts[0].title.as_str()), (Some(STORY), "Bar"));
    assert_eq!(change.part.as_ref(), Some(&groups[0].parts[0].id));
    let none = ask(&after, serde_json::json!({ "page": "refunds", "story": "" }));
    let actions = arranging(&after, &none);
    assert!(actions.iter().any(|a| matches!(a, FactoryAction::DesignStory { story, .. } if story.is_empty())));
}
