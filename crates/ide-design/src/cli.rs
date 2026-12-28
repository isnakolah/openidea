//! The command line of the design book: `openidea design`, `openidea-server design`, and this repository's
//! `pnpm design`.
//!
//! It works on the files of the checkout it stands in; the app takes the change in like one from git.
//! What it answers is read by agents: what was done, or what was refused and why.

use crate::draw::{
    self, BecomesInput, CaptionInput, DrawInput, EntryInput, PageInput, ReadInput, RowInput, StateInput,
};
use crate::{DesignBook, DesignBuiltBy, DesignScreen, DesignShelf, FOLDER, Shared, Spot, private, screens};
use ide_core::{CancellationToken, IdeError, IdeResult};
use std::io::{Read as _, Write};
use std::path::{Path, PathBuf};

const USAGE: &str = "\
usage: {name} <command> [options]

  list [words]                       pages, where they stand, frames
  read <page | page/frame[/state]>   a page, or the outline of a drawing
       --part <selector> | --text <text> | --find <text> | --diff | --whole
  styles <class>                     the rules of a class and its source file
  copy <spot> --page <id or title> [--all-states] [--title T] [--option A]
  change <spot> --edits <file or -> [--css <file>] [--as <title of a new state>]
       edits: [{\"at\": \".a__b\", \"after\": \"<p>…</p>\"}, {\"text\": \"Old\", \"to\": \"New\"}]
       one of replace, inside, before, after, remove, to, add and drop, attribute and value
  new --page P --title T --size 980x40 --parts <file or -> [--box <classes>] [--css <file>]
       [--becomes page/frame] [--state T] [--option A]
       parts: a list of markup and {\"from\": \"page/frame\", \"part\": \".a__b\"}
  page [<id>] [--title T] [--group G] [--story TEXT] [--part T] [--row T --frames a,b] [--caption TEXT --frame f]
       [--becomes page/frame --frame f] [--rename-state f/s --to T] [--entry NAME --frame f [--kind screen]]
       [--remove [f | f/s]]
  show <spot> [--out <file>]         one whole document to look at
  canvas <page> --out <folder>       boards for a Claude Design canvas
  screens                            the screens the browser captures
  screens add <page/frame> --title T --page P --address /orders [--width 1280] [--group G]
       more states, steps and parts: edit the file it names
  foundations                        reads colours, type and spacing from the project's code
       --from <folder>               the code is there, and not around the book
  check                              whether the app will take the book
  fix                                writes every file in its one form
  take <folder> --shelf built|next [--only page/frame,…]

  --root <folder>                    the project; else the one around this folder
";

/// Runs one command and answers the exit code. `name` is what help and errors call it, `openidea design`.
pub fn run(args: Vec<String>, name: &str) -> i32 {
    run_to(args, name, &mut std::io::stdout(), &mut std::io::stderr())
}

/// As [`run`], with the answer in `out` and what went wrong in `err`.
pub fn run_to(args: Vec<String>, name: &str, out: &mut dyn Write, err: &mut dyn Write) -> i32 {
    let mut to = To { name, out, err };
    match answer(args, &mut to) {
        Ok(true) => 0,
        Ok(false) => 1,
        Err(e) => {
            to.warn(&e.message);
            1
        }
    }
}

/// Where the answer goes.
struct To<'a> {
    name: &'a str,
    out: &'a mut dyn Write,
    err: &'a mut dyn Write,
}

impl To<'_> {
    /// A reader that stopped listening (`| head`) is no reason to fail loudly.
    fn say(&mut self, text: &str) -> IdeResult<()> {
        match self.out.write_all(text.as_bytes()).and_then(|()| self.out.flush()) {
            Err(e) if e.kind() == std::io::ErrorKind::BrokenPipe => Ok(()),
            done => Ok(done?),
        }
    }

    fn warn(&mut self, text: &str) {
        // Nobody is left to be told.
        let _ = writeln!(self.err, "{text}");
    }
}

/// Options that stand alone.
const FLAGS: &[&str] = &["diff", "whole", "all-states", "help"];

#[derive(Default)]
struct Args {
    /// What the command line is called.
    name: String,
    plain: Vec<String>,
    options: Vec<(String, String)>,
}

impl Args {
    fn read(args: Vec<String>, name: &str) -> IdeResult<Self> {
        let mut out = Self { name: name.to_owned(), ..Self::default() };
        let mut args = args.into_iter().peekable();
        while let Some(arg) = args.next() {
            let Some(name) = arg.strip_prefix("--").filter(|name| !name.is_empty()) else {
                out.plain.push(arg);
                continue;
            };
            let (name, value) = match name.split_once('=') {
                Some((name, value)) => (name.to_owned(), value.to_owned()),
                None if FLAGS.contains(&name) => (name.to_owned(), String::new()),
                // `page <id> --remove` alone removes the page.
                None if name == "remove" && args.peek().is_none_or(|next| next.starts_with("--")) => {
                    (name.to_owned(), String::new())
                }
                None => {
                    let value = args.next().ok_or_else(|| IdeError::invalid(format!("--{name} needs a value")))?;
                    (name.to_owned(), value)
                }
            };
            out.options.push((name, value));
        }
        Ok(out)
    }

    fn take(&mut self, name: &str) -> Option<String> {
        let at = self.options.iter().position(|(n, _)| n == name)?;
        Some(self.options.remove(at).1)
    }

    fn flag(&mut self, name: &str) -> bool {
        self.take(name).is_some()
    }

    fn need(&mut self, name: &str) -> IdeResult<String> {
        let help = &self.name;
        let missing = IdeError::invalid(format!("Say --{name}. `{help} --help` has an example"));
        self.take(name).ok_or(missing)
    }

    /// The one thing the command is about.
    fn one(&mut self, what: &str) -> IdeResult<String> {
        if self.plain.is_empty() {
            return Err(IdeError::invalid(format!("Say which {what}")));
        }
        Ok(self.plain.remove(0))
    }

    /// Nothing may be left: a mistyped option must not go unnoticed.
    fn done(&self) -> IdeResult<()> {
        match (self.options.first(), self.plain.first()) {
            (Some((name, _)), _) => Err(IdeError::invalid(format!("This command has no --{name}"))),
            (None, Some(word)) => Err(IdeError::invalid(format!("\"{word}\" is one word too many"))),
            (None, None) => Ok(()),
        }
    }
}

/// Answers whether all is well; the finding of a check is not an error.
fn answer(args: Vec<String>, to: &mut To<'_>) -> IdeResult<bool> {
    let mut args = Args::read(args, to.name)?;
    if args.flag("help") || args.plain.is_empty() {
        to.say(&USAGE.replace("{name}", to.name))?;
        return Ok(true);
    }
    let root = match args.take("root") {
        Some(root) => PathBuf::from(root),
        None => project()?,
    };
    let command = args.plain.remove(0);
    match command.as_str() {
        "list" => {
            let query = Some(args.plain.join(" ")).filter(|q| !q.is_empty());
            args.plain.clear();
            args.done()?;
            let book = book(&root, to)?;
            to.say(&draw::list_text(&book, query.as_deref()))?;
        }
        "read" => {
            let asked = ReadInput {
                at: Some(args.one("page or drawing")?),
                part: args.take("part"),
                text: args.take("text"),
                find: args.take("find"),
                diff: args.flag("diff"),
                whole: args.flag("whole"),
                ..ReadInput::default()
            };
            args.done()?;
            let book = book(&root, to)?;
            to.say(&draw::read_text(&root, &book, &Shared::read(&root)?, &asked)?)?;
        }
        "styles" => {
            let asked = ReadInput { styles: Some(args.one("class")?), ..ReadInput::default() };
            args.done()?;
            let book = book(&root, to)?;
            to.say(&draw::read_text(&root, &book, &Shared::read(&root)?, &asked)?)?;
        }
        "copy" => {
            let asked = DrawInput {
                copy: Some(args.one("drawing")?),
                page: Some(args.need("page")?),
                states: args.flag("all-states").then(|| "all".to_owned()),
                title: args.take("title"),
                option: args.take("option"),
                ..DrawInput::default()
            };
            args.done()?;
            drawn(&root, &asked, to)?;
        }
        "change" => {
            let at = Some(args.one("drawing")?);
            let edits = args.take("edits").map(|file| input(&file)).transpose()?;
            let edits = edits.map(|text| json(&text, "edits")).transpose()?.unwrap_or_default();
            let asked =
                DrawInput { at, edits, css: css(&mut args)?, as_state: args.take("as"), ..DrawInput::default() };
            args.done()?;
            drawn(&root, &asked, to)?;
        }
        "new" => {
            let (width, height) = size(&args.need("size")?)?;
            let parts = input(&args.need("parts")?)?;
            let (html, parts) = if parts.trim_start().starts_with('<') {
                (Some(parts), Vec::new())
            } else {
                (None, json(&parts, "parts")?)
            };
            let asked = DrawInput {
                new: Some(args.need("title")?),
                page: Some(args.need("page")?),
                width: Some(width),
                height: Some(height),
                html,
                parts,
                around: args.take("box"),
                css: css(&mut args)?,
                becomes: args.take("becomes"),
                state: args.take("state"),
                option: args.take("option"),
                ..DrawInput::default()
            };
            args.done()?;
            drawn(&root, &asked, to)?;
        }
        "page" => {
            let asked = page_input(&mut args)?;
            args.done()?;
            let arranged = draw::arrange(&root, &book(&root, to)?, &asked)?;
            arranged.apply(&root)?;
            to.say(&format!("{}\n", arranged.said))?;
        }
        "show" => {
            let spot: Spot = args.one("drawing")?.parse()?;
            let out = args.take("out").map(PathBuf::from);
            args.done()?;
            show(&root, &spot, out, to)?;
        }
        "canvas" => {
            let page = args.one("page")?;
            let out = PathBuf::from(args.need("out")?);
            args.done()?;
            let written = crate::canvas(&root, &page, &out)?;
            to.say(&format!("{} boards and canvas.json in {}\n", written.len() - 1, out.display()))?;
        }
        "screens" => {
            if args.plain.first().is_some_and(|word| word == "add") {
                args.plain.remove(0);
                add_screen(&root, &mut args, to)?;
            } else {
                args.done()?;
                let book = book(&root, to)?;
                to.say(&screens_text(&book))?;
            }
        }
        "foundations" => {
            let code = args.take("from").map_or_else(|| root.clone(), PathBuf::from);
            args.done()?;
            let filled = crate::foundations::fill(&root, &code, &CancellationToken::new())?;
            to.say(&filled.told())?;
        }
        "check" => {
            args.done()?;
            return check(&root, to);
        }
        "fix" => {
            args.done()?;
            let changed = crate::fix(&root)?;
            for path in &changed {
                to.say(&format!("{path}\n"))?;
            }
            to.say(&format!("{} files put in the written form.\n", changed.len()))?;
        }
        "take" => {
            let drop = PathBuf::from(args.one("folder")?);
            let shelf = match args.need("shelf")?.as_str() {
                "built" => DesignShelf::Built,
                "next" => DesignShelf::Next,
                _ => return Err(IdeError::invalid("--shelf is built or next")),
            };
            let only = args.take("only").map(|only| listed(&only));
            args.done()?;
            let taken = crate::take(&root, &drop, shelf, only.as_deref())?;
            to.say(&taken.told())?;
            return Ok(taken.refused.is_empty());
        }
        other => return Err(IdeError::invalid(format!("There is no command \"{other}\". See `{} --help`", to.name))),
    }
    Ok(true)
}

/// The folder around this one that has a design book, else the one that is a checkout.
fn project() -> IdeResult<PathBuf> {
    let here = std::env::current_dir()?;
    let with = |inside: &str| here.ancestors().find(|folder| folder.join(inside).exists()).map(Path::to_path_buf);
    Ok(with(FOLDER).or_else(|| with(".git")).unwrap_or_else(|| here.clone()))
}

fn book(root: &Path, to: &mut To<'_>) -> IdeResult<DesignBook> {
    let read = crate::read(root)?;
    let book = read.ok_or_else(|| IdeError::not_found(format!("There is no design book here ({FOLDER})")))?.book;
    for trouble in &book.trouble {
        to.warn(&format!("{}: {}", trouble.path, trouble.text));
    }
    Ok(book)
}

fn drawn(root: &Path, asked: &DrawInput, to: &mut To<'_>) -> IdeResult<()> {
    let book = book(root, to)?;
    let plan = asked.plan(root, &book)?;
    // It compares with what is there, so before it is written.
    let text = draw::plan_text(root, &book, &Shared::read(root)?, &plan)?;
    draw::apply(root, &book, &plan)?;
    to.say(&text)
}

/// A file's text, or what is typed or piped in for `-`.
fn input(file: &str) -> IdeResult<String> {
    if file == "-" {
        let mut text = String::new();
        std::io::stdin().read_to_string(&mut text)?;
        return Ok(text);
    }
    std::fs::read_to_string(file).map_err(|e| IdeError::invalid(format!("{file}: {e}")))
}

fn json<T: serde::de::DeserializeOwned>(text: &str, what: &str) -> IdeResult<T> {
    serde_json::from_str(text).map_err(|e| IdeError::invalid(format!("The {what} can't be read: {e}")))
}

fn css(args: &mut Args) -> IdeResult<Option<String>> {
    args.take("css").map(|file| input(&file)).transpose()
}

fn size(text: &str) -> IdeResult<(f64, f64)> {
    let sides = text.split_once(['x', '×']).and_then(|(w, h)| Some((w.trim().parse().ok()?, h.trim().parse().ok()?)));
    sides.ok_or_else(|| IdeError::invalid("A size is written 980x40"))
}

fn listed(text: &str) -> Vec<String> {
    text.split(',').map(str::trim).filter(|item| !item.is_empty()).map(str::to_owned).collect()
}

fn page_input(args: &mut Args) -> IdeResult<PageInput> {
    let page = if args.plain.is_empty() { None } else { Some(args.plain.remove(0)) };
    let mut asked = PageInput {
        page,
        title: args.take("title"),
        group: args.take("group"),
        story: args.take("story"),
        part: args.take("part"),
        ..PageInput::default()
    };
    if let Some(title) = args.take("row") {
        asked.row = Some(RowInput { title, frames: args.take("frames").map(|f| listed(&f)).unwrap_or_default() });
    }
    let frame = args.take("frame");
    let named = || frame.clone().ok_or_else(|| IdeError::invalid("Say which frame with --frame"));
    if let Some(text) = args.take("caption") {
        asked.caption = Some(CaptionInput { frame: named()?, text });
    }
    if let Some(screen) = args.take("becomes") {
        asked.becomes = Some(BecomesInput { frame: named()?, screen });
    }
    if let Some(name) = args.take("entry") {
        asked.entry = Some(EntryInput { frame: named()?, name, kind: args.take("kind") });
    }
    if let Some(state) = args.take("rename-state") {
        asked.rename_state = Some(StateInput { state, title: args.need("to")? });
    }
    asked.remove = match args.take("remove") {
        Some(all) if all.is_empty() => {
            Some(asked.page.clone().ok_or_else(|| IdeError::invalid("Say which page to remove"))?)
        }
        other => other,
    };
    Ok(asked)
}

fn show(root: &Path, spot: &Spot, out: Option<PathBuf>, to: &mut To<'_>) -> IdeResult<()> {
    let book = book(root, to)?;
    let html = crate::drawing(root, spot)?;
    let frame = book.frames.iter().find(|f| f.id == spot.frame_id());
    let page = book.pages.iter().find(|p| p.id == spot.page);
    let (Some(frame), Some(page)) = (frame, page) else {
        return Err(IdeError::not_found(format!("The design book has no drawing {spot}")));
    };
    let state = match &spot.state {
        Some(id) => frame.states.iter().find(|s| s.id == *id),
        None => frame.states.first(),
    };
    let size =
        (state.and_then(|s| s.width).unwrap_or(frame.width), state.and_then(|s| s.height).unwrap_or(frame.height));
    let document = crate::compose(root, &Shared::read(root)?, page, &html, size)?;
    let file = out.unwrap_or_else(|| {
        let name = state.map_or("", |s| s.id.as_str());
        // A project without such a folder keeps nothing of it.
        let target = root.join("target");
        let folder = if target.is_dir() { target } else { std::env::temp_dir() };
        folder.join("design-show").join(format!("{}.{}.{name}.html", spot.page, spot.frame))
    });
    if let Some(folder) = file.parent().filter(|folder| !folder.as_os_str().is_empty()) {
        std::fs::create_dir_all(folder)?;
    }
    std::fs::write(&file, document).map_err(|e| IdeError::invalid(format!("{}: {e}", file.display())))?;
    to.say(&format!("{} ({}×{})\n", file.display(), size.0, size.1))
}

fn no_list(book: &DesignBook) -> Option<String> {
    let who = match book.built_by {
        DesignBuiltBy::Browser => return None,
        DesignBuiltBy::Pictures => "holds the Tester's pictures",
        DesignBuiltBy::Command => "is written by the project's own command",
    };
    Some(format!("There is no list of screens: `built/` {who}."))
}

fn screens_text(book: &DesignBook) -> String {
    if let Some(why) = no_list(book).filter(|_| book.screens.is_empty()) {
        return why + "\n";
    }
    if book.screens.is_empty() {
        return "The list of screens is empty.\n".into();
    }
    let line = |s: &DesignScreen| {
        if s.problem.is_some() {
            return format!("{}: can't be read\n", s.id);
        }
        let states: Vec<&str> = s.states.iter().map(|state| state.id.as_str()).collect();
        format!("{} \"{}\" on \"{}\", {}, {} wide: {}\n", s.id, s.title, s.page, s.address, s.width, states.join(", "))
    };
    book.screens.iter().map(line).collect()
}

fn add_screen(root: &Path, args: &mut Args, to: &mut To<'_>) -> IdeResult<()> {
    let id = args.one("screen, page/frame")?;
    let width = args.take("width").map(|width| {
        width.trim_end_matches("px").parse::<f64>().map_err(|_| IdeError::invalid("--width is a number of pixels"))
    });
    let screen = DesignScreen {
        title: args.need("title")?,
        page: args.need("page")?,
        group: args.take("group"),
        address: args.need("address")?,
        width: width.transpose()?.unwrap_or(screens::USUAL_WIDTH),
        states: vec![screens::usual_state()],
        id,
        ..DesignScreen::default()
    };
    args.done()?;
    let book = book(root, to)?;
    if let Some(why) = no_list(&book) {
        return Err(IdeError::invalid(why));
    }
    let file = format!("{FOLDER}/screens/{}.json", screen.id);
    if book.screens.iter().any(|s| s.id == screen.id) {
        return Err(IdeError::invalid(format!("The list has {} already. Edit {file}", screen.id)));
    }
    screens::put(root, &screen)?;
    to.say(&format!("Added {}: {file}. The next capture draws it.\n", screen.id))
}

fn check(root: &Path, to: &mut To<'_>) -> IdeResult<bool> {
    let words = private::listed()?;
    let findings = crate::check(root, words.as_deref().unwrap_or_default())?;
    for finding in &findings {
        to.say(&format!("{finding}\n"))?;
    }
    let bad = findings.iter().filter(|f| f.bad).count();
    to.say(&format!("{bad} to mend, {} warnings.\n", findings.len() - bad))?;
    if words.is_none() {
        to.say(&format!("No private list ({}): only the patterns were looked for.\n", private::LIST))?;
    }
    Ok(bad == 0)
}
