//! The book as the app, the tools and the command line see it. No drawing is in here: a state names
//! its drawing's digest, and [`crate::drawing`] reads it.
//!
//! Times are milliseconds since the epoch.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use specta::Type;
use std::collections::BTreeMap;

/// How the screens see a time or a size: never NaN, so not `number | null` as an `f64` would be.
type Num = u32;

macro_rules! ipc {
    ($(#[$m:meta])* enum $name:ident { $($body:tt)* }) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, Type)]
        $(#[$m])*
        #[serde(rename_all = "camelCase")]
        pub enum $name { $($body)* }
    };
    ($(#[$m:meta])* struct $name:ident { $($(#[$f:meta])* $field:ident: $ty:ty),* $(,)? }) => {
        #[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
        $(#[$m])*
        #[serde(rename_all = "camelCase")]
        pub struct $name { $($(#[$f])* pub $field: $ty),* }
    };
}

ipc! {
    #[derive(Default)]
    enum DesignShelf {
        /// What the product looks like now. Only the capture writes it.
        Built,
        /// Coming Next.
        #[default]
        Next,
    }
}
ipc! { enum DesignKind { Colour, Type, Spacing, Component, Screen, Asset } }

ipc! {
    /// What the reading of the project's code left out of one kind.
    struct DesignFoundationsLeft {
        kind: DesignKind,
        /// Over the limit: those the code uses least.
        left: u32,
        /// The privacy scan stopped them.
        withheld: u32,
    }
}
ipc! { enum DesignState { InUse, Proposed, Drawing, Retired } }
ipc! { #[derive(Default)] enum CommentState { #[default] Open, Drawing, Changed, Resolved } }
ipc! { enum ChoiceState { Open, Chosen } }
ipc! {
    /// How far a page of Coming Next is.
    enum DesignStanding { Drawn, Offered, Chosen, Task, Building, Built }
}
ipc! { enum LeftWhy { Built, Dropped } }
ipc! { enum DifferenceKind { Added, Removed, Moved, Text, Class, Style, Attribute, Icon, Rule, Picture } }

ipc! {
    /// Who draws the built side.
    #[derive(Default)]
    enum DesignBuiltBy {
        /// The IDE's own browser, from the list of screens.
        Browser,
        /// The Tester's proofs.
        #[default]
        Pictures,
        /// A command of the project, [`DesignBook::capture`].
        Command,
    }
}
ipc! { enum DesignScheme { Light, Dark } }

ipc! {
    #[derive(Default)]
    struct DesignBook {
        groups: Vec<DesignGroup>,
        entries: Vec<DesignEntry>,
        /// Both shelves, by the groups' order, place and title.
        pages: Vec<DesignPage>,
        /// In the order of their pages.
        frames: Vec<DesignFrame>,
        comments: Vec<DesignComment>,
        /// Pages that left Coming Next, newest first.
        left: Vec<DesignLeft>,
        #[serde(default)]
        built_by: DesignBuiltBy,
        /// `book.json` says so itself, so it goes on saying it.
        #[serde(default, skip_serializing_if = "no")]
        #[specta(skip)]
        built_said: bool,
        /// The project's command that writes the built side.
        capture: Option<String>,
        /// What the browser captures: `screens/`, by place and id.
        #[serde(default)]
        screens: Vec<DesignScreen>,
        #[serde(default)]
        opening: DesignOpening,
        /// Words the privacy scan accepts.
        samples: Vec<String>,
        /// The project's colours, type and spacing were read into the entries, also when it has none.
        #[serde(default, skip_serializing_if = "no")]
        foundations_read: bool,
        /// The kinds of which the project has more than the book took.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        foundations_left: Vec<DesignFoundationsLeft>,
        /// The lines of the tokens in their files, by entry. Only worked out to be shown.
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        token_lines: BTreeMap<String, u32>,
        trouble: Vec<DesignTrouble>,
        /// Who is on the canvas now, and where.
        present: Vec<DesignPresence>,
        /// Of this computer, newest last.
        history: Vec<DesignLine>,
        /// Fields of the files this version does not know, by `path#place`, to be written back.
        #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
        #[specta(skip)]
        unknown: BTreeMap<String, BTreeMap<String, Value>>,
    }
}
ipc! {
    /// A screen of the product the browser captures: `screens/<page>/<frame>.json`.
    #[derive(Default)]
    struct DesignScreen {
        /// `page/frame`, as on Built.
        id: String,
        title: String,
        /// Titles, as the group is.
        page: String,
        group: Option<String>,
        row: Option<String>,
        caption: Option<String>,
        #[specta(type = Option<Num>)]
        place: Option<f64>,
        /// Path and query only.
        address: String,
        /// Of the window.
        #[specta(type = Num)]
        width: f64,
        /// `None`: 800, and the whole page is drawn.
        #[specta(type = Option<Num>)]
        height: Option<f64>,
        /// Only this element is drawn.
        part: Option<DesignTarget>,
        states: Vec<DesignScreenState>,
        /// Why its file can't be read.
        problem: Option<String>,
    }
}
ipc! {
    /// What is left out is as the screen has it.
    #[derive(Default)]
    struct DesignScreenState {
        id: String,
        title: String,
        address: Option<String>,
        #[specta(type = Option<Num>)]
        width: Option<f64>,
        #[specta(type = Option<Num>)]
        height: Option<f64>,
        #[serde(default)]
        #[specta(type = Vec<DesignStepForm>)]
        steps: Vec<DesignStep>,
    }
}
ipc! {
    /// An element by what a screen reader calls it. `nth`, from 1, when several are called the same.
    #[derive(Default)]
    struct DesignTarget {
        role: String,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        nth: Option<u32>,
    }
}
/// [`DesignStep`] as it is written, for TypeScript: specta takes the fields of a variant apart in another way
/// than serde does.
#[derive(Serialize, Type)]
#[serde(rename = "DesignStep", tag = "do", rename_all = "camelCase")]
pub enum DesignStepForm {
    Click { role: String, name: String, nth: Option<u32> },
    Fill { role: String, name: String, nth: Option<u32>, text: String },
    Press { key: String },
    Wait { role: String, name: String, nth: Option<u32> },
}
/// What is done on a page before it is drawn.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "camelCase")]
pub enum DesignStep {
    Click(DesignTarget),
    Fill {
        #[serde(flatten)]
        target: DesignTarget,
        text: String,
    },
    Press {
        key: String,
    },
    Wait(DesignTarget),
}
ipc! {
    /// How every screen is opened: `screens/open.json`.
    #[derive(Default)]
    struct DesignOpening {
        /// The run configuration that serves the product.
        run: Option<String>,
        /// `None` until the first capture, which uses the IDE's theme and writes it down.
        scheme: Option<DesignScheme>,
        /// The moment the page believes it is, or `real`. `None`: the usual one.
        clock: Option<String>,
        /// Each state begins without cookies and storage.
        fresh: bool,
    }
}
ipc! {
    /// A feature: designs that belong together.
    #[derive(Default)]
    struct DesignGroup {
        id: String,
        title: String,
        /// Who wants this and why, in one sentence.
        #[serde(default)]
        story: Option<String>,
        /// Its parts, in order: the row titles of the feature's canvas.
        #[serde(default)]
        parts: Vec<DesignRow>,
    }
}
ipc! { struct DesignRow { id: String, title: String } }
ipc! {
    /// A file that could not be taken as it is. It is never written over.
    struct DesignTrouble {
        /// From the project's folder.
        path: String,
        page: Option<String>,
        text: String,
    }
}
ipc! { struct DesignLine { #[specta(type = Num)] at_ms: f64, text: String } }
ipc! {
    #[derive(Default)]
    struct DesignPage {
        id: String,
        shelf: DesignShelf,
        title: String,
        /// Without one the page stands under "Other".
        group: Option<String>,
        #[specta(type = Num)]
        place: f64,
        /// It brings its own look and does not use the product's sheets.
        own_styles: bool,
        rows: Vec<DesignRow>,
        choice: Option<DesignChoice>,
        task: Option<DesignTask>,
        /// How the running product looked beside the design, as last compared.
        built: Option<DesignBuilt>,
        /// `None` on Built. The factory works it out; it is never read from a file.
        standing: Option<DesignStanding>,
        /// This page is the other half of a conflict with that one.
        copy_of: Option<String>,
        /// Why its file can't be read. Nothing on it can be changed then.
        problem: Option<String>,
        /// Id of a part of its group.
        #[serde(default)]
        part: Option<String>,
        /// Worked out like `standing`, and in no file.
        #[serde(default)]
        approval: Option<DesignApproval>,
        /// Differences the last comparison left open. Worked out too.
        #[serde(default)]
        differences: u32,
    }
}
ipc! {
    /// That a page is to be built, as somebody said.
    struct DesignApproval {
        /// Names it when it is taken back.
        id: String,
        /// The story on the board; `None` while the approval is kept.
        story: Option<u32>,
        /// There is no factory yet.
        kept: bool,
        /// "You" or a member's name; `None` for a task of an earlier version.
        by: Option<String>,
        #[specta(type = Option<Num>)]
        at_ms: Option<f64>,
        picked_up: Option<DesignPickedUp>,
        can_take_back: bool,
    }
}
ipc! { struct DesignPickedUp { by: String, #[specta(type = Num)] at_ms: f64 } }
ipc! {
    /// The task that builds a page.
    struct DesignTask {
        /// `None` when the task is another factory's.
        number: Option<u32>,
        title: String,
        /// The word the task's factory made for itself. The screens have no use for it.
        #[serde(default)]
        #[specta(skip)]
        factory: String,
    }
}
ipc! {
    #[derive(Default)]
    struct DesignFrame {
        /// `page/frame`
        id: String,
        page: String,
        title: String,
        caption: Option<String>,
        row: Option<String>,
        #[specta(type = Num)]
        x: f64,
        #[specta(type = Num)]
        y: f64,
        #[specta(type = Num)]
        width: f64,
        #[specta(type = Num)]
        height: f64,
        /// `A` to `D`: the option of the page's choice it draws.
        option: Option<String>,
        entry: Option<String>,
        /// The Built frame it will be, as written. [`DesignFrame::screen`] fills in what is left out.
        becomes: Option<String>,
        states: Vec<DesignFrameState>,
        /// Who draws it now. One hand per frame; everyone else comments.
        holder: Option<String>,
    }
}
ipc! {
    #[derive(Default)]
    struct DesignFrameState {
        id: String,
        title: String,
        #[specta(type = Option<Num>)]
        width: Option<f64>,
        #[specta(type = Option<Num>)]
        height: Option<f64>,
        /// The Built spot it was copied from.
        from: Option<String>,
        /// The built drawing is another one than when this was copied.
        moved_on: bool,
        /// `None`: there is no drawing that can be shown.
        digest: Option<String>,
        bytes: u32,
        problem: Option<String>,
    }
}
ipc! {
    struct DesignChoice {
        question: String,
        options: Vec<ChoiceOption>,
        state: ChoiceState,
        chosen: Option<String>,
        by: Option<String>,
        note: Option<String>,
        /// The request to mix them.
        mix: Option<String>,
        #[specta(type = Option<Num>)]
        at_ms: Option<f64>,
    }
}
ipc! { #[serde(rename = "DesignOption")] struct ChoiceOption { letter: String, title: String, tradeoff: String, pick: bool } }
ipc! {
    /// Something the project builds on.
    struct DesignEntry {
        id: String,
        kind: DesignKind,
        name: String,
        state: DesignState,
        /// CSS value of a colour, type style or spacing.
        value: Option<String>,
        /// The frame that draws a component or screen, `page/frame`.
        frame: Option<String>,
        /// Entries it is made of.
        uses: Vec<String>,
        width: Option<u32>,
        path: Option<String>,
        /// The capture keeps it; nobody else changes it.
        captured: bool,
        /// Of this computer.
        versions: Vec<DesignVersion>,
    }
}
ipc! { struct DesignVersion { digest: String, #[specta(type = Num)] at_ms: f64, by: String, note: String } }
ipc! {
    struct DesignComment {
        id: String,
        /// [`crate::WHOLE_BOOK`] when it belongs to the book and not to a page.
        page: String,
        /// `page/frame`, or the id of an entry on the whole book.
        frame: Option<String>,
        frame_state: Option<String>,
        /// Counted when the page is read, never written.
        number: u32,
        /// 0 to 1 of the frame, or a place on the page. On the whole book always the middle.
        #[specta(type = Num)]
        x: f64,
        #[specta(type = Num)]
        y: f64,
        state: CommentState,
        messages: Vec<DesignNote>,
    }
}
ipc! { struct DesignNote { by: String, #[specta(type = Num)] at_ms: f64, text: String } }
ipc! {
    /// A page that is no longer on Coming Next.
    struct DesignLeft {
        page: String,
        title: String,
        why: LeftWhy,
        /// Built frames.
        became: Vec<String>,
        /// The title of the task that built it.
        task: Option<String>,
        /// A date, `2026-01-15`.
        on: String,
    }
}
ipc! {
    struct DesignBuilt {
        /// The candidate that was compared.
        candidate: String,
        /// The digest of its picture, a recorded proof.
        picture: Option<String>,
        /// How it was looked at: widths, text sizes.
        checked: Option<String>,
        /// What is not as designed, in the Tester's words; empty when it matches.
        differences: Vec<String>,
        frames: Vec<DesignBuiltFrame>,
        by: String,
        #[specta(type = Num)]
        at_ms: f64,
        /// The person said it looks right.
        accepted: bool,
    }
}
ipc! {
    struct DesignBuiltFrame {
        frame: String,
        state: String,
        /// The digest of the built frame of the task's worktree, put together.
        document: Option<String>,
        differences: Vec<DesignDifference>,
    }
}
ipc! { struct DesignDifference { kind: DifferenceKind, at: String, was: Option<String>, now: Option<String> } }
ipc! {
    /// What a member does where it is on the canvas.
    #[derive(Default)]
    enum DesignDoing {
        /// It reads there, or says something about it.
        Reads,
        #[default]
        Draws,
    }
}
ipc! {
    /// Where a member is now. In a frame, `x` and `y` are parts of its size.
    struct DesignPresence {
        member: String,
        page: String,
        /// `page/frame`
        frame: Option<String>,
        /// Id of a state of the frame, when one was named.
        #[serde(default)]
        state: Option<String>,
        #[serde(default)]
        doing: DesignDoing,
        #[specta(type = Num)]
        x: f64,
        #[specta(type = Num)]
        y: f64,
    }
}

fn no(value: &bool) -> bool {
    !value
}

impl DesignBuiltBy {
    /// Who it is when `book.json` does not say.
    pub fn usual(capture: Option<&str>) -> Self {
        if capture.is_some_and(|c| !c.is_empty()) { Self::Command } else { Self::Pictures }
    }
}

impl DesignFrame {
    /// Its id on its page.
    pub fn name(&self) -> &str {
        self.id.rsplit('/').next().unwrap_or(&self.id)
    }

    /// The Built frame it will be: as said, else the one it was copied from, else one of its own name.
    pub fn screen(&self) -> String {
        if let Some(said) = &self.becomes {
            return said.clone();
        }
        let from = self.states.first().and_then(|s| s.from.as_deref()).and_then(|f| f.parse::<crate::Spot>().ok());
        from.map_or_else(|| self.id.clone(), |spot| spot.frame_id())
    }
}
