//! Replies in the comment threads the user starts on documents and code: a comment that
//! starts with `@Claude` reaches the agent with its thread id, and the agent answers in the
//! thread, in a line or two, with numbered choices when the user has to decide something.

use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_core::IdeError;
use ide_core::event::McpUiRequest;

pub fn tools() -> Vec<Tool> {
    vec![comment_reply()]
}

/// The most choices a reply offers: the window picks them with the number keys 1–9.
const MAX_CHOICES: usize = 9;

fn comment_reply() -> Tool {
    Tool::new(
        "comment_reply",
        "Replies in a comment thread the user started on a file in the IDE. A comment sent to you names its \
thread id; once you have handled it (edited the file through the IDE's tools, renamed through rename_refactoring, \
or decided nothing needs to change), answer here in a line or two saying what you did. When the user has to \
decide something, ask in `text` and offer up to 9 short `choices`; the user's pick arrives as your next message. \
On a Jira ticket's thread, when the answer belongs in the ticket as an acceptance criterion, put that criterion in \
`criterion`: the thread shows Add as criterion, which adds it to the ticket's local copy (never to Jira).",
        |call| async move {
            call.needs_window()?;
            let (thread_id, text, choices) = arguments(&call)?;
            let task_id = call.caller_session.as_ref().map(|s| s.task_id.clone());
            let criterion = call
                .args
                .get("criterion")
                .and_then(|v| v.as_str())
                .map(|c| c.trim().to_owned())
                .filter(|c| !c.is_empty());
            call.ask(McpUiRequest::CommentReply { thread_id, text, choices: choices.clone(), task_id, criterion })
                .await?;
            Ok(Output::text(if choices.is_empty() {
                "Posted in the thread.".to_owned()
            } else {
                "Posted in the thread. The user's choice arrives as your next message.".to_owned()
            }))
        },
    )
    .param(Param::required("threadId", ParamType::String, "The thread id the comment message named"))
    .param(Param::required("text", ParamType::String, "The reply: a line or two"))
    .param(Param::optional(
        "choices",
        ParamType::StringList,
        "Numbered choices for the user to pick from, when the reply asks a question (at most 9)",
    ))
    .param(Param::optional(
        "criterion",
        ParamType::String,
        "On a Jira ticket's thread: an acceptance criterion to offer as Add as criterion",
    ))
}

fn arguments(call: &Call) -> Result<(String, String, Vec<String>), IdeError> {
    let thread_id = call.str("threadId")?.trim().to_owned();
    if thread_id.is_empty() {
        return Err(IdeError::invalid("`threadId` is empty"));
    }
    let text = call.str("text")?.trim().to_owned();
    if text.is_empty() {
        return Err(IdeError::invalid("`text` is empty: reply in a line or two"));
    }
    let choices: Vec<String> =
        call.str_list("choices")?.into_iter().map(|c| c.trim().to_owned()).filter(|c| !c.is_empty()).collect();
    if choices.len() > MAX_CHOICES {
        return Err(IdeError::invalid(format!("offer at most {MAX_CHOICES} choices")));
    }
    Ok((thread_id, text, choices))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_tool_takes_a_thread_text_and_optional_choices() {
        let tool = comment_reply();
        assert_eq!(tool.metadata.name, "comment_reply");
        assert!(tool.metadata.read_only, "a reply changes no file and runs nothing");
        let schema = &tool.metadata.input_schema;
        assert_eq!(schema["properties"]["choices"]["type"], "array");
        let required: Vec<&str> = schema["required"].as_array().unwrap().iter().filter_map(|v| v.as_str()).collect();
        assert_eq!(required, ["threadId", "text"]);
        let d = ide_mcp::descriptors::descriptor("comment_reply").expect("described");
        assert_eq!((d.kind.as_str(), d.surface.as_str(), d.title), ("other", "editor", "Reply in the thread"));
    }
}
