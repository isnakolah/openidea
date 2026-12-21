//! The IDE's tools for a swarm member on another machine: the sessions-only server, reached over
//! a reverse forward on the swarm's SSH connection (bound to that machine's loopback) with the
//! member's session nonce. The member keeps its own tools on the checkout there; the IDE's act on
//! this computer's checkout, as for any session.

use crate::machines::SwarmForward;
use crate::{AgentEntry, Task, TaskRemote};
use ide_core::{IdeError, IdeResult};
use serde_json::{Value, json};
use std::path::Path;
use std::sync::Arc;

/// The forward a remote member reaches the IDE's tools through; dropping it closes the forward
/// and stops the server accepting requests addressed to that port.
pub(super) struct IdeMcpForward {
    forward: SwarmForward,
    accepted: ide_mcp::ForwardedPorts,
}

impl Drop for IdeMcpForward {
    fn drop(&mut self) {
        self.accepted.remove(self.forward.port);
    }
}

/// The member's entry for the server at the forwarded `port` there: its token and the session's
/// nonce travel as headers, which reach the agent in its configuration, never its command line.
pub(super) fn http_entry(port: u16, token: &str, nonce: &str, project: &Path) -> Value {
    json!({
        "type": "http",
        "name": crate::BUILTIN_SERVER,
        "url": ide_mcp::endpoint_url_at(std::net::Ipv4Addr::LOCALHOST.into(), port, project),
        "headers": [
            { "name": "Authorization", "value": format!("Bearer {token}") },
            { "name": ide_mcp::SESSION_NONCE_HEADER, "value": nonce },
        ],
    })
}

impl Task {
    /// The IDE's server for this session on `remote.machine`, and the forward it goes through.
    /// When it can't be reached the member starts without it, and the task says why, once.
    pub(super) async fn remote_ide_mcp(
        self: &Arc<Self>,
        remote: &TaskRemote,
        init: &crate::acp::Negotiated,
        driver: crate::provider::Driver,
        nonce: &str,
        project: Option<&Path>,
        epoch: u64,
    ) -> (Vec<Value>, Option<Arc<IdeMcpForward>>) {
        // Native Codex supports streamable HTTP in its thread configuration.
        let http = init.mcp("http") || driver == crate::provider::Driver::Codex;
        let project = project.unwrap_or(&self.shared.paths.project_root);
        match self.open_remote_ide_mcp(remote, http, nonce, project).await {
            Ok((entry, forward)) => (vec![entry], Some(Arc::new(forward))),
            Err(e) => {
                let message = format!("Started without the IDE's tools: {}.", e.message);
                let told = self
                    .state
                    .lock()
                    .history
                    .conversation
                    .main
                    .entries
                    .iter()
                    .any(|entry| matches!(entry, AgentEntry::Error { message: m, .. } if *m == message));
                if !told {
                    self.push_entry(AgentEntry::Error { message, warning: false });
                    self.persist_soon_for_epoch(epoch);
                }
                (Vec::new(), None)
            }
        }
    }

    /// Forwards the sessions-only server to `remote.machine` for this session. An error says why
    /// the member starts without the IDE's tools.
    async fn open_remote_ide_mcp(
        &self,
        remote: &TaskRemote,
        http: bool,
        nonce: &str,
        project: &Path,
    ) -> IdeResult<(Value, IdeMcpForward)> {
        if !http {
            return Err(IdeError::unavailable("the agent can't reach an MCP server over HTTP"));
        }
        let server = self
            .shared
            .workbench_mcp_hook
            .read()
            .as_ref()
            .and_then(|hook| hook())
            .ok_or_else(|| IdeError::unavailable("the IDE's MCP server for agent sessions is not running"))?;
        let discovery = std::fs::read(&server.discovery)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<ide_mcp::Discovery>(&bytes).ok())
            .ok_or_else(|| IdeError::unavailable("the IDE's MCP server for agent sessions is not running"))?;
        let machines = self
            .shared
            .machines
            .read()
            .clone()
            .ok_or_else(|| IdeError::unavailable("other machines can't be reached from here"))?;
        let forward = machines.forward_swarm(&remote.machine, discovery.port).await?;
        server.forwarded.accept(forward.port);
        let entry = http_entry(forward.port, &discovery.token, nonce, project);
        Ok((entry, IdeMcpForward { forward, accepted: server.forwarded }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_entry_names_the_forwarded_port_and_carries_its_credentials_as_headers() {
        let entry = http_entry(40123, "tok", "nonce", Path::new("/work/app"));
        assert_eq!(entry["type"], "http");
        assert_eq!(entry["name"], "OpenIDEA");
        let url = entry["url"].as_str().unwrap();
        assert!(url.starts_with("http://127.0.0.1:40123/mcp?project="), "{url}");
        assert_eq!(
            entry["headers"],
            json!([
                { "name": "Authorization", "value": "Bearer tok" },
                { "name": "x-openidea-mcp-nonce", "value": "nonce" },
            ])
        );
    }
}
