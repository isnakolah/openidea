//! PIM for Groups in the Azure view (`ide_azure::pimgroups`): the group memberships the user may
//! activate and the ones active now, through Microsoft Graph with the IDE's own sign-in
//! (`azure_pim_groups_sign_in`, a desktop command, opens the browser for it).
//!
//! `azure_pim_group_activate` and `azure_pim_group_deactivate` write to Azure, because `az` can't:
//! the UI calls them only from a confirmation that shows the exact request.

use super::blocking;
use crate::Host;
use ide_azure::config::{self, AzureConfig};
use ide_azure::pimgroups::{self, Action, AzPimGroupDone, AzPimGroups};
use ide_command::command;
use ide_core::{CancellationToken, IdeResult};

/// The project's Azure settings, if it has any; PIM for Groups works without them too.
async fn settings(host: &Host, window: &str) -> IdeResult<Option<AzureConfig>> {
    let root = host.project(window)?.root.clone();
    blocking(move || config::load(&root)).await
}

/// The user's eligible and active PIM for Groups memberships; `signedIn: false` until they
/// signed in for it.
#[command(trust = trusted)]
pub async fn azure_pim_groups(host: &Host, window: &str) -> IdeResult<AzPimGroups> {
    let config = settings(host, window).await?;
    Ok(pimgroups::groups(config.as_ref(), &CancellationToken::new()).await)
}

/// Activates the user's membership (`accessId` `member`) or ownership of a group for `hours`.
#[command(trust = trusted)]
pub async fn azure_pim_group_activate(
    host: &Host,
    window: &str,
    group_id: String,
    access_id: String,
    hours: u32,
    justification: String,
) -> IdeResult<AzPimGroupDone> {
    let config = settings(host, window).await?;
    let cancel = CancellationToken::new();
    pimgroups::request(config.as_ref(), Action::Activate, &group_id, &access_id, hours, &justification, &cancel).await
}

/// Ends an activated membership or ownership of a group before its time.
#[command(trust = trusted)]
pub async fn azure_pim_group_deactivate(
    host: &Host,
    window: &str,
    group_id: String,
    access_id: String,
    justification: Option<String>,
) -> IdeResult<AzPimGroupDone> {
    let config = settings(host, window).await?;
    let reason = justification.unwrap_or_default();
    let cancel = CancellationToken::new();
    pimgroups::request(config.as_ref(), Action::Deactivate, &group_id, &access_id, 0, &reason, &cancel).await
}

ide_command::domain!(
    azure_pim:
    azure_pim_group_activate,
    azure_pim_group_deactivate,
    azure_pim_groups,
);

#[cfg(test)]
mod tests {
    use crate::catalogue::TrustClass;
    use crate::rpc::Dispatcher;

    #[test]
    fn registers_pim_group_commands_on_the_remote_rpc_dispatcher() {
        let dispatcher = Dispatcher::standard();
        for name in ["azure_pim_group_activate", "azure_pim_group_deactivate", "azure_pim_groups"] {
            assert_eq!(dispatcher.trust(name), Some(TrustClass::Trusted), "{name}");
        }
    }
}
