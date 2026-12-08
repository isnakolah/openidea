//! The calling agent session's own name: the agent names the session once its topic is clear,
//! so the user finds it in the task list without renaming it by hand.

use crate::mcp::tool::{Output, Param, ParamType, Tool};
use ide_core::IdeError;

pub fn rename_session() -> Tool {
    Tool::new(
        "rename_session",
        "Renames the agent session you are in, as the IDE's task list and tabs show it. Name it yourself once its \
topic is clear, or when the user asks: a few words saying what the session is about, such as \"Transactional \
outbox design (ADR 0007)\". Rename again when the work turns to something else.",
        |call| async move {
            let task = call
                .caller_session
                .as_ref()
                .map(|s| s.task_id.clone())
                .ok_or_else(|| IdeError::invalid("only an agent session of the IDE can rename itself"))?;
            let title = call.str("title")?.trim().to_owned();
            if title.is_empty() {
                return Err(IdeError::invalid("`title` is empty: name the session in a few words"));
            }
            call.project.agents.rename(&task, &title)?;
            Ok(Output::text(format!("The session is now named \"{title}\".")))
        },
    )
    .param(Param::required("title", ParamType::String, "The session's new name: a few words"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tool_takes_a_title() {
        let tool = rename_session();
        assert_eq!(tool.metadata.name, "rename_session");
        let schema = &tool.metadata.input_schema;
        let required: Vec<&str> = schema["required"].as_array().unwrap().iter().filter_map(|v| v.as_str()).collect();
        assert_eq!(required, ["title"]);
        let d = ide_mcp::descriptors::descriptor("rename_session").expect("described");
        assert!(d.core, "the agent finds it without searching");
    }
}
