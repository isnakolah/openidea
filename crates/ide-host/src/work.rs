//! What this host works on, for a desktop that keeps its computer awake meanwhile.

use crate::Host;
use crate::ops::build::Building;
use ide_agent::{AgentEvent, AgentManager};
use ide_core::IdeEvent;
use ide_core::event::DebugEvent;
use ide_core::work::Work;
use std::sync::Arc;

pub type WorkObserver = Arc<dyn Fn() + Send + Sync>;

impl Host {
    /// The work of every project, those without a window included.
    pub fn work_in_progress(&self) -> Work {
        let sessions = self.debugger.sessions(None);
        Work {
            agents: self.projects().iter().any(|p| p.agents.is_working()) || self.automations.agents_working(),
            runs: self.processes.has_live_runs(),
            // One that is suspended waits for the user.
            debugging: sessions.iter().any(|s| self.debugger.session_suspended(s.id) == Some(false)),
            builds: Building::any(self),
        }
    }

    /// Sets what is told when an agent may have started or stopped working, on the thread that made
    /// the change. It concerns the projects opened afterwards. Other work is told in events
    /// ([`changes_work`]).
    pub fn set_work_observer(&self, observer: WorkObserver) {
        *self.work_observer.write() = Some(observer);
    }

    pub(crate) fn observe_agents(&self, agents: &AgentManager) {
        let Some(changed) = self.work_observer.read().clone() else { return };
        agents.subscribe_as(
            "__work__",
            Arc::new(move |event| {
                if matches!(event, AgentEvent::Task { .. } | AgentEvent::Removed { .. }) {
                    changed();
                }
            }),
        );
    }
}

/// Whether `event` says that work started, ended or waits.
pub fn changes_work(event: &IdeEvent) -> bool {
    match event {
        IdeEvent::RunExited { .. }
        | IdeEvent::RunsChanged { .. }
        | IdeEvent::BuildsChanged { .. }
        | IdeEvent::CheckoutActivity { .. } => true,
        IdeEvent::Debug { event, .. } => matches!(
            event,
            DebugEvent::Started { .. }
                | DebugEvent::Stopped { .. }
                | DebugEvent::Continued { .. }
                | DebugEvent::Terminated
                | DebugEvent::Exited { .. }
        ),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::HostConfig;
    use ide_core::ids::DebugSessionId;

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_open_project_alone_is_no_work() {
        let dir = tempfile::tempdir().unwrap();
        let base = ide_core::canonicalize(dir.path()).unwrap();
        let root = base.join("orders");
        std::fs::create_dir(&root).unwrap();
        let host = Host::new(HostConfig::for_test(&base)).shared();
        host.set_work_observer(Arc::new(|| {}));
        host.open_project("main", &root).unwrap();
        assert_eq!(host.work_in_progress(), Work::default());
        assert!(host.project("main").unwrap().agents.subscribers().contains(&"__work__".to_owned()));
        host.shutdown().await;
    }

    #[test]
    fn output_and_indexing_change_no_work() {
        let debug = |event| IdeEvent::Debug { session: DebugSessionId(1), event };
        assert!(changes_work(&IdeEvent::RunsChanged { root: "/orders".into() }));
        assert!(changes_work(&IdeEvent::BuildsChanged { root: "/orders".into() }));
        assert!(changes_work(&debug(DebugEvent::Continued { thread_id: 1, all_threads_continued: true })));
        assert!(changes_work(&debug(DebugEvent::Terminated)));
        assert!(!changes_work(&debug(DebugEvent::Output { category: "stdout".into(), output: "ready".into() })));
        assert!(!changes_work(&IdeEvent::IndexState { scan: None, indexing: true, files: 0, symbols: 0 }));
    }
}
