//! The database and the proof store.
//!
//! The record is kept item by item (`item`), so a change writes only what it touched. A change,
//! its event, the effects it causes and the receipt of its request are one transaction. Proof is
//! kept beside the database as files named by their digest.
//!
//! One process writes: the holder of `factory.lock`. A database this build can't read is refused
//! and left as it is.

use crate::change::KeptProof;
use crate::drawings::Drawings;
use crate::model::*;
use crate::network::{NetworkChange, NetworkRepository, Reading, RepositoryLink};
use crate::state::{Actor, Effect, EffectOutcome, State, TaskRecord};
use ide_core::error::ErrorKind;
use ide_core::{IdeError, IdeResult};
use serde::Serialize;
use serde::de::DeserializeOwned;
use sqlx::sqlite::{SqliteConnectOptions, SqliteConnection, SqliteJournalMode, SqliteSynchronous};
use sqlx::{Connection, Row};
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::Duration;

mod design_rows;

pub const DATABASE: &str = "factory.sqlite3";
const LOCK: &str = "factory.lock";
/// Marks the file as a factory's record ("OIFA").
const APPLICATION: i64 = 0x4F49_4641;
/// Grows with every change of the tables or of what the items mean.
const SCHEMA: i64 = 4;

/// The record as it was in format `from`, for going back to an OpenIDEA that reads no later one.
pub fn kept_name(from: i64) -> String {
    format!("factory.format{from}.sqlite3")
}

const TABLES: &[&str] = &[
    "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT, WITHOUT ROWID",
    "CREATE TABLE item (kind TEXT NOT NULL, id TEXT NOT NULL, position INTEGER NOT NULL, json TEXT NOT NULL, \
     PRIMARY KEY (kind, id)) STRICT, WITHOUT ROWID",
    "CREATE TABLE event (seq INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL, at_ms REAL NOT NULL, \
     actor TEXT NOT NULL, what TEXT NOT NULL, detail TEXT, tasks TEXT NOT NULL) STRICT",
    "CREATE TABLE effect (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, \
     event INTEGER NOT NULL REFERENCES event(seq), json TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, \
     started_ms REAL, due_ms REAL NOT NULL DEFAULT 0, interrupted INTEGER NOT NULL DEFAULT 0, ended_ms REAL, \
     outcome TEXT) STRICT",
    "CREATE INDEX effect_open ON effect (seq) WHERE ended_ms IS NULL",
    "CREATE TABLE request (id TEXT PRIMARY KEY, event INTEGER NOT NULL REFERENCES event(seq), actor TEXT NOT NULL, \
     digest TEXT NOT NULL, receipt TEXT NOT NULL) STRICT",
    "CREATE TABLE proof (digest TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes INTEGER NOT NULL, at_ms REAL NOT NULL) \
     STRICT, WITHOUT ROWID",
    // Every digest the factory ever wrote to a file of the agreement: anything else is a hand edit.
    "CREATE TABLE written (path TEXT NOT NULL, digest TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (path, digest)) \
     STRICT, WITHOUT ROWID",
    // Files the accepted setup still has to create.
    "CREATE TABLE pending_file (path TEXT PRIMARY KEY, text TEXT NOT NULL) STRICT, WITHOUT ROWID",
];

/// Holding it makes this process the writer. The system lets go of it when the process ends.
pub struct WriterLock(std::fs::File);

impl WriterLock {
    /// `None` when another process (or another open factory) holds it.
    pub fn take(data: &Path) -> IdeResult<Option<Self>> {
        std::fs::create_dir_all(data)?;
        let file =
            std::fs::OpenOptions::new().create(true).read(true).write(true).truncate(false).open(data.join(LOCK))?;
        match file.try_lock() {
            Ok(()) => Ok(Some(Self(file))),
            Err(std::fs::TryLockError::WouldBlock) => Ok(None),
            Err(std::fs::TryLockError::Error(e)) => Err(e.into()),
        }
    }
}

impl Drop for WriterLock {
    fn drop(&mut self) {
        let _ = self.0.unlock();
    }
}

/// What changed, for the history and the clients.
pub struct Event {
    pub at_ms: f64,
    pub actor: Actor,
    /// The action's name (`handover`, `resume`…).
    pub what: String,
    pub detail: Option<String>,
    pub tasks: Vec<u32>,
}

/// An event as it was stored.
#[derive(Clone, Debug, PartialEq)]
pub struct PastEvent {
    pub seq: i64,
    pub revision: u32,
    pub at_ms: f64,
    pub actor: Actor,
    pub what: String,
    pub detail: Option<String>,
    pub tasks: Vec<u32>,
}

/// The answer to a request that already ran.
pub struct Receipt {
    pub id: String,
    pub digest: String,
    pub receipt: FactoryReceipt,
}

/// How an effect leaves the outbox, or why it stays.
pub enum EffectEnd {
    Ended {
        id: String,
        outcome: EffectOutcome,
    },
    /// Failed: handed out again after `due_ms`.
    Again {
        id: String,
        due_ms: f64,
        outcome: EffectOutcome,
    },
}

/// Everything one change stores, all or nothing.
pub struct Commit<'a> {
    /// The record as it is stored; `None` for the first change.
    pub before: Option<&'a State>,
    pub after: &'a mut State,
    pub event: Event,
    pub effects: &'a [Effect],
    pub dropped: &'a BTreeSet<String>,
    pub end: Option<EffectEnd>,
    pub receipt: Option<Receipt>,
}

pub struct Loaded {
    pub state: State,
    pub effects: Vec<Effect>,
    pub proof: HashMap<String, KeptProof>,
    /// The factory was closed in an orderly way.
    pub closed: bool,
}

pub struct Store {
    conn: SqliteConnection,
    path: PathBuf,
}

fn db_error(path: &Path, e: &sqlx::Error) -> IdeError {
    let code = match e {
        sqlx::Error::Database(db) => db.code().map(|c| c.into_owned()),
        _ => None,
    };
    // SQLITE_CORRUPT and SQLITE_NOTADB, with their extended codes.
    let broken = code.as_deref().and_then(|c| c.parse::<i32>().ok()).is_some_and(|c| matches!(c & 0xff, 11 | 26));
    if broken { unreadable(path, &e.to_string()) } else { IdeError::new(ErrorKind::Io, format!("Factory record: {e}")) }
}

fn unreadable(path: &Path, why: &str) -> IdeError {
    IdeError::internal(format!(
        "The factory's record {} can't be read ({why}). It was left as it is; restore it from a backup.",
        path.display()
    ))
}

fn parse<T: DeserializeOwned>(path: &Path, what: &str, json: &str) -> IdeResult<T> {
    serde_json::from_str(json).map_err(|e| unreadable(path, &format!("{what}: {e}")))
}

fn json<T: Serialize>(value: &T) -> IdeResult<String> {
    serde_json::to_string(value).map_err(|e| IdeError::internal(e.to_string()))
}

/// A new name in `folder` survives a power cut.
#[cfg(unix)]
fn sync_folder(folder: &Path) -> std::io::Result<()> {
    std::fs::File::open(folder)?.sync_all()
}

/// Elsewhere the system keeps names itself.
#[cfg(not(unix))]
fn sync_folder(_: &Path) -> std::io::Result<()> {
    Ok(())
}

/// A changed item, or a removed one when `json` is `None`.
struct Write {
    kind: &'static str,
    id: String,
    position: i64,
    json: Option<String>,
}

fn diff<T>(
    out: &mut Vec<Write>,
    kind: &'static str,
    before: &[T],
    after: &[T],
    id: impl Fn(&T) -> String,
) -> IdeResult<()>
where
    T: Serialize + DeserializeOwned + PartialEq,
{
    let mut moved = before.len() > after.len();
    for (i, item) in after.iter().enumerate() {
        let old = before.get(i);
        if old == Some(item) {
            continue;
        }
        let key = id(item);
        moved |= old.is_none_or(|o| id(o) != key);
        let text = json(item)?;
        // A number JSON has no word for would make the record unreadable at the next start.
        serde_json::from_str::<T>(&text)
            .map_err(|e| IdeError::invalid(format!("This {kind} can't be stored ({key}): {e}")))?;
        out.push(Write { kind, id: key, position: i as i64, json: Some(text) });
    }
    if moved {
        let mut now = HashSet::with_capacity(after.len());
        for item in after {
            if !now.insert(id(item)) {
                return Err(IdeError::internal(format!("Two {kind} records are called {}", id(item))));
            }
        }
        for key in before.iter().map(&id).filter(|k| !now.contains(k)) {
            out.push(Write { kind, id: key, position: 0, json: None });
        }
    }
    Ok(())
}

/// Earlier drawings of one state, an item for each.
const DESIGN_VERSIONS: &str = "designVersions";

/// Every list of the record that is stored item by item; the rest is one item of its own, so a
/// new field of [`State`] is never forgotten.
macro_rules! lists {
    ($each:ident) => {
        $each!("member", members, |m: &Member| m.name.clone());
        $each!("message", messages, |m: &Message| m.id.clone());
        $each!("decision", decisions, |d: &Decision| d.id.clone());
        $each!("grant", grants, |g: &Grant| g.id.clone());
        $each!("change", changes, |c: &LeadChange| c.id.clone());
        $each!("version", versions, |v: &Version| v.number.to_string());
        $each!("edit", edits, |e: &ManualEdit| e.id.clone());
        $each!("skill", skills, |s: &Skill| s.id.clone());
        $each!("retro", retros, |r: &Retro| r.id.clone());
        $each!("designEntry", design.entries, |e: &DesignEntry| e.id.clone());
        $each!("designPage", design.pages, |p: &DesignPage| p.id.clone());
        $each!("designFrame", design.frames, |f: &DesignFrame| f.id.clone());
        $each!("designComment", design.comments, |c: &DesignComment| c.id.clone());
        $each!("repository", repositories, |r: &RepositoryRecord| r.id.clone());
        $each!("network", network, |r: &NetworkRepository| r.id.clone());
        $each!("connection", connections, |l: &RepositoryLink| l.id.clone());
        $each!("notice", notices, |n: &NetworkChange| n.id.clone());
        $each!("reading", readings, |r: &Reading| r.repository.clone());
    };
}

/// The record without its lists, as JSON. They are taken out and put back.
fn rest(state: &mut State) -> IdeResult<String> {
    let tasks = std::mem::take(&mut state.tasks);
    let versions = std::mem::take(&mut state.design_local.versions);
    let mut held = State::new("", "", "");
    macro_rules! swap {
        ($kind:expr, $($field:ident).+, $id:expr) => {
            std::mem::swap(&mut state.$($field).+, &mut held.$($field).+);
        };
    }
    lists!(swap);
    let text = json(state);
    lists!(swap);
    state.tasks = tasks;
    state.design_local.versions = versions;
    let text = text?;
    serde_json::from_str::<State>(&text).map_err(|e| IdeError::invalid(format!("This change can't be stored: {e}")))?;
    Ok(text)
}

fn writes(before: Option<&State>, after: &mut State) -> IdeResult<Vec<Write>> {
    let mut out = Vec::new();
    let empty = State::new("", "", "");
    let old = before.unwrap_or(&empty);
    macro_rules! compare {
        ($kind:expr, $($field:ident).+, $id:expr) => {
            diff(&mut out, $kind, &old.$($field).+, &after.$($field).+, $id)?;
        };
    }
    lists!(compare);
    for (id, task) in &after.tasks {
        if old.tasks.get(id) != Some(task) {
            let text = json(task)?;
            serde_json::from_str::<TaskRecord>(&text)
                .map_err(|e| IdeError::invalid(format!("Task #{id} can't be stored: {e}")))?;
            out.push(Write { kind: "task", id: id.to_string(), position: i64::from(*id), json: Some(text) });
        }
    }
    for id in old.tasks.keys().filter(|id| !after.tasks.contains_key(id)) {
        out.push(Write { kind: "task", id: id.to_string(), position: 0, json: None });
    }
    let (then, now) = (&old.design_local.versions, &after.design_local.versions);
    for (spot, versions) in now.iter().filter(|(spot, versions)| then.get(*spot) != Some(*versions)) {
        let text = json(versions)?;
        serde_json::from_str::<Vec<DesignVersion>>(&text)
            .map_err(|e| IdeError::invalid(format!("The versions of {spot} can't be stored: {e}")))?;
        out.push(Write { kind: DESIGN_VERSIONS, id: spot.clone(), position: 0, json: Some(text) });
    }
    for spot in then.keys().filter(|spot| !now.contains_key(*spot)) {
        out.push(Write { kind: DESIGN_VERSIONS, id: spot.clone(), position: 0, json: None });
    }
    out.push(Write { kind: "project", id: "project".into(), position: 0, json: Some(rest(after)?) });
    Ok(out)
}

/// Whether what `after` changes can be stored and read back.
pub fn storable(before: &State, after: &mut State) -> IdeResult<()> {
    writes(Some(before), after).map(drop)
}

/// Whether `file` is this record as it is in `format`, whole: from an upgrade that was cut off.
async fn same_record(file: &Path, format: i64, newest: (i64, f64)) -> bool {
    // Looking leaves no journal beside it.
    let options = SqliteConnectOptions::new().filename(file).read_only(true).immutable(true);
    let Ok(conn) = SqliteConnection::connect_with(&options).await else { return false };
    let mut copy = Store { conn, path: file.to_owned() };
    let same = matches!(copy.number("PRAGMA application_id").await, Ok(APPLICATION))
        && copy.number("PRAGMA user_version").await.is_ok_and(|v| v == format)
        && copy.newest().await.is_ok_and(|n| n == newest);
    let _ = copy.conn.close().await;
    same
}

impl Store {
    pub fn path(data: &Path) -> PathBuf {
        data.join(DATABASE)
    }

    async fn connect(path: &Path, create: bool) -> IdeResult<Self> {
        let options = SqliteConnectOptions::new()
            .filename(path)
            .create_if_missing(create)
            .foreign_keys(true)
            .journal_mode(SqliteJournalMode::Wal)
            // A finished step survives a power cut.
            .synchronous(SqliteSynchronous::Full)
            .busy_timeout(Duration::from_secs(5));
        let conn = SqliteConnection::connect_with(&options).await.map_err(|e| db_error(path, &e))?;
        Ok(Self { conn, path: path.to_owned() })
    }

    async fn number(&mut self, sql: &'static str) -> IdeResult<i64> {
        sqlx::query(sql)
            .fetch_one(&mut self.conn)
            .await
            .and_then(|row| row.try_get(0))
            .map_err(|e| db_error(&self.path, &e))
    }

    /// The project's store; `None` when there is none, or only one whose activation never ended.
    pub async fn open(data: &Path) -> IdeResult<Option<Self>> {
        let path = Self::path(data);
        if !path.is_file() {
            return Ok(None);
        }
        let mut store = Self::connect(&path, false).await?;
        if !store.is_record().await? {
            return Ok(None);
        }
        let sound: String = sqlx::query("PRAGMA quick_check(1)")
            .fetch_one(&mut store.conn)
            .await
            .and_then(|row| row.try_get(0))
            .map_err(|e| db_error(&path, &e))?;
        if sound != "ok" {
            return Err(unreadable(&path, &sound));
        }
        Ok(Some(store))
    }

    /// The record as it is now, for a glance at a project that is not open. The connection can't
    /// write: nothing is upgraded, checked through or checkpointed, and the writer is not held up.
    pub async fn look(data: &Path) -> IdeResult<Option<State>> {
        let path = Self::path(data);
        if !path.is_file() {
            return Ok(None);
        }
        let options =
            SqliteConnectOptions::new().filename(&path).read_only(true).busy_timeout(Duration::from_millis(500));
        let conn = SqliteConnection::connect_with(&options).await.map_err(|e| db_error(&path, &e))?;
        let mut store = Self { conn, path };
        let state = match store.is_record().await {
            Ok(true) => store.load().await.map(|loaded| Some(loaded.state)),
            Ok(false) => Ok(None),
            Err(e) => Err(e),
        };
        let _ = store.conn.close().await;
        state
    }

    /// `false` for the empty file of an activation that never ended. What this build can't read is
    /// an error.
    async fn is_record(&mut self) -> IdeResult<bool> {
        let version = self.number("PRAGMA user_version").await?;
        let application = self.number("PRAGMA application_id").await?;
        let tables = self.number("SELECT count(*) FROM sqlite_schema").await?;
        if version == 0 && application == 0 && tables == 0 {
            return Ok(false);
        }
        if application != APPLICATION {
            return Err(unreadable(&self.path, "it is not a factory's record"));
        }
        if version > SCHEMA {
            return Err(IdeError::unavailable(format!(
                "This factory was last run by a newer OpenIDEA (record format {version}, this one reads {SCHEMA}). \
                 Update OpenIDEA to open it. Nothing was changed."
            )));
        }
        Ok(true)
    }

    /// Whether [`Self::migrate`] has something to do.
    pub async fn is_older(&mut self) -> IdeResult<bool> {
        Ok(self.number("PRAGMA user_version").await? < SCHEMA)
    }

    /// Revision and time of the last change.
    async fn newest(&mut self) -> IdeResult<(i64, f64)> {
        sqlx::query("SELECT coalesce(max(revision), 0), coalesce(max(at_ms), 0.0) FROM event")
            .fetch_one(&mut self.conn)
            .await
            .and_then(|row| Ok((row.try_get(0)?, row.try_get(1)?)))
            .map_err(|e| db_error(&self.path, &e))
    }

    /// Brings an older record up to this build's format, one format after the other. Only the writer
    /// may. A later format adds its step here, in one transaction that ends with the new
    /// `user_version`. Cut off between two steps, it goes on from there the next time.
    pub async fn migrate(&mut self) -> IdeResult<()> {
        let first = self.number("PRAGMA user_version").await?;
        if first == SCHEMA {
            return Ok(());
        }
        // One that this build can't read stays readable for the OpenIDEA that wrote it.
        if (1..SCHEMA).contains(&first) {
            self.load().await?;
        }
        for from in first..SCHEMA {
            // What is new in formats 2 and 3 has a default, so the items stay as they are. The number tells
            // an older OpenIDEA that it can't read what is written from now on.
            let step = match from {
                1 => "PRAGMA user_version = 2",
                // Kinds of items and steps an older one doesn't know: repositories beside home.
                2 => "PRAGMA user_version = 3",
                // Drawings are files, and the design's rows only name them.
                3 => "PRAGMA user_version = 4",
                _ => return Err(unreadable(&self.path, &format!("unknown record format {from}"))),
            };
            let copy = self.keep(from, from == first).await?;
            let name = copy.file_name().unwrap_or_default().to_string_lossy().into_owned();
            let rows = if from == 3 { self.design_rows().await? } else { Vec::new() };
            let mut tx = self.conn.begin().await.map_err(|e| db_error(&self.path, &e))?;
            if from == 3 {
                sqlx::query("DELETE FROM item WHERE kind LIKE 'design%'")
                    .execute(&mut *tx)
                    .await
                    .map_err(|e| db_error(&self.path, &e))?;
            }
            for row in &rows {
                put(&mut tx, row).await.map_err(|e| db_error(&self.path, &e))?;
            }
            sqlx::query(step).execute(&mut *tx).await.map_err(|e| db_error(&self.path, &e))?;
            // The person hears of the oldest copy: it is the one the OpenIDEA they come from reads.
            sqlx::query("INSERT OR IGNORE INTO meta (key, value) VALUES ('upgraded', ?)")
                .bind(name)
                .execute(&mut *tx)
                .await
                .map_err(|e| db_error(&self.path, &e))?;
            tx.commit().await.map_err(|e| db_error(&self.path, &e))?;
            tracing::info!(
                "factory: {} has record format {} now; as it was in format {from} it is kept in {}",
                self.path.display(),
                from + 1,
                copy.display()
            );
        }
        Ok(())
    }

    /// The design's rows and the project's as format 4 has them. The drawings they name are files before
    /// this answers, so a step that is cut off after it has only stored them early.
    async fn design_rows(&mut self) -> IdeResult<Vec<Write>> {
        let (Loaded { mut state, .. }, texts) = self.load_with_drawings().await?;
        let drawings = Drawings::new(self.path.parent().unwrap_or(&self.path));
        for text in &texts {
            drawings.put(text)?;
        }
        let mut rows = writes(None, &mut state)?;
        rows.retain(|row| row.kind == "project" || row.kind.starts_with("design"));
        Ok(rows)
    }

    /// Copies the record beside itself before its format changes, with what is still in its journal.
    /// The copy of an upgrade that was cut off is used when it is of this very record. Any other
    /// file with its name stays as it is, and the copy gets the next free name. `untouched`: no step
    /// of this upgrade was taken before.
    async fn keep(&mut self, format: i64, untouched: bool) -> IdeResult<PathBuf> {
        let newest = self.newest().await?;
        let mut copy = self.path.with_file_name(kept_name(format));
        let mut number = 1;
        while copy.symlink_metadata().is_ok() {
            if same_record(&copy, format, newest).await {
                return Ok(copy);
            }
            number += 1;
            copy = self.path.with_file_name(format!("factory.format{format}-{number}.sqlite3"));
        }
        let folder = self.path.parent().unwrap_or(&self.path).to_owned();
        let changed = if untouched { "Nothing was changed" } else { "Nothing of it is lost" };
        let failed = |why: &dyn std::fmt::Display| {
            IdeError::new(
                ErrorKind::Io,
                format!(
                    "The factory can't go on, because a copy of its record has to be kept first and can't be \
                     written in {} ({why}). {changed}, and the project's files open as usual.",
                    folder.display()
                ),
            )
        };
        // It gets its name only once it is whole.
        let part = self.path.with_file_name(format!("{}.part", kept_name(format)));
        match std::fs::remove_file(&part) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(failed(&e)),
            _ => {}
        }
        let target = part.to_str().ok_or_else(|| failed(&"its path is not valid text"))?;
        // SQLite doesn't say why it can't make a file. The system does, and SQLite takes an empty one.
        std::fs::File::create(&part).map_err(|e| failed(&e))?;
        let written = match sqlx::query("VACUUM INTO ?").bind(target).execute(&mut self.conn).await {
            Err(e) => Err(failed(&e.as_database_error().map_or_else(|| e.to_string(), |d| d.message().to_owned()))),
            Ok(_) => std::fs::OpenOptions::new()
                .write(true)
                .open(&part)
                .and_then(|file| file.sync_all())
                .and_then(|()| std::fs::rename(&part, &copy))
                .and_then(|()| sync_folder(&folder))
                .map_err(|e| failed(&e)),
        };
        if let Err(e) = written {
            // Half a copy would only take up room.
            let _ = std::fs::remove_file(&part);
            return Err(e);
        }
        Ok(copy)
    }

    /// The copy that was kept when the record got this format, for telling the person once.
    pub async fn take_upgrade(&mut self) -> IdeResult<Option<PathBuf>> {
        let row = sqlx::query("SELECT value FROM meta WHERE key = 'upgraded'")
            .fetch_optional(&mut self.conn)
            .await
            .map_err(|e| db_error(&self.path, &e))?;
        let Some(row) = row else { return Ok(None) };
        let name: String = row.try_get(0).map_err(|e| db_error(&self.path, &e))?;
        sqlx::query("DELETE FROM meta WHERE key = 'upgraded'")
            .execute(&mut self.conn)
            .await
            .map_err(|e| db_error(&self.path, &e))?;
        Ok(Some(self.path.with_file_name(name)).filter(|copy| copy.is_file()))
    }

    /// Makes the tables and stores the first record, all or nothing.
    pub async fn create(data: &Path, mut commit: Commit<'_>, files: &[(String, String)]) -> IdeResult<Self> {
        let path = Self::path(data);
        std::fs::create_dir_all(data)?;
        let mut store = Self::connect(&path, true).await?;
        let mut tx = store.conn.begin().await.map_err(|e| db_error(&path, &e))?;
        let run = async {
            for table in TABLES {
                sqlx::query(*table).execute(&mut *tx).await?;
            }
            for (file, text) in files {
                sqlx::query("INSERT INTO pending_file (path, text) VALUES (?, ?)")
                    .bind(file)
                    .bind(text)
                    .execute(&mut *tx)
                    .await?;
            }
            sqlx::query("PRAGMA application_id = 1330202177").execute(&mut *tx).await?;
            sqlx::query("PRAGMA user_version = 4").execute(&mut *tx).await?;
            Ok::<_, sqlx::Error>(())
        };
        run.await.map_err(|e| db_error(&path, &e))?;
        write(&mut tx, &path, &mut commit).await?;
        tx.commit().await.map_err(|e| db_error(&path, &e))?;
        Ok(store)
    }

    pub async fn load(&mut self) -> IdeResult<Loaded> {
        Ok(self.load_with_drawings().await?.0)
    }

    /// The record, and the drawings that a format before 4 had in it. From format 4 on they are files.
    async fn load_with_drawings(&mut self) -> IdeResult<(Loaded, Vec<String>)> {
        let path = self.path.clone();
        let fail = |e: sqlx::Error| db_error(&path, &e);
        // One read transaction: a reader never sees half of the writer's change.
        let mut tx = self.conn.begin().await.map_err(fail)?;
        let format: i64 = sqlx::query("PRAGMA user_version")
            .fetch_one(&mut *tx)
            .await
            .and_then(|row| row.try_get(0))
            .map_err(fail)?;
        let rows = sqlx::query("SELECT kind, id, json FROM item ORDER BY kind, position, id")
            .fetch_all(&mut *tx)
            .await
            .map_err(fail)?;
        let mut lists: HashMap<String, Vec<(String, String)>> = HashMap::new();
        for row in &rows {
            let kind: String = row.try_get(0).map_err(fail)?;
            lists.entry(kind).or_default().push((row.try_get(1).map_err(fail)?, row.try_get(2).map_err(fail)?));
        }
        let project = lists.remove("project").and_then(|mut v| v.pop());
        let Some((_, mut project)) = project else { return Err(unreadable(&path, "the project itself is missing")) };
        let old = if format < 4 { Some(design_rows::take(&path, &mut lists, &mut project)?) } else { None };
        let mut state: State = parse(&path, "project", &project)?;
        macro_rules! read {
            ($kind:expr, $($field:ident).+, $id:expr) => {
                for (id, text) in lists.remove($kind).unwrap_or_default() {
                    state.$($field).+.push(parse(&path, &format!("{} {id}", $kind), &text)?);
                }
            };
        }
        lists!(read);
        for (id, text) in lists.remove("task").unwrap_or_default() {
            let task: TaskRecord = parse(&path, &format!("task {id}"), &text)?;
            state.tasks.insert(task.card.id, task);
        }
        for (spot, text) in lists.remove(DESIGN_VERSIONS).unwrap_or_default() {
            let versions = parse(&path, &format!("versions of {spot}"), &text)?;
            state.design_local.versions.insert(spot, versions);
        }
        if let Some(kind) = lists.keys().next() {
            return Err(unreadable(&path, &format!("unknown items of kind {kind}")));
        }
        let mut effects = Vec::new();
        let rows = sqlx::query(
            "SELECT json, attempts, started_ms, due_ms, interrupted FROM effect WHERE ended_ms IS NULL ORDER BY seq",
        )
        .fetch_all(&mut *tx)
        .await
        .map_err(fail)?;
        for row in &rows {
            let text: String = row.try_get(0).map_err(fail)?;
            let mut effect: Effect = parse(&path, "effect", &text)?;
            effect.attempts = row.try_get(1).map_err(fail)?;
            effect.started_ms = row.try_get(2).map_err(fail)?;
            effect.due_ms = row.try_get(3).map_err(fail)?;
            effect.interrupted = row.try_get(4).map_err(fail)?;
            effects.push(effect);
        }
        let mut proof = HashMap::new();
        for row in
            sqlx::query("SELECT digest, mime, bytes, at_ms FROM proof").fetch_all(&mut *tx).await.map_err(fail)?
        {
            let bytes: i64 = row.try_get(2).map_err(fail)?;
            proof.insert(
                row.try_get(0).map_err(fail)?,
                KeptProof {
                    mime: row.try_get(1).map_err(fail)?,
                    bytes: bytes as f64,
                    at_ms: row.try_get(3).map_err(fail)?,
                },
            );
        }
        let mut closed = false;
        for row in sqlx::query("SELECT key, value FROM meta").fetch_all(&mut *tx).await.map_err(fail)? {
            let (key, value): (String, String) = (row.try_get(0).map_err(fail)?, row.try_get(1).map_err(fail)?);
            match key.as_str() {
                "alive" => state.alive_ms = value.parse().unwrap_or(state.alive_ms),
                "closed" => closed = value == "1",
                _ => {}
            }
        }
        // Last: a version from before is as old as the last sign of life.
        let drawings = old.map_or_else(Vec::new, |old| design_rows::raise(&mut state, old));
        Ok((Loaded { state, effects, proof, closed }, drawings))
    }

    /// The stored revision, for readers that follow the writer.
    pub async fn revision(&mut self) -> IdeResult<u32> {
        Ok(self.number("SELECT coalesce(max(revision), 0) FROM event").await? as u32)
    }

    pub async fn commit(&mut self, mut commit: Commit<'_>) -> IdeResult<()> {
        let path = self.path.clone();
        let mut tx = self.conn.begin().await.map_err(|e| db_error(&path, &e))?;
        write(&mut tx, &path, &mut commit).await?;
        tx.commit().await.map_err(|e| db_error(&path, &e))
    }

    pub async fn receipt(&mut self, id: &str) -> IdeResult<Option<(Actor, String, FactoryReceipt)>> {
        let row = sqlx::query("SELECT actor, digest, receipt FROM request WHERE id = ?")
            .bind(id)
            .fetch_optional(&mut self.conn)
            .await
            .map_err(|e| db_error(&self.path, &e))?;
        let Some(row) = row else { return Ok(None) };
        let get = |i: usize| row.try_get::<String, _>(i).map_err(|e| db_error(&self.path, &e));
        Ok(Some((parse(&self.path, "request", &get(0)?)?, get(1)?, parse(&self.path, "receipt", &get(2)?)?)))
    }

    /// Marks effects as handed to the host.
    pub async fn hand_out(&mut self, effects: &[Effect]) -> IdeResult<()> {
        let path = self.path.clone();
        let mut tx = self.conn.begin().await.map_err(|e| db_error(&path, &e))?;
        for effect in effects {
            sqlx::query("UPDATE effect SET started_ms = ?, attempts = ? WHERE id = ? AND ended_ms IS NULL")
                .bind(effect.started_ms)
                .bind(effect.attempts)
                .bind(&effect.id)
                .execute(&mut *tx)
                .await
                .map_err(|e| db_error(&path, &e))?;
        }
        tx.commit().await.map_err(|e| db_error(&path, &e))
    }

    /// Effects that were handed out and never came back: this process did not start them.
    pub async fn cut_off(&mut self) -> IdeResult<()> {
        sqlx::query(
            "UPDATE effect SET started_ms = NULL, interrupted = 1 WHERE ended_ms IS NULL AND started_ms IS NOT NULL",
        )
        .execute(&mut self.conn)
        .await
        .map(|_| ())
        .map_err(|e| db_error(&self.path, &e))
    }

    pub async fn alive(&mut self, now_ms: f64, closed: bool) -> IdeResult<()> {
        sqlx::query("INSERT OR REPLACE INTO meta (key, value) VALUES ('alive', ?), ('closed', ?)")
            .bind(now_ms.to_string())
            .bind(if closed { "1" } else { "0" })
            .execute(&mut self.conn)
            .await
            .map(|_| ())
            .map_err(|e| db_error(&self.path, &e))
    }

    pub async fn keep_proof(&mut self, digest: &str, proof: &KeptProof) -> IdeResult<()> {
        sqlx::query(
            "INSERT INTO proof (digest, mime, bytes, at_ms) VALUES (?, ?, ?, ?) \
             ON CONFLICT (digest) DO UPDATE SET at_ms = max(at_ms, excluded.at_ms)",
        )
        .bind(digest)
        .bind(&proof.mime)
        .bind(proof.bytes as i64)
        .bind(proof.at_ms)
        .execute(&mut self.conn)
        .await
        .map(|_| ())
        .map_err(|e| db_error(&self.path, &e))
    }

    /// Digests written to each file of the agreement, the newest last.
    pub async fn written(&mut self) -> IdeResult<HashMap<String, Vec<String>>> {
        let rows = sqlx::query("SELECT path, digest FROM written ORDER BY path, seq")
            .fetch_all(&mut self.conn)
            .await
            .map_err(|e| db_error(&self.path, &e))?;
        let mut out: HashMap<String, Vec<String>> = HashMap::new();
        for row in &rows {
            let get = |i: usize| row.try_get::<String, _>(i).map_err(|e| db_error(&self.path, &e));
            out.entry(get(0)?).or_default().push(get(1)?);
        }
        Ok(out)
    }

    /// Notes that `path` is about to hold content with `digest`.
    pub async fn note_written(&mut self, path: &str, digest: &str) -> IdeResult<()> {
        sqlx::query(
            "INSERT OR REPLACE INTO written (path, digest, seq) \
             VALUES (?1, ?2, (SELECT coalesce(max(seq), 0) + 1 FROM written WHERE path = ?1))",
        )
        .bind(path)
        .bind(digest)
        .execute(&mut self.conn)
        .await
        .map(|_| ())
        .map_err(|e| db_error(&self.path, &e))
    }

    pub async fn pending_files(&mut self) -> IdeResult<Vec<(String, String)>> {
        let rows = sqlx::query("SELECT path, text FROM pending_file ORDER BY path")
            .fetch_all(&mut self.conn)
            .await
            .map_err(|e| db_error(&self.path, &e))?;
        rows.iter()
            .map(|row| Ok((row.try_get(0)?, row.try_get(1)?)))
            .collect::<Result<_, sqlx::Error>>()
            .map_err(|e| db_error(&self.path, &e))
    }

    pub async fn file_done(&mut self, file: &str) -> IdeResult<()> {
        sqlx::query("DELETE FROM pending_file WHERE path = ?")
            .bind(file)
            .execute(&mut self.conn)
            .await
            .map(|_| ())
            .map_err(|e| db_error(&self.path, &e))
    }

    /// The newest events first.
    pub async fn events(&mut self, limit: u32) -> IdeResult<Vec<PastEvent>> {
        let rows =
            sqlx::query("SELECT seq, revision, at_ms, actor, what, detail, tasks FROM event ORDER BY seq DESC LIMIT ?")
                .bind(limit)
                .fetch_all(&mut self.conn)
                .await
                .map_err(|e| db_error(&self.path, &e))?;
        rows.iter()
            .map(|row| {
                let fail = |e: sqlx::Error| db_error(&self.path, &e);
                let actor: String = row.try_get(3).map_err(fail)?;
                let tasks: String = row.try_get(6).map_err(fail)?;
                Ok(PastEvent {
                    seq: row.try_get(0).map_err(fail)?,
                    revision: row.try_get(1).map_err(fail)?,
                    at_ms: row.try_get(2).map_err(fail)?,
                    actor: parse(&self.path, "event", &actor)?,
                    what: row.try_get(4).map_err(fail)?,
                    detail: row.try_get(5).map_err(fail)?,
                    tasks: parse(&self.path, "event", &tasks)?,
                })
            })
            .collect()
    }
}

async fn put(tx: &mut SqliteConnection, item: &Write) -> Result<(), sqlx::Error> {
    let query = match &item.json {
        Some(text) => sqlx::query("INSERT OR REPLACE INTO item (kind, id, position, json) VALUES (?, ?, ?, ?)")
            .bind(item.kind)
            .bind(&item.id)
            .bind(item.position)
            .bind(text),
        None => sqlx::query("DELETE FROM item WHERE kind = ? AND id = ?").bind(item.kind).bind(&item.id),
    };
    query.execute(&mut *tx).await.map(drop)
}

async fn write(tx: &mut SqliteConnection, path: &Path, commit: &mut Commit<'_>) -> IdeResult<()> {
    let items = writes(commit.before, commit.after)?;
    let event = &commit.event;
    let (actor, tasks) = (json(&event.actor)?, json(&event.tasks)?);
    let mut effects = Vec::with_capacity(commit.effects.len());
    for effect in commit.effects {
        effects.push((effect, json(effect)?));
    }
    let end = match &commit.end {
        None => None,
        Some(EffectEnd::Ended { id, outcome }) => Some((id, json(outcome)?, None)),
        Some(EffectEnd::Again { id, due_ms, outcome }) => Some((id, json(outcome)?, Some(*due_ms))),
    };
    let receipt = commit.receipt.as_ref().map(|r| Ok::<_, IdeError>((r, json(&r.receipt)?))).transpose()?;
    let revision = commit.after.revision;
    let run = async {
        for item in &items {
            put(tx, item).await?;
        }
        let seq =
            sqlx::query("INSERT INTO event (revision, at_ms, actor, what, detail, tasks) VALUES (?, ?, ?, ?, ?, ?)")
                .bind(revision)
                .bind(event.at_ms)
                .bind(&actor)
                .bind(&event.what)
                .bind(&event.detail)
                .bind(&tasks)
                .execute(&mut *tx)
                .await?
                .last_insert_rowid();
        for (effect, text) in &effects {
            sqlx::query("INSERT INTO effect (id, event, json, due_ms) VALUES (?, ?, ?, ?)")
                .bind(&effect.id)
                .bind(seq)
                .bind(text)
                .bind(effect.due_ms)
                .execute(&mut *tx)
                .await?;
        }
        for id in commit.dropped {
            sqlx::query(
                "UPDATE effect SET ended_ms = ?, outcome = '\"dropped\"' \
                 WHERE id = ? AND ended_ms IS NULL AND started_ms IS NULL",
            )
            .bind(event.at_ms)
            .bind(id)
            .execute(&mut *tx)
            .await?;
        }
        match &end {
            None => {}
            Some((id, outcome, None)) => {
                sqlx::query("UPDATE effect SET ended_ms = ?, outcome = ? WHERE id = ?")
                    .bind(event.at_ms)
                    .bind(outcome)
                    .bind(*id)
                    .execute(&mut *tx)
                    .await?;
            }
            Some((id, outcome, Some(due))) => {
                sqlx::query(
                    "UPDATE effect SET started_ms = NULL, interrupted = 1, due_ms = ?, outcome = ? WHERE id = ?",
                )
                .bind(*due)
                .bind(outcome)
                .bind(*id)
                .execute(&mut *tx)
                .await?;
            }
        }
        if let Some((r, text)) = &receipt {
            sqlx::query("INSERT INTO request (id, event, actor, digest, receipt) VALUES (?, ?, ?, ?, ?)")
                .bind(&r.id)
                .bind(seq)
                .bind(&actor)
                .bind(&r.digest)
                .bind(text)
                .execute(&mut *tx)
                .await?;
        }
        Ok::<_, sqlx::Error>(())
    };
    run.await.map_err(|e| db_error(path, &e))
}

/// Proof files, named by the digest of their content.
#[derive(Clone, Debug)]
pub struct ProofStore {
    dir: PathBuf,
}

impl ProofStore {
    pub fn new(data: &Path) -> Self {
        Self { dir: data.join("proof") }
    }

    fn file(&self, digest: &str) -> Option<PathBuf> {
        let plain = digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        plain.then(|| self.dir.join(&digest[..2]).join(digest))
    }

    /// Stores `bytes` and returns their digest. A damaged earlier copy is replaced.
    pub fn keep(&self, bytes: &[u8]) -> IdeResult<String> {
        let digest = blake3::hash(bytes).to_hex().to_string();
        let file = self.file(&digest).ok_or_else(|| IdeError::internal("digest"))?;
        let same = std::fs::read(&file).is_ok_and(|old| old == bytes);
        if !same {
            let dir = file.parent().ok_or_else(|| IdeError::internal("proof folder"))?;
            std::fs::create_dir_all(dir)?;
            ide_vfs::write_atomic_strict(&file, bytes)?;
        }
        Ok(digest)
    }

    pub fn path(&self, digest: &str) -> Option<PathBuf> {
        self.file(digest).filter(|f| f.is_file())
    }
}

#[cfg(test)]
mod upgrade_tests;

#[cfg(test)]
mod tests {
    use super::*;

    fn event() -> Event {
        Event { at_ms: 1.0, actor: Actor::Host, what: "test".into(), detail: None, tasks: vec![] }
    }

    async fn created(data: &Path, state: &mut State) -> Store {
        let commit = Commit {
            before: None,
            after: state,
            event: event(),
            effects: &[],
            dropped: &BTreeSet::new(),
            end: None,
            receipt: None,
        };
        Store::create(data, commit, &[]).await.unwrap()
    }

    #[tokio::test]
    async fn a_new_field_of_the_record_is_stored_with_the_rest() {
        let dir = tempfile::tempdir().unwrap();
        let mut state = State::new("p", "Project", "web");
        state.tasks.insert(1, TaskRecord::new(1, "One", 5.0));
        state.plan.outcome = "Works".into();
        state.revision = 3;
        let mut store = created(dir.path(), &mut state).await;
        assert_eq!(store.load().await.unwrap().state, state);
        assert_eq!(store.revision().await.unwrap(), 3);
    }

    #[tokio::test]
    async fn a_number_that_cannot_be_read_back_is_refused_and_nothing_is_stored() {
        let dir = tempfile::tempdir().unwrap();
        let mut state = State::new("p", "Project", "web");
        let mut store = created(dir.path(), &mut state).await;
        let mut after = state.clone();
        after.tasks.insert(1, TaskRecord::new(1, "One", f64::NAN));
        let commit = Commit {
            before: Some(&state),
            after: &mut after,
            event: event(),
            effects: &[],
            dropped: &BTreeSet::new(),
            end: None,
            receipt: None,
        };
        assert_eq!(store.commit(commit).await.unwrap_err().kind, ErrorKind::InvalidInput);
        assert!(store.load().await.unwrap().state.tasks.is_empty());
    }

    #[tokio::test]
    async fn a_broken_foreign_or_newer_database_is_refused_and_left_alone() {
        let dir = tempfile::tempdir().unwrap();
        let file = Store::path(dir.path());
        std::fs::write(&file, b"this is not a database, but somebody's file that is long enough").unwrap();
        let before = std::fs::read(&file).unwrap();
        assert!(Store::open(dir.path()).await.is_err());
        assert_eq!(std::fs::read(&file).unwrap(), before);

        std::fs::remove_file(&file).unwrap();
        let mut other = Store::connect(&file, true).await.unwrap();
        sqlx::query("CREATE TABLE mine (a)").execute(&mut other.conn).await.unwrap();
        drop(other);
        assert!(Store::open(dir.path()).await.is_err());

        let newer = tempfile::tempdir().unwrap();
        let mut store = created(newer.path(), &mut State::new("p", "P", "web")).await;
        sqlx::query("PRAGMA user_version = 5").execute(&mut store.conn).await.unwrap();
        drop(store);
        let error = Store::open(newer.path()).await.err().unwrap();
        assert_eq!(error.kind, ErrorKind::Unavailable);
        assert_eq!(
            error.message,
            "This factory was last run by a newer OpenIDEA (record format 5, this one reads 4). \
             Update OpenIDEA to open it. Nothing was changed."
        );
    }

    /// A store as the version before this one left it, with an item, an event, an effect, a request,
    /// a proof, a written file and one that is still to be written.
    async fn format_1(data: &Path) -> State {
        older(data, 1).await
    }

    /// The same as the version left it that wrote `format`.
    async fn older(data: &Path, format: i64) -> State {
        let mut state = State::new("p", "Orders", "web");
        state.tasks.insert(1, TaskRecord::new(1, "Refuse orders after closing", 5.0));
        state.revision = 3;
        let effect = Effect {
            id: "e1".into(),
            kind: crate::state::EffectKind::PauseAll,
            task: None,
            at_ms: 1.0,
            attempts: 0,
            started_ms: None,
            interrupted: false,
            due_ms: 0.0,
        };
        let receipt =
            FactoryReceipt { revision: 3, task: Some(1), message: None, made: None, next: None, repeated: false };
        let commit = Commit {
            before: None,
            after: &mut state,
            event: event(),
            effects: &[effect],
            dropped: &BTreeSet::new(),
            end: None,
            receipt: Some(Receipt { id: "r1".into(), digest: "d".into(), receipt }),
        };
        let files = [(".openidea/factory/plan.md".to_owned(), "# Orders".to_owned())];
        let mut store = Store::create(data, commit, &files).await.unwrap();
        store.keep_proof("d1", &KeptProof { mime: "text/plain".into(), bytes: 3.0, at_ms: 2.0 }).await.unwrap();
        store.note_written("plan.md", "w1").await.unwrap();
        store.alive(7.0, true).await.unwrap();
        // The fields that are new since were not written then.
        let new_in_2 = [
            "overview",
            "sheet",
            "movesWanted",
            "notSecret",
            "sheetDecided",
            "workspaceMs",
            "ticketMoves",
            "startCommit",
            "leftPatch",
        ];
        let new_in_2 = new_in_2.iter().copied().chain(["card.own"]).filter(|_| format < 2);
        let new_in_3 = ["card.repository", "workspace.on", "sheetContents", "sheetIncluded"];
        let new = new_in_2.chain(new_in_3.into_iter().filter(|_| format < 3));
        let new = new.chain(["card.fromBranch", "card.startsOver"]);
        for field in new.map(|f| format!("$.{f}")) {
            sqlx::query("UPDATE item SET json = json_remove(json, ?) WHERE kind = 'task'")
                .bind(field)
                .execute(&mut store.conn)
                .await
                .unwrap();
        }
        let new_in_2 = ["$.startedMs", "$.outward", "$.delegation.commit", "$.delegation.ownFiles"];
        let new = new_in_2.into_iter().filter(|_| format < 2);
        let new_in_3 = ["$.repositories", "$.network", "$.connections", "$.notices"];
        let new = new.chain(new_in_3.into_iter().filter(|_| format < 3));
        for field in new.chain(["$.designLocal", "$.kindFrom"]) {
            sqlx::query("UPDATE item SET json = json_remove(json, ?) WHERE kind = 'project'")
                .bind(field)
                .execute(&mut store.conn)
                .await
                .unwrap();
        }
        let number = match format {
            1 => "PRAGMA user_version = 1",
            2 => "PRAGMA user_version = 2",
            _ => "PRAGMA user_version = 3",
        };
        sqlx::query(number).execute(&mut store.conn).await.unwrap();
        store.conn.close().await.unwrap();
        state.alive_ms = 7.0;
        state
    }

    /// Every row of every table, as text.
    async fn rows(file: &Path) -> Vec<String> {
        let mut store = Store::connect(file, false).await.unwrap();
        let mut all = Vec::new();
        for (table, sql) in [
            ("meta", "SELECT json_array(key, value) FROM meta ORDER BY key"),
            ("item", "SELECT json_array(kind, id, position, json) FROM item ORDER BY kind, id"),
            ("event", "SELECT json_array(seq, revision, at_ms, actor, what, detail, tasks) FROM event ORDER BY seq"),
            (
                "effect",
                "SELECT json_array(seq, id, event, json, attempts, started_ms, due_ms, interrupted, ended_ms, outcome) \
                 FROM effect ORDER BY seq",
            ),
            ("request", "SELECT json_array(id, event, actor, digest, receipt) FROM request ORDER BY id"),
            ("proof", "SELECT json_array(digest, mime, bytes, at_ms) FROM proof ORDER BY digest"),
            ("written", "SELECT json_array(path, digest, seq) FROM written ORDER BY path, digest"),
            ("pending_file", "SELECT json_array(path, text) FROM pending_file ORDER BY path"),
        ] {
            let found = sqlx::query(sql).fetch_all(&mut store.conn).await.unwrap();
            assert!(!found.is_empty(), "{table} is empty");
            all.extend(found.iter().map(|row| format!("{table} {}", row.get::<String, _>(0))));
        }
        store.conn.close().await.unwrap();
        all
    }

    async fn format_of(file: &Path) -> i64 {
        let mut store = Store::connect(file, false).await.unwrap();
        let version = store.number("PRAGMA user_version").await.unwrap();
        store.conn.close().await.unwrap();
        version
    }

    #[tokio::test]
    async fn a_record_of_an_older_format_is_read_as_it_is_and_gets_the_new_one_from_the_writer() {
        for format in [1, 2, 3] {
            becomes_the_newest(format).await;
        }
    }

    async fn becomes_the_newest(format: i64) {
        let dir = tempfile::tempdir().unwrap();
        let state = older(dir.path(), format).await;
        let file = Store::path(dir.path());
        let before = rows(&file).await;

        let mut reader = Store::open(dir.path()).await.unwrap().unwrap();
        assert_eq!(reader.load().await.unwrap().state, state);
        reader.conn.close().await.unwrap();
        assert_eq!(format_of(&file).await, format, "who only reads changes nothing");
        assert!(!dir.path().join(kept_name(format)).exists());
        let bytes = std::fs::read(&file).unwrap();
        assert_eq!(Store::look(dir.path()).await.unwrap(), Some(state.clone()));
        assert_eq!(std::fs::read(&file).unwrap(), bytes, "a glance changes nothing");

        let mut writer = Store::open(dir.path()).await.unwrap().unwrap();
        writer.migrate().await.unwrap();
        let loaded = writer.load().await.unwrap();
        assert_eq!((loaded.state, loaded.effects.len(), loaded.proof.len(), loaded.closed), (state, 1, 1, true));
        writer.conn.close().await.unwrap();
        let mut after = rows(&file).await;
        let told = after.iter().position(|r| r.starts_with("meta") && r.contains("upgraded")).unwrap();
        after.remove(told);
        assert!(after.iter().all(|r| !r.contains("upgraded")));
        // The project's own row says what is new in format 4.
        let project = |rows: &mut Vec<String>| rows.retain(|r| !r.starts_with(r#"item ["project""#));
        let mut before = before;
        project(&mut before);
        project(&mut after);
        assert_eq!((format_of(&file).await, after), (SCHEMA, before));
        for from in 1..SCHEMA {
            let copy = dir.path().join(kept_name(from));
            assert_eq!(copy.exists(), from >= format, "{format}: {}", copy.display());
            if copy.exists() {
                assert_eq!(format_of(&copy).await, from);
            }
        }
    }

    #[tokio::test]
    async fn the_copy_of_format_1_holds_everything_and_is_made_once() {
        let dir = tempfile::tempdir().unwrap();
        let state = format_1(dir.path()).await;
        let (file, copy) = (Store::path(dir.path()), dir.path().join(kept_name(1)));
        let before = rows(&file).await;

        // Something is only in the journal yet, and belongs to the copy as well.
        let mut writer = Store::open(dir.path()).await.unwrap().unwrap();
        writer.note_written("checks.lock", "w2").await.unwrap();
        writer.migrate().await.unwrap();
        let names = |dir: &Path| -> Vec<String> {
            let all = std::fs::read_dir(dir).unwrap();
            all.map(|e| e.unwrap().file_name().into_string().unwrap()).filter(|n| n.ends_with(".part")).collect()
        };
        assert!(names(dir.path()).is_empty());
        let kept = std::fs::read(&copy).unwrap();
        writer.migrate().await.unwrap();
        writer.conn.close().await.unwrap();
        let mut again = Store::open(dir.path()).await.unwrap().unwrap();
        again.migrate().await.unwrap();
        again.conn.close().await.unwrap();
        assert_eq!(std::fs::read(&copy).unwrap(), kept, "it is not written again");

        // Under its first name it is a factory's record of format 1.
        let back = tempfile::tempdir().unwrap();
        std::fs::copy(&copy, Store::path(back.path())).unwrap();
        assert_eq!(format_of(&Store::path(back.path())).await, 1);
        let mut old = Store::open(back.path()).await.unwrap().unwrap();
        assert_eq!(old.load().await.unwrap().state, state);
        old.conn.close().await.unwrap();
        let mut there = rows(&Store::path(back.path())).await;
        let late = there.iter().position(|r| r.contains("checks.lock")).unwrap();
        there.remove(late);
        assert_eq!(there, before);
    }

    #[tokio::test]
    async fn a_copy_from_before_is_kept() {
        let dir = tempfile::tempdir().unwrap();
        format_1(dir.path()).await;
        let copy = dir.path().join(kept_name(1));
        std::fs::write(&copy, "an earlier copy").unwrap();
        let mut writer = Store::open(dir.path()).await.unwrap().unwrap();
        writer.migrate().await.unwrap();
        writer.conn.close().await.unwrap();
        assert_eq!(std::fs::read(&copy).unwrap(), b"an earlier copy");
        assert_eq!(format_of(&Store::path(dir.path())).await, SCHEMA);
    }

    #[tokio::test]
    async fn without_a_copy_the_record_stays_in_format_1() {
        let dir = tempfile::tempdir().unwrap();
        let state = format_1(dir.path()).await;
        let file = Store::path(dir.path());
        let before = std::fs::read(&file).unwrap();
        // Nothing can be written where the copy is made.
        std::fs::create_dir(dir.path().join(format!("{}.part", kept_name(1)))).unwrap();

        let mut writer = Store::open(dir.path()).await.unwrap().unwrap();
        let error = writer.migrate().await.unwrap_err();
        assert_eq!(error.kind, ErrorKind::Io);
        assert!(error.message.contains(&dir.path().display().to_string()), "{}", error.message);
        assert_eq!(writer.load().await.unwrap().state, state, "it can still be read");
        writer.conn.close().await.unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), before);
        assert_eq!(format_of(&file).await, 1);
        assert!(!dir.path().join(kept_name(1)).exists());
    }

    #[tokio::test]
    async fn a_new_record_has_the_newest_format_and_no_copy() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = created(dir.path(), &mut State::new("p", "P", "web")).await;
        store.migrate().await.unwrap();
        store.conn.close().await.unwrap();
        assert_eq!(format_of(&Store::path(dir.path())).await, SCHEMA);
        assert!((1..SCHEMA).all(|from| !dir.path().join(kept_name(from)).exists()));
    }

    #[tokio::test]
    async fn an_activation_that_never_finished_leaves_no_factory() {
        let dir = tempfile::tempdir().unwrap();
        drop(Store::connect(&Store::path(dir.path()), true).await.unwrap());
        assert!(Store::open(dir.path()).await.unwrap().is_none());
        created(dir.path(), &mut State::new("p", "P", "web")).await;
        assert!(Store::open(dir.path()).await.unwrap().is_some());
    }

    #[test]
    fn proof_is_named_by_its_content_and_a_damaged_copy_is_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let proof = ProofStore::new(dir.path());
        let digest = proof.keep(b"run 1").unwrap();
        assert_eq!(proof.keep(b"run 1").unwrap(), digest);
        std::fs::write(proof.path(&digest).unwrap(), b"other").unwrap();
        proof.keep(b"run 1").unwrap();
        assert_eq!(std::fs::read(proof.path(&digest).unwrap()).unwrap(), b"run 1");
        assert!(proof.path("../../etc/passwd").is_none());
    }
}
