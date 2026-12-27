//! The VPN connections the operating system manages, for resources that answer only from the
//! company network: whether each is connected, and connecting one. macOS only (`scutil --nc`);
//! elsewhere there are none.

use ide_core::{IdeError, IdeResult, error::ErrorKind};
use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzVpn {
    /// The system's id of the service; what [`connect`] takes.
    pub id: String,
    /// As the system names it; `scutil` may cut a long name short.
    pub name: String,
    /// `Connected`, `Disconnected`, `Connecting`, `Disconnecting`…
    pub status: String,
    pub connected: bool,
}

/// The VPN services in `scutil --nc list` output.
fn parse(list: &str) -> Vec<AzVpn> {
    list.lines()
        .filter(|l| l.contains("VPN"))
        .filter_map(|line| {
            let status = line.split_once('(')?.1.split_once(')')?.0.trim().to_owned();
            let id = line.split_whitespace().find(|w| is_service_id(w))?.to_owned();
            // A long name loses its closing quote: it ends where the kind in brackets starts.
            let quoted = line.split_once('"')?.1;
            let name = quoted.split_once('"').map_or_else(|| quoted.split(" [").next().unwrap_or(quoted), |(n, _)| n);
            let connected = status == "Connected";
            Some(AzVpn { id, name: name.trim().to_owned(), status, connected })
        })
        .collect()
}

/// `0A1B2C3D-0000-1111-2222-333344445555`.
fn is_service_id(word: &str) -> bool {
    word.len() == 36 && word.chars().all(|c| c.is_ascii_hexdigit() || c == '-') && word.matches('-').count() == 4
}

async fn scutil(args: &[&str]) -> IdeResult<String> {
    let out = tokio::process::Command::new("/usr/sbin/scutil")
        .args(args)
        .output()
        .await
        .map_err(|e| IdeError::new(ErrorKind::Unavailable, format!("Can't ask the system about its VPN: {e}")))?;
    if !out.status.success() {
        let said = String::from_utf8_lossy(&out.stderr);
        let first = said.lines().next().unwrap_or("").trim();
        return Err(IdeError::new(ErrorKind::Unavailable, format!("The system did not answer about its VPN: {first}")));
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// The system's VPN connections; none on other systems than macOS.
pub async fn vpns() -> IdeResult<Vec<AzVpn>> {
    if !cfg!(target_os = "macos") {
        return Ok(Vec::new());
    }
    Ok(parse(&scutil(&["--nc", "list"]).await?))
}

/// Starts connecting the VPN service `id`, one of [`vpns`]. The VPN client may ask the person to sign in.
pub async fn connect(id: &str) -> IdeResult<()> {
    let known = vpns().await?;
    if !known.iter().any(|v| v.id == id) {
        return Err(IdeError::new(ErrorKind::NotFound, "That VPN connection is gone"));
    }
    scutil(&["--nc", "start", id]).await.map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_vpn_services_of_the_list() {
        let list = r#"Available network connection services in the current set (*=enabled):
* (Disconnected)   0A1B2C3D-0000-1111-2222-333344445555 VPN (com.microsoft.AzureVpnMac) "vwan-ra-connectivity-prod" [VPN:com.microsoft.AzureVpnMac]
* (Connected)      0A1B2C3D-0000-1111-2222-333344446666 VPN (com.cisco.anyconnect) "Office (backup)" [VPN:com.cisco.anyconnect]
  (Disconnected)   0A1B2C3D-0000-1111-2222-333344447777 PPPoE "Home" [PPPoE]"#;
        let found = parse(list);
        assert_eq!(found.len(), 2);
        assert_eq!(
            found[0],
            AzVpn {
                id: "0A1B2C3D-0000-1111-2222-333344445555".into(),
                name: "vwan-ra-connectivity-prod".into(),
                status: "Disconnected".into(),
                connected: false
            }
        );
        assert_eq!(found[1].name, "Office (backup)");
        assert!(found[1].connected);
    }

    #[test]
    fn reads_a_name_cut_short() {
        let list = r#"* (Connected)   0A1B2C3D-0000-1111-2222-333344445555 VPN (com.microsoft.AzureVpnMac) "vwan-ra-connectivity-prod-eus-001_vpnconf-ra-p2sv [VPN:com.microsoft.AzureVpnMac]"#;
        let found = parse(list);
        assert_eq!(found[0].name, "vwan-ra-connectivity-prod-eus-001_vpnconf-ra-p2sv");
        assert!(found[0].connected);
    }
}
