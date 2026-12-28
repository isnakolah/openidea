//! System Settings › Keep the computer awake: gives `ide-keep-awake` the settings and the work of
//! this app and of the remote hosts its windows are connected to, and tells the windows what holds.
use crate::state::AppState;
use ide_command::desktop_command;
use ide_core::work::Work;
use ide_core::{IdeError, IdeEvent, IdeResult};
use ide_keep_awake::lid::{self, Refusal};
use ide_keep_awake::{Ask, Decision, Power, Reason, SUPPORTED, Setting};
use ide_workspace::SettingsScope;
use parking_lot::Mutex;
use serde::Serialize;
use specta::Type;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State, Window};
use tokio::sync::Notify;

/// Changes come in bursts, which one look covers.
const SETTLE: Duration = Duration::from_secs(1);
/// How long quitting waits for sleep to be restored. The watchdog does it when this is too short.
const QUIT_WAIT: Duration = Duration::from_secs(5);
const LID_SETTING: &str = "general.keepAwakeLidClosed";

/// Looking runs programs: only on a blocking thread, with the lock held for as long.
type Awake = Arc<Mutex<Option<ide_keep_awake::KeepAwake<Power>>>>;

struct KeepAwake {
    changed: Notify,
    /// `None` once the app exits.
    awake: Awake,
    /// What the windows were told last.
    shown: Mutex<Decision>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum KeepAwakeReason {
    Working,
    Open,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct KeepAwakeStatus {
    /// Why the computer is kept awake; `null` while it isn't.
    pub reason: Option<KeepAwakeReason>,
    /// It stays awake with the lid closed, too.
    pub lid_closed: bool,
    /// It would be kept awake, but the battery is low.
    pub low_battery: bool,
    /// "Also with the lid closed" is on, and the rule it needs is installed.
    pub lid_allowed: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum KeepAwakeLidAnswer {
    Done,
    /// The person closed the password prompt.
    Cancelled,
    Failed {
        message: String,
    },
}

pub fn start(app: &AppHandle) {
    if !SUPPORTED {
        return;
    }
    let marker = app.state::<AppState>().local_data_dir.join("keep-awake-lid");
    let awake = Arc::new(Mutex::new(Some(ide_keep_awake::KeepAwake::new(Power, marker))));
    app.manage(KeepAwake { changed: Notify::new(), awake, shown: Mutex::default() });
    tauri::async_runtime::spawn(follow(app.clone()));
}

/// Releases the hold before the process ends. A closed laptop goes to sleep then, unless the app
/// comes back at once.
pub fn stop(app: &AppHandle, restart: bool) {
    let Some(keep) = app.try_state::<KeepAwake>() else { return };
    let awake = keep.awake.clone();
    let (done, wait) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        if let Some(mut awake) = awake.lock().take() {
            awake.stop(!restart);
        }
        let _ = done.send(());
    });
    if wait.recv_timeout(QUIT_WAIT).is_err() {
        tracing::warn!("sleep is not restored yet: the watchdog does it");
    }
}

/// An agent may have started or stopped working.
pub fn work_changed(app: &AppHandle) {
    if let Some(keep) = app.try_state::<KeepAwake>() {
        keep.changed.notify_one();
    }
}

pub fn heard(app: &AppHandle, event: &IdeEvent) {
    if matches!(event, IdeEvent::SettingsChanged { .. }) || ide_host::work::changes_work(event) {
        work_changed(app);
    }
}

fn settings(app: &AppHandle) -> (Setting, bool) {
    app.state::<AppState>()
        .global_settings
        .read_effective(|s| (Setting::of(&s.general.keep_awake), s.general.keep_awake_lid_closed))
}

async fn follow(app: AppHandle) {
    let keep = app.state::<KeepAwake>();
    loop {
        let (setting, lid) = settings(&app);
        let work = if setting == Setting::WhileWorking { work(&app).await } else { Work::default() };
        let awake = keep.awake.clone();
        let looked = tauri::async_runtime::spawn_blocking(move || {
            let mut awake = awake.lock();
            let awake = awake.as_mut()?;
            let again = awake.update(Ask { setting, lid, work }, Instant::now());
            Some((again, awake.status()))
        });
        let Ok(Some((again, status))) = looked.await else { return };
        show(&app, status);
        let changed = keep.changed.notified();
        match again {
            Some(again) => {
                let _ = tokio::time::timeout(again, changed).await;
            }
            None => changed.await,
        }
        tokio::time::sleep(SETTLE).await;
    }
}

fn show(app: &AppHandle, status: Decision) {
    let before = std::mem::replace(&mut *app.state::<KeepAwake>().shown.lock(), status);
    if before != status {
        app.state::<AppState>().sink.emit(IdeEvent::KeepAwakeChanged);
    }
}

async fn work(app: &AppHandle) -> Work {
    let state = app.state::<AppState>();
    let host = state.host.clone();
    let here = tauri::async_runtime::spawn_blocking(move || host.work_in_progress()).await.unwrap_or_default();
    if here.any() {
        return here;
    }
    for (_, connection) in state.remote_dev.all() {
        let there = connection.work().await;
        if there.any() {
            return there;
        }
    }
    here
}

/// Whether this computer is kept awake and why, for the status bar and Settings.
#[desktop_command(trust = always)]
#[tauri::command]
#[specta::specta]
pub async fn keep_awake_status(app: AppHandle) -> IdeResult<KeepAwakeStatus> {
    let status = app.try_state::<KeepAwake>().map(|keep| *keep.shown.lock()).unwrap_or_default();
    let (reason, lid_closed) = match status {
        Decision::Awake { reason: Reason::Working, lid } => (Some(KeepAwakeReason::Working), lid),
        Decision::Awake { reason: Reason::Open, lid } => (Some(KeepAwakeReason::Open), lid),
        Decision::Rest | Decision::LowBattery => (None, false),
    };
    Ok(KeepAwakeStatus {
        reason,
        lid_closed,
        low_battery: status == Decision::LowBattery,
        lid_allowed: settings(&app).1 && lid::is_installed(&Power),
    })
}

/// Turns "Also with the lid closed" on, after the system's password prompt if the rule it needs is
/// not installed, or off, which removes the rule. The setting changes only when that worked.
#[desktop_command(trust = outside_restricted)]
#[tauri::command]
#[specta::specta]
pub async fn keep_awake_set_lid(
    app: AppHandle,
    window: Window,
    state: State<'_, AppState>,
    on: bool,
) -> IdeResult<KeepAwakeLidAnswer> {
    let Some(keep) = app.try_state::<KeepAwake>() else {
        return Err(IdeError::invalid("OpenIDEA can't keep this computer awake"));
    };
    let awake = keep.awake.clone();
    let changed = tauri::async_runtime::spawn_blocking(move || {
        if on {
            // Without the lock: the prompt waits for the person.
            lid::install(&Power)?;
            if let Some(awake) = awake.lock().as_mut() {
                awake.lid_allowed();
            }
            return Ok(());
        }
        awake.lock().as_mut().map_or(Ok(()), |awake| awake.forbid_lid()).map_err(|e| Refusal::Failed(e.to_string()))
    });
    match changed.await.map_err(|e| IdeError::internal(e.to_string()))? {
        Ok(()) => {}
        Err(Refusal::Cancelled) => return Ok(KeepAwakeLidAnswer::Cancelled),
        Err(Refusal::Failed(message)) => return Ok(KeepAwakeLidAnswer::Failed { message }),
    }
    // Its event also wakes `follow`.
    let (key, value) = (LID_SETTING.to_owned(), on.to_string());
    crate::commands::app::settings_set(window, SettingsScope::Global, key, value).await?;
    state.sink.emit(IdeEvent::KeepAwakeChanged);
    Ok(KeepAwakeLidAnswer::Done)
}

ide_command::desktop_domain!(keep_awake_set_lid, keep_awake_status);
