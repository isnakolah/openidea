//! The sign-in for PIM for Groups in the Azure view: it opens the web browser, so it runs on this
//! computer. The OAuth flow and the tokens live in `ide_azure::pimgroups`.

use crate::state::AppState;
use ide_command::desktop_command;
use ide_core::{IdeError, IdeResult, RequestId};
use tauri::{AppHandle, State, Window};
use tauri_plugin_opener::OpenerExt;

/// The Azure settings of the window's project, when it has a local one with them.
fn settings(state: &AppState, window: &Window) -> Option<ide_azure::AzureConfig> {
    let root = state.host.project(window.label()).ok()?.root.clone();
    ide_azure::config::load(&root).ok().flatten()
}

/// Signs in for PIM for Groups in the web browser; ends when the browser came back, or with
/// `cancel_request`. Returns the account signed in with.
#[desktop_command(trust = trusted)]
#[tauri::command]
#[specta::specta]
pub async fn azure_pim_groups_sign_in(
    app: AppHandle,
    window: Window,
    state: State<'_, AppState>,
    request_id: RequestId,
) -> IdeResult<String> {
    let config = settings(&state, &window);
    let cancel = state.begin_request(request_id);
    let open = |url: &str| {
        app.opener()
            .open_url(url, None::<&str>)
            .map_err(|e| IdeError::unavailable(format!("Can't open the web browser: {e}")))
    };
    let result = ide_azure::pimgroups::sign_in(config.as_ref(), &cancel, open).await;
    state.end_request(request_id);
    result
}

/// Forgets the sign-in for PIM for Groups, also in the OS credential store.
#[desktop_command(trust = trusted)]
#[tauri::command]
#[specta::specta]
pub async fn azure_pim_groups_sign_out() -> IdeResult<()> {
    ide_azure::pimgroups::sign_out().await;
    Ok(())
}

ide_command::desktop_domain!(azure_pim_groups_sign_in, azure_pim_groups_sign_out,);
