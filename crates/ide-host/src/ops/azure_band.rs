//! The System page's query panel (`ide-azure::queries`): the project's saved Kusto queries in
//! `.openidea/azure-queries.json`. A local file only; queries run through `azure_query`.

use super::blocking;
use crate::Host;
use ide_azure::queries::{self, AzSavedQuery};
use ide_command::command;
use ide_core::IdeResult;

/// The project's saved queries; none when it has no `.openidea/azure-queries.json`.
#[command(trust = trusted)]
pub async fn azure_saved_queries(host: &Host, window: &str) -> IdeResult<Vec<AzSavedQuery>> {
    let root = host.project(window)?.root.clone();
    blocking(move || queries::load_queries(&root)).await
}

/// Checks the queries (a name each, unique, not empty) and writes them over the project's file.
#[command(trust = trusted)]
pub async fn azure_save_queries(host: &Host, window: &str, queries: Vec<AzSavedQuery>) -> IdeResult<()> {
    let root = host.project(window)?.root.clone();
    blocking(move || queries::save_queries(&root, queries)).await
}

ide_command::domain!(
    azure_band:
    azure_save_queries,
    azure_saved_queries,
);

#[cfg(test)]
mod tests {
    use crate::catalogue::TrustClass;
    use crate::rpc::Dispatcher;

    #[test]
    fn registers_band_commands_on_the_remote_rpc_dispatcher() {
        let dispatcher = Dispatcher::standard();
        for name in ["azure_save_queries", "azure_saved_queries"] {
            assert_eq!(dispatcher.trust(name), Some(TrustClass::Trusted), "{name}");
        }
    }
}
