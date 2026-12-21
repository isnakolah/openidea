//! What a browser view tells its pane, streamed over the channel the pane opened it with.

use crate::buffers::{ConsoleEntry, NetworkEntry};
use crate::load::LoadReport;
use serde::Serialize;
use specta::Type;

/// Where a link that leaves its tab opens.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum NewTabPlace {
    /// A tab that is shown.
    Front,
    /// ⌘-click: a tab behind this one.
    Behind,
    /// ⌥-click: the default browser.
    Outside,
}

#[derive(Clone, Debug, PartialEq, Serialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum BrowserEvent {
    /// The page's address, title or history changed, or it started or finished loading.
    Navigation {
        url: String,
        title: String,
        can_go_back: bool,
        can_go_forward: bool,
        loading: bool,
    },
    /// How the load goes: it started, or became ready, slow, stopped or failed.
    Load {
        report: LoadReport,
    },
    /// How much of the page has arrived, 0 to 1.
    Progress {
        value: f64,
    },
    LoadFailed {
        url: String,
        message: String,
    },
    Console {
        entry: ConsoleEntry,
    },
    Network {
        entry: NetworkEntry,
    },
    /// The user clicked or typed in the page (never Claude's own input): taking over.
    UserInput,
    /// One of the pane's shortcuts pressed while the page had the keyboard focus; the pane runs
    /// it through the keymap. Escape is reported but still reaches the page.
    Shortcut {
        key: String,
        code: String,
        meta: bool,
        shift: bool,
        alt: bool,
        ctrl: bool,
    },
    /// The page gained or lost the keyboard focus.
    Focus {
        focused: bool,
    },
    /// A navigation to a site Claude may not open yet was stopped while Claude was driving.
    Blocked {
        url: String,
        site: String,
    },
    /// The page asked for another tab: a link or script opening a new window, or a link of a
    /// pinned tab leading to another site. The pane opens `url` in a new tab; this one stays.
    NewTab {
        url: String,
        place: NewTabPlace,
    },
    /// The page's web content process ended (it crashed or was killed); reloading starts a new one.
    Crashed,
}
