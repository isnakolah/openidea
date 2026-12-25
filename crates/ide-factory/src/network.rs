//! What the factory knows about its repositories and how they are connected.

use crate::model::{Num, RepositoryId, ipc};
use serde::{Deserialize, Serialize};
use specta::Type;

pub mod files;
pub mod merge;
#[cfg(test)]
pub(crate) mod tests;

ipc! { enum KnownBy { Rules, Architect, Reader, You } }
ipc! {
    /// Which ends of a connection were seen in the code. `You`: the person said so.
    enum LinkMark { Both, Half, You, None }
}
ipc! { enum ConnectionKind { Endpoint, Event, Queue, Package, Pipeline, Setting, Database } }
ipc! {
    /// `Name`: one step further than home's neighbours. Only that it exists is known.
    enum Depth { Full, Name }
}
ipc! { enum ReadState { NotRead, Waiting, Reading, Read, NoAccess, Failed, LeftOut } }
ipc! {
    /// A person or a team, as the Git host has it.
    struct Owner {
        name: String,
        person: bool,
        /// How that is known, where it is no plain statement: "Ida Holm merged most of it".
        #[serde(default, skip_serializing_if = "Option::is_none")]
        why: Option<String>,
    }
}
ipc! {
    /// A line of a repository at a commit. `digest`: the first 16 hex digits of the SHA-256 of the
    /// trimmed line.
    struct CodePlace { path: String, line: u32, commit: String, digest: String }
}
ipc! {
    struct NetworkRepository {
        id: RepositoryId,
        name: String,
        remote: Option<String>,
        home: bool,
        depth: Depth,
        state: ReadState,
        what: Option<String>,
        what_by: KnownBy,
        owner: Option<Owner>,
        owner_by: KnownBy,
        built_with: Vec<String>,
        provides: Vec<Provided>,
        places: Vec<Whereabouts>,
        good: Vec<GoodToKnow>,
        commit: Option<String>,
        #[specta(type = Option<Num>)]
        read_ms: Option<f64>,
        trouble: Option<String>,
        /// Why it is proposed: "Called in 4 places", "Named in the pipeline".
        why: Option<String>,
    }
}
ipc! { struct Provided { kind: ConnectionKind, name: String, at: Option<CodePlace> } }
ipc! { struct Whereabouts { text: String, at: String } }
ipc! {
    struct GoodToKnow {
        id: String,
        text: String,
        by: String,
        task: Option<u32>,
        #[specta(type = Num)]
        at_ms: f64,
    }
}
ipc! {
    struct RepositoryLink {
        id: String,
        from: RepositoryId,
        /// `None`: no owner found.
        to: Option<RepositoryId>,
        kind: ConnectionKind,
        name: String,
        mark: LinkMark,
        uses: Option<CodePlace>,
        gives: Option<CodePlace>,
        by: KnownBy,
        /// How they were matched, one line each.
        steps: Vec<String>,
        unused: bool,
    }
}
ipc! { enum NetworkChangeKind { New, Edit, Gone, Learned, You } }
ipc! {
    struct NetworkChange {
        id: String,
        kind: NetworkChangeKind,
        repository: RepositoryId,
        text: String,
        was: Option<String>,
        #[specta(type = Num)]
        at_ms: f64,
        seen: bool,
        undone: bool,
        conflict: bool,
    }
}

ipc! {
    /// Everything the pages about repositories show.
    struct Network {
        repositories: Vec<NetworkRepository>,
        connections: Vec<RepositoryLink>,
        changes: Vec<NetworkChange>,
        run: Option<ReadingRun>,
        estimate: Option<ReadingEstimate>,
        /// Files of this knowledge that can't be read, by their path in the project. They are left alone.
        unreadable: Vec<String>,
    }
}
ipc! {
    struct ReadingRun {
        /// Everything this run reads, in its order.
        ids: Vec<RepositoryId>,
        done: u32,
        now: Vec<RepositoryId>,
        stopped: bool,
        #[specta(type = Num)]
        cost_usd: f64,
        #[specta(type = Option<Num>)]
        left_ms: Option<f64>,
        step: String,
    }
}
ipc! {
    /// `measured`: from this factory's own readings.
    struct ReadingEstimate {
        repositories: u32,
        #[specta(type = Num)]
        ms: f64,
        #[specta(type = Num)]
        cost_usd: f64,
        measured: bool,
    }
}
ipc! {
    /// The knowledge in short, on every snapshot.
    #[derive(Default)]
    struct NetworkNow {
        repositories: u32,
        connections: u32,
        no_owner: u32,
        unseen: u32,
        reading: Option<ReadingRun>,
        notice: Option<String>,
    }
}

/// What the person says about a connection.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum ConnectionAnswer {
    Is {
        repository: RepositoryId,
    },
    /// The line is there and nothing uses it any more.
    NotUsed,
    NotConnected,
    /// The Architect reads it again.
    LookCloser,
}

ipc! {
    /// Whose word stands when an undone or disputed change is settled.
    enum Keep { Mine, Code }
}

/// What one reading of one repository found; [`merge::merge`] turns it into changes.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    pub repository: RepositoryId,
    pub commit: String,
    pub what: Option<(String, KnownBy)>,
    pub owner: Option<(Owner, KnownBy)>,
    pub built_with: Vec<String>,
    pub provides: Vec<Provided>,
    pub uses: Vec<Use>,
    pub places: Vec<Whereabouts>,
    pub cost_usd: f64,
    pub trouble: Option<String>,
}

/// A repository that others name, as far as it is known without reading it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Neighbour {
    /// What [`RepositoryLink::to`] says. The factory gives it the id it is known by already.
    pub id: RepositoryId,
    pub name: String,
    pub remote: Option<String>,
    /// Whether the account may read it.
    pub access: bool,
    /// "Called in 4 places".
    pub why: Option<String>,
}

/// Something of another repository that is used here. `hints`: host names, package ids and names of
/// settings near it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Use {
    pub kind: ConnectionKind,
    pub name: String,
    pub at: CodePlace,
    pub hints: Vec<String>,
}

ipc! {
    /// The lines behind a connection, as they are in the copies now.
    struct ConnectionEvidence { uses: Option<Shown>, gives: Option<Shown>, steps: Vec<String> }
}
ipc! {
    /// At most 12 lines, without secrets. `moved`: the line is no longer where it was read.
    struct Shown { place: CodePlace, first_line: u32, lines: Vec<String>, moved: bool }
}
