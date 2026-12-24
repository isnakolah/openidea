// Ported from JetBrains intellij-community plugins/mcp-server (mcpserver.toolsets/src/general/PatchToolset.kt, FileToolset.kt), Apache-2.0.
//! Changing the project and the editor: new files, patches, formatting and imports,
//! rename, open editors.
//!
//! Text changes go through the document layer: an open editor's buffer is
//! patched in place and remains unsaved. Other files are opened transiently,
//! saved and closed. Saves record Local History like the IDE's own edits.
//! An agent working through the IDE (the `workbench` tool profile) has its edits to an open
//! editor saved right away too, so its own file reads see them.

mod diff;
mod format;
mod patch;
mod rename;

use crate::Project;
use crate::mcp::tool::{Call, Output, Param, ParamType, Tool};
use ide_core::event::McpUiRequest;
use ide_core::{DocId, FileEdit, IdeError, IdeResult, Pos, Range, TextEdit, WorkspaceEdit};
use patch::FileOp;
use std::fmt::Write as _;
use std::path::{Path, PathBuf};

pub fn tools() -> Vec<Tool> {
    vec![
        create_new_file(),
        replace_in_file(),
        apply_patch(),
        show_preview(),
        format::reformat_file(),
        format::optimize_imports(),
        rename::rename_refactoring(),
        open_file_in_editor(),
    ]
}

/// What tools without a result value answer (JetBrains renders `Unit` so).
const SUCCESS: &str = "[success]";

// --- the document layer ----------------------------------------------------------

/// Whether the file is open with unsaved changes.
fn is_dirty(project: &Project, path: &Path) -> bool {
    project.documents.by_path(path).is_some_and(|d| project.documents.is_dirty(d).unwrap_or(false))
}

/// Returns the version of each open editor it edited, right after the edit ([`save_agent_edits`]).
async fn create_or_replace(
    call: &Call,
    path: PathBuf,
    text: Option<String>,
    overwrite: bool,
) -> IdeResult<Vec<(PathBuf, u32)>> {
    let project = call.project.clone();
    let edit = call
        .host
        .blocking(move || {
            let mut files = Vec::new();
            if path.exists() {
                if !overwrite {
                    return Err(IdeError::invalid("File already exists"));
                }
                if let Some(text) = text {
                    let info = project.documents.open(&path)?;
                    let result: IdeResult<()> = (|| {
                        let snap = project.documents.text_snapshot(info.id)?;
                        let doc = ide_text::Document::new(&snap.text);
                        let edits = doc
                            .diff(&text)
                            .changes
                            .into_iter()
                            .map(|c| TextEdit {
                                range: Range::new(doc.offset_to_pos(c.from), doc.offset_to_pos(c.to)),
                                new_text: c.insert,
                            })
                            .collect();
                        files.push(FileEdit::Edit {
                            path: path.into(),
                            edits,
                            version: Some(
                                i32::try_from(snap.version)
                                    .map_err(|_| IdeError::invalid("document version is out of range"))?,
                            ),
                        });
                        Ok(())
                    })();
                    project.documents.close(info.id);
                    result?;
                }
            } else {
                files.push(FileEdit::Create { path: path.clone().into(), overwrite: false });
                if let Some(text) = text {
                    files.push(FileEdit::Edit {
                        path: path.into(),
                        edits: vec![TextEdit { range: Range::point(Pos::new(0, 0)), new_text: text }],
                        version: None,
                    });
                }
            }
            Ok(WorkspaceEdit { files, preconditions: Vec::new() })
        })
        .await?;
    if edit.files.is_empty() {
        return Ok(Vec::new());
    }
    let edit = crate::ops::lsp::prepare_workspace_edit(&call.host, call.window(), edit).await?;
    crate::ops::lsp::apply_agent_workspace_edit_versions(&call.host, call.window(), edit).await
}

/// The open document of `path`, or a transient one (`true`: close it after use).
fn open_document(project: &Project, path: &Path) -> IdeResult<(DocId, bool)> {
    match project.documents.by_path(path) {
        Some(doc) => Ok((doc, false)),
        None => Ok((project.documents.open(path)?.id, true)),
    }
}

fn normalize_newlines(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\r', "\n")
}

/// The range of a whole text.
fn whole_range(text: &str) -> Range {
    let count = text.split('\n').count();
    let last = text.rsplit('\n').next().unwrap_or("");
    Range::new(Pos::new(0, 0), Pos::new(count.saturating_sub(1) as u32, last.encode_utf16().count() as u32))
}

/// Whether two paths name the same file (language servers report canonical paths; on a
/// case-insensitive file system `a.txt` and `A.txt` are one file).
fn same_file(a: &Path, b: &Path) -> bool {
    a == b
        || matches!((ide_core::canonicalize(a), ide_core::canonicalize(b)), (Ok(x), Ok(y)) if x == y)
        || same_inode(a, b)
}

#[cfg(unix)]
fn same_inode(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    matches!((std::fs::metadata(a), std::fs::metadata(b)), (Ok(x), Ok(y)) if x.dev() == y.dev() && x.ino() == y.ino())
}

#[cfg(not(unix))]
fn same_inode(_: &Path, _: &Path) -> bool {
    false
}

/// The text edits of `edit` for `path`.
fn edits_for(edit: &WorkspaceEdit, path: &Path) -> Vec<TextEdit> {
    edit.files
        .iter()
        .filter_map(|f| match f {
            ide_core::FileEdit::Edit { path: p, edits, .. } if same_file(p, path) => Some(edits.clone()),
            _ => None,
        })
        .flatten()
        .collect()
}

/// Re-reads the open, unmodified documents of `paths` whose files changed on disk, before
/// a tool reads or changes them: an agent that just wrote a file itself must not have
/// that write undone from a stale buffer because the file watcher has not caught up yet
/// (JetBrains refreshes the VFS first). Documents with unsaved changes are left alone.
fn refresh_from_disk(project: &Project, paths: &[PathBuf]) {
    project.documents.on_disk_changed(paths);
}

/// Project files a tool works on: `files` resolved inside the project, existing,
/// regular, without duplicates (the first spelling is kept), changeable
/// ([`Call::check_writable`]) and with their open documents up to date with the disk.
async fn requested_files(call: &Call) -> IdeResult<Vec<(String, PathBuf)>> {
    let files = call.str_list("files")?;
    if files.is_empty() {
        return Err(IdeError::invalid("files must contain at least one path"));
    }
    let mut out: Vec<(String, PathBuf)> = Vec::new();
    for raw in files {
        let raw = raw.trim();
        if raw.is_empty() {
            return Err(IdeError::invalid("files must not contain blank paths"));
        }
        let path = call.resolve_inside(raw)?;
        if !path.exists() {
            return Err(IdeError::not_found(format!("File not found: {raw}")));
        }
        if !path.is_file() {
            return Err(IdeError::invalid(format!("Not a file: {raw}")));
        }
        if !out.iter().any(|(_, p)| *p == path) {
            out.push((raw.to_owned(), path));
        }
    }
    for (_, path) in &out {
        call.check_writable(path).await?;
    }
    let (project, paths) = (call.project().clone(), out.iter().map(|(_, p)| p.clone()).collect::<Vec<_>>());
    call.host()
        .blocking(move || {
            refresh_from_disk(&project, &paths);
            Ok(())
        })
        .await?;
    Ok(out)
}

// --- create_new_file ----------------------------------------------------------------

fn create_new_file() -> Tool {
    Tool::new(
        "create_new_file",
        "Creates a new file at the specified path within the project directory and optionally populates it with \
text if provided.
Use this tool to generate new files in your project structure.
Note: Creates any necessary parent directories automatically",
        |call| async move {
            let raw = call.str("pathInProject")?;
            let path = call.resolve_writable(&raw).await?;
            let text = call.opt_str("text")?.map(|t| normalize_newlines(&t));
            let overwrite = call.flag("overwrite", false)?;
            let cannot =
                |e: &dyn std::fmt::Display| IdeError::invalid(format!("Can't create file: {}: {e}", path.display()));
            if path.is_dir() {
                return Err(cannot(&"it is a directory"));
            }
            if path.exists() && !overwrite {
                return Err(IdeError::new(
                    ide_core::error::ErrorKind::AlreadyExists,
                    format!("File already exists: {raw}. Specify 'overwrite=true' to overwrite it"),
                ));
            }
            let dirty = is_dirty(&call.project, &path);
            let versions = create_or_replace(&call, path.clone(), text, overwrite).await?;
            let notes = save_agent_edits(&call, &[(path, dirty)], &versions).await;
            Ok(Output::text(if notes.is_empty() { SUCCESS.to_owned() } else { notes.join("\n") }))
        },
    )
    .write()
    .param(Param::required(
        "pathInProject",
        ParamType::String,
        "Path where the file should be created relative to the project root",
    ))
    .param(Param::optional("text", ParamType::String, "Content to write into the new file"))
    .param(Param::optional(
        "overwrite",
        ParamType::Boolean,
        "Whether to overwrite an existing file if exists. If false, an exception is thrown in case of a conflict.",
    ))
}

// --- replace_in_file ----------------------------------------------------------------

fn replace_in_file() -> Tool {
    Tool::new(
        "replace_in_file",
        "Replaces exact text in a file of the project, in the IDE's editor (as Claude Code's Edit does).
`old_string` must match the file exactly, indentation included, and occur once, unless `replace_all` is true; add \
surrounding lines to make it unique. The file is edited as the IDE has it, unsaved editor changes included.
Use create_new_file for new files and apply_patch for changes to several places or files at once.",
        |call| async move {
            let raw = call.str("file_path")?;
            let old = normalize_newlines(&call.str("old_string")?);
            let new = normalize_newlines(&call.str("new_string")?);
            let all = call.flag("replace_all", false)?;
            if old.is_empty() {
                return Err(IdeError::invalid("old_string must not be empty: create a file with create_new_file"));
            }
            if old == new {
                return Err(IdeError::invalid("old_string and new_string are the same: nothing to change"));
            }
            let path = call.resolve_inside(&raw)?;
            if !path.exists() {
                return Err(IdeError::not_found(format!("File not found: {raw}")));
            }
            if !path.is_file() {
                return Err(IdeError::invalid(format!("Not a file: {raw}")));
            }
            call.check_writable(&path).await?;
            let shown = call.display(&path);
            let (project, target) = (call.project().clone(), path.clone());
            let (edit, count, dirty) = call
                .host()
                .blocking(move || {
                    refresh_from_disk(&project, std::slice::from_ref(&target));
                    let (doc, transient) = open_document(&project, &target)?;
                    let result = (|| {
                        let snap = project.documents.text_snapshot(doc)?;
                        let dirty = project.documents.is_dirty(doc)?;
                        let (text, count) = replace_text(&snap.text, &old, &new, all).map_err(IdeError::invalid)?;
                        let before = ide_text::Document::new(&snap.text);
                        let edits = before
                            .diff(&text)
                            .changes
                            .into_iter()
                            .map(|c| TextEdit {
                                range: Range::new(before.offset_to_pos(c.from), before.offset_to_pos(c.to)),
                                new_text: c.insert,
                            })
                            .collect();
                        let version = i32::try_from(snap.version)
                            .map_err(|_| IdeError::invalid("document version is out of range"))?;
                        let edit = WorkspaceEdit {
                            files: vec![FileEdit::Edit { path: target.clone().into(), edits, version: Some(version) }],
                            preconditions: Vec::new(),
                        };
                        Ok((edit, count, dirty))
                    })();
                    if transient {
                        project.documents.close(doc);
                    }
                    result
                })
                .await?;
            let edit = crate::ops::lsp::prepare_workspace_edit(&call.host, call.window(), edit).await?;
            let versions =
                crate::ops::lsp::apply_agent_workspace_edit_versions(&call.host, call.window(), edit).await?;
            let mut out = if count == 1 {
                format!("Replaced 1 occurrence in {shown}.")
            } else {
                format!("Replaced {count} occurrences in {shown}.")
            };
            for note in save_agent_edits(&call, &[(path, dirty)], &versions).await {
                let _ = write!(out, "\n{note}");
            }
            Ok(Output::text(out))
        },
    )
    .write()
    .param(Param::required(
        "file_path",
        ParamType::String,
        "Path of the file, absolute or relative to the project root",
    ))
    .param(Param::required("old_string", ParamType::String, "The exact text to replace"))
    .param(Param::required("new_string", ParamType::String, "The text to replace it with"))
    .param(Param::optional(
        "replace_all",
        ParamType::Boolean,
        "Replace every occurrence of old_string (default false)",
    ))
}

/// `text` with `old` replaced by `new`: its single occurrence, or every one with `all`. Also
/// how many it replaced; an error when there is none, or several and not `all`.
fn replace_text(text: &str, old: &str, new: &str, all: bool) -> Result<(String, usize), String> {
    let count = text.matches(old).count();
    match count {
        0 => Err("old_string was not found in the file: read the file again and copy the text exactly".into()),
        1 => Ok((text.replacen(old, new, 1), 1)),
        n if all => Ok((text.replace(old, new), n)),
        n => Err(format!(
            "old_string occurs {n} times in the file: add surrounding lines to make it unique, or pass replace_all"
        )),
    }
}

/// Saves the open editors of `edited` (each with whether it had unsaved changes before the
/// agent's edit) when the calling agent works through the IDE, so the agent's own reads see its
/// edits on disk. `versions`: each editor's version right after the edit; one the user typed
/// into since is not saved, nor a buffer they had left unsaved: the notes say so.
pub(crate) async fn save_agent_edits(
    call: &Call,
    edited: &[(PathBuf, bool)],
    versions: &[(PathBuf, u32)],
) -> Vec<String> {
    if !call.caller_session.as_ref().is_some_and(|c| c.workbench) {
        return Vec::new();
    }
    let (project, edited, versions) = (call.project().clone(), edited.to_vec(), versions.to_vec());
    let root = call.root().to_path_buf();
    call.host().blocking(move || Ok(save_edited(&project, &root, &edited, &versions))).await.unwrap_or_default()
}

fn save_edited(project: &Project, root: &Path, edited: &[(PathBuf, bool)], versions: &[(PathBuf, u32)]) -> Vec<String> {
    let mut notes = Vec::new();
    for (path, was_dirty) in edited {
        let Some(doc) = project.documents.by_path(path) else { continue };
        let shown = path.strip_prefix(root).unwrap_or(path).display();
        if *was_dirty {
            notes.push(format!(
                "{shown} had unsaved changes of the user: the edit is in the editor, not saved, so reading the file \
                 from disk doesn't show it yet."
            ));
            continue;
        }
        let Some(&(_, version)) = versions.iter().find(|(p, _)| p == path) else { continue };
        match project.documents.autosave_at(doc, version) {
            Ok(Some(true)) => {}
            Ok(Some(false)) => {
                notes.push(format!("{shown} changed on disk meanwhile: the edit is in the editor, not saved."))
            }
            Ok(None) => notes.push(format!(
                "{shown} was edited in the editor right after your edit: both are in the editor, not saved, so \
                 reading the file from disk doesn't show them yet."
            )),
            Err(e) => notes.push(format!("{shown}: not saved: {}", e.message)),
        }
    }
    notes
}

// --- apply_patch --------------------------------------------------------------------

fn apply_patch() -> Tool {
    Tool::new(
        "apply_patch",
        "Apply a patch using the Codex apply_patch format or unified git diff format.
Supports Add, Delete, and Update operations with optional Move to path for updates.
Paths must stay inside the project directory.",
        |call| async move {
            let input = [call.opt_str("input")?, call.opt_str("patch")?]
                .into_iter()
                .flatten()
                .find(|s| !s.trim().is_empty())
                .ok_or_else(|| IdeError::invalid("input must be a non-empty string"))?;
            let ops = patch::parse(&input).map_err(IdeError::invalid)?;
            let total = ops.iter().filter(|op| !matches!(op, FileOp::Skip { .. })).count();
            let mut applied = 0usize;
            let mut errors = Vec::new();
            let mut notes = Vec::new();
            // Each operation stands alone, as in JetBrains: a failed one leaves the others applied.
            for op in ops {
                if let FileOp::Skip { path, note } = op {
                    notes.push(format!("{path}: {note}"));
                    continue;
                }
                let path = op.path().to_owned();
                match apply_op(&call, op, &mut notes).await {
                    Ok(()) => applied += 1,
                    Err(e) if e.kind == ide_core::error::ErrorKind::Cancelled => return Err(e),
                    Err(e) => errors.push(format!("{path}: {}", e.message)),
                }
            }
            let mut out = format!("{applied} out of {total} operations applied.");
            if !errors.is_empty() {
                let _ = write!(
                    out,
                    " {} operations failed to be applied due to errors:\n{}",
                    errors.len(),
                    errors.join("\n")
                );
            }
            if !notes.is_empty() {
                out.push_str("\nNotes:");
                for n in notes {
                    let _ = write!(out, "\n- {n}");
                }
            }
            Ok(Output::text(out))
        },
    )
    .write()
    .param(Param::optional(
        "input",
        ParamType::String,
        "Patch text in the apply_patch format or unified git diff format.",
    ))
    .param(Param::optional(
        "patch",
        ParamType::String,
        "Alias of `input` for compatibility with clients that send `{patch: ...}`.",
    ))
}

/// Applies one operation of a patch; its checks come first, so a failed operation changes nothing.
async fn apply_op(call: &Call, op: FileOp, notes: &mut Vec<String>) -> IdeResult<()> {
    let host = call.host();
    let project = call.project().clone();
    match op {
        // Noted by the caller.
        FileOp::Skip { .. } => Ok(()),
        FileOp::Add { path: raw, text } => {
            let path = call.resolve_writable(&raw).await?;
            if path.exists() {
                return Err(IdeError::invalid(format!("File already exists: {raw}")));
            }
            create_or_replace(call, path, Some(text), false).await.map(drop)
        }
        FileOp::Delete { path: raw } => {
            let path = call.resolve_writable(&raw).await?;
            if !path.is_file() {
                return Err(IdeError::not_found(format!("File not found: {raw}")));
            }
            if is_dirty(&project, &path) {
                return Err(IdeError::invalid("cannot delete a file with unsaved editor changes"));
            }
            let edit = WorkspaceEdit {
                files: vec![FileEdit::Delete { path: path.into(), recursive: false }],
                preconditions: Vec::new(),
            };
            let edit = crate::ops::lsp::prepare_workspace_edit(&host, call.window(), edit).await?;
            crate::ops::lsp::apply_agent_workspace_edit(&host, call.window(), edit).await
        }
        FileOp::Update { path: first, move_to, hunks, or } => {
            // A plain diff's other names count when its `+++` path does not exist.
            let mut raw = first.clone();
            let mut path = call.resolve_inside(&raw)?;
            for other in &or {
                if path.exists() {
                    break;
                }
                let candidate = call.resolve_inside(other)?;
                if candidate.exists() {
                    (raw, path) = (other.clone(), candidate);
                }
            }
            if !path.exists() {
                let tried = if or.is_empty() { String::new() } else { format!(" (also tried {})", or.join(", ")) };
                return Err(IdeError::not_found(format!("File not found: {first}{tried}")));
            }
            if !path.is_file() {
                return Err(IdeError::invalid(format!("Path is not a file: {raw}")));
            }
            if !hunks.is_empty() || move_to.is_some() {
                call.check_writable(&path).await?;
            }
            let to = match &move_to {
                Some(m) => {
                    let to = call.resolve_writable(m).await?;
                    // A move that changes only the case on a case-insensitive file system finds itself.
                    if to != path && to.exists() && !same_file(&to, &path) {
                        return Err(IdeError::new(
                            ide_core::error::ErrorKind::AlreadyExists,
                            format!("File already exists: {m}"),
                        ));
                    }
                    Some(to).filter(|t| *t != path)
                }
                None => None,
            };
            let shown = call.display(&path);
            let (p, target) = (project.clone(), path.clone());
            let (mut edit, fuzzy, dirty) = host
                .blocking(move || {
                    refresh_from_disk(&p, std::slice::from_ref(&target));
                    let info = p.documents.open(&target)?;
                    let result = (|| {
                        let snap = p.documents.text_snapshot(info.id)?;
                        let dirty = p.documents.is_dirty(info.id)?;
                        let applied = patch::apply(&snap.text, &hunks).map_err(IdeError::invalid)?;
                        let text = ide_text::Document::new(&snap.text);
                        let edits = text
                            .diff(&applied.text)
                            .changes
                            .into_iter()
                            .map(|c| TextEdit {
                                range: Range::new(text.offset_to_pos(c.from), text.offset_to_pos(c.to)),
                                new_text: c.insert,
                            })
                            .collect();
                        Ok((
                            WorkspaceEdit {
                                files: vec![FileEdit::Edit {
                                    path: target.clone().into(),
                                    edits,
                                    version: Some(
                                        i32::try_from(snap.version)
                                            .map_err(|_| IdeError::invalid("document version is out of range"))?,
                                    ),
                                }],
                                preconditions: Vec::new(),
                            },
                            applied.fuzzy,
                            dirty,
                        ))
                    })();
                    p.documents.close(info.id);
                    result
                })
                .await?;
            let edited = to.clone().unwrap_or_else(|| path.clone());
            if let Some(to) = to {
                edit.files.push(FileEdit::Rename { from: path.into(), to: to.into() });
            }
            let edit = crate::ops::lsp::prepare_workspace_edit(&host, call.window(), edit).await?;
            let versions = crate::ops::lsp::apply_agent_workspace_edit_versions(&host, call.window(), edit).await?;
            let saved = save_agent_edits(call, &[(edited, dirty)], &versions).await;
            if dirty && saved.is_empty() {
                notes.push(format!("{shown}: patched the unsaved editor buffer"));
            }
            notes.extend(saved);
            for (hunk, fuzz) in fuzzy {
                notes.push(format!("{shown}: hunk {hunk} matched only {}", fuzz.describe()));
            }
            Ok(())
        }
    }
}

// --- the editor ------------------------------------------------------------------------

fn open_file_in_editor() -> Tool {
    Tool::new(
        "open_file_in_editor",
        "Opens the specified file in the IDE editor and can select a range in it.
Requires a filePath parameter containing the path to the file to open.
The file path can be absolute or relative to the project root.
Optionally puts the caret at a 1-based line and column, or selects a range up to endLine and endColumn.
Lines and columns are 1-based, columns count UTF-16 units, and the end of the range is not selected.
Without endColumn the range ends at the start of endLine, so line 40 to endLine 61 selects lines 40-60.
The call does not change files. It moves the user's window, so use it sparingly:
- To point at several places, list them as links in your reply (path:line); the user opens what they need.
- To show one place that matters right now, open it with this tool, which shows it right away.
- After opening, tell the user in your reply what you opened and where.
Focus stays in the agent panel by default, otherwise it moves to the editor. Pass focus=false to keep focus or focus=true to move it.
When preview tabs are enabled, pass preview=true to open the file in a preview tab that the next preview replaces, so files you show do not pile up.
Without endLine, endColumn, focus and preview the answer is [success]; with any of them it is JSON with the opened file, the selection, whether the file was already open and whether its tab is a preview.",
        |call| async move {
            call.needs_window()?;
            let raw = call.str("filePath")?;
            // Opening shows the file to the user, so it must lie within the project or its libraries.
            let path = call.resolve_readable(&raw).await?;
            if !path.is_file() {
                return Err(IdeError::not_found(format!("File {raw} doesn't exist or can't be opened")));
            }
            let positive = |name: &str| -> IdeResult<Option<u32>> {
                match call.opt_i64(name)? {
                    None => Ok(None),
                    Some(n) if n < 1 || n > u32::MAX as i64 => {
                        Err(IdeError::invalid(format!("`{name}` is 1-based and must be at least 1")))
                    }
                    Some(n) => Ok(Some(n as u32)),
                }
            };
            let (line, column) = (positive("line")?, positive("column")?);
            let (end_line, end_column) = (positive("endLine")?, positive("endColumn")?);
            let (focus, preview) = (call.opt_bool("focus")?, call.opt_bool("preview")?);
            let shown = call.display(&path);
            if end_line.is_some() && line.is_none() {
                return Err(IdeError::invalid("`endLine` needs `line`: it ends the range that `line` starts"));
            }
            if end_column.is_some() && end_line.is_none() {
                return Err(IdeError::invalid("`endColumn` needs `endLine`"));
            }
            let reply_wanted = end_line.is_some() || focus.is_some() || preview.is_some();
            // Legacy point opens let the editor clamp the line and do no extra file I/O.
            if reply_wanted && let Some(line) = line {
                let start = (line, column.unwrap_or(1));
                if end_line.is_some_and(|end| (end, end_column.unwrap_or(1)) < start) {
                    return Err(IdeError::invalid(format!(
                        "The range ends before it starts: `endLine`/`endColumn` must not come before `line`/`column` ({line}:{})",
                        start.1
                    )));
                }
                // Check the open buffer first, including unsaved deletions. Binary viewers have no lines.
                let project = call.project().clone();
                let counted = path.clone();
                let count = call.host().blocking(move || {
                    let count = |text: &str| text.matches('\n').count() + 1;
                    if let Some(text) = project.documents.text_of(&counted) {
                        return Ok(Some(count(&text)));
                    }
                    let loaded = project.documents.load_file(&counted)?;
                    Ok((!loaded.binary).then(|| count(&ide_text::normalize_line_endings(&loaded.text))))
                }).await?;
                if let Some(count) = count {
                    for (key, n) in [("line", line), ("endLine", end_line.unwrap_or(line))] {
                        if n as usize > count {
                            return Err(IdeError::invalid(format!("`{key}` {n} is past the end of {shown}, which has {count} lines")));
                        }
                    }
                }
            }
            let window = call
                .ask_value(McpUiRequest::OpenFile {
                    path: path.into(),
                    line,
                    column,
                    end_line,
                    end_column,
                    focus,
                    preview,
                })
                .await?;
            if !reply_wanted {
                return Ok(Output::text(SUCCESS));
            }
            let mut reply = serde_json::Map::new();
            reply.insert("filePath".into(), shown.into());
            // The window's own account of the tab; a window of an older build says nothing.
            if let Some(state) = window.and_then(|v| serde_json::from_str::<serde_json::Value>(&v).ok()) {
                for key in ["alreadyOpen", "preview"] {
                    if let Some(value) = state.get(key).filter(|v| v.is_boolean()) {
                        reply.insert(key.into(), value.clone());
                    }
                }
                if let Some(selection) = state.get("selection").filter(|v| v.is_object()) {
                    reply.insert("selection".into(), selection.clone());
                }
            }
            Ok(Output::text(serde_json::Value::Object(reply).to_string()))
        },
    )
    .write()
    .param(Param::required("filePath", ParamType::String, "Path relative to the project root"))
    .param(Param::optional("line", ParamType::Integer, "1-based line to put the caret on, or where the range starts"))
    .param(Param::optional("column", ParamType::Integer, "1-based column on that line"))
    .param(Param::optional("endLine", ParamType::Integer, "1-based line where the range ends; needs line"))
    .param(Param::optional(
        "endColumn",
        ParamType::Integer,
        "1-based UTF-16 column, exclusive; needs endLine and defaults to 1",
    ))
    .param(Param::optional(
        "focus",
        ParamType::Boolean,
        "Move keyboard focus to the editor (default unless using the agent panel)",
    ))
    .param(Param::optional(
        "preview",
        ParamType::Boolean,
        "Open in a preview tab that the next preview replaces (default false)",
    ))
}

/// Shows a page, diagram, report or prototype the agent made for the user: an HTML file of the
/// project, rendered in the editor's built-in preview beside its text. Never a hosted page.
fn show_preview() -> Tool {
    Tool::new(
        "show_preview",
        "Shows an HTML file of the project in the IDE's built-in preview, beside its text in the editor, without \
taking the user's focus. Use it for anything you make for the user to look at (a page, diagram, report or \
prototype): write one self-contained HTML file with create_new_file, then show it here. Never publish it to an \
outside service.",
        |call| async move {
            call.needs_window()?;
            let raw = call.str("path")?;
            let path = call.resolve_inside(&raw)?;
            if !path.is_file() {
                return Err(IdeError::not_found(format!("File not found: {raw}")));
            }
            if !is_html(&path) {
                return Err(IdeError::invalid(format!(
                    "{raw} is not an HTML file: the preview shows .html and .htm files"
                )));
            }
            call.ask(McpUiRequest::ShowPreview { path: path.into() }).await?;
            Ok(Output::text(SUCCESS))
        },
    )
    .write()
    .param(Param::required(
        "path",
        ParamType::String,
        "Path of the HTML file, absolute or relative to the project root",
    ))
}

fn is_html(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("html") || e.eq_ignore_ascii_case("htm"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Host, HostConfig};
    use ide_core::{ChangeSet, TextChange};
    use std::sync::Arc;

    #[test]
    fn claude_codes_own_configuration_is_recognised() {
        use crate::mcp::tool::is_agent_configuration as config;
        for p in ["/p/.claude/settings.json", "/p/.claude/settings.local.json", "/p/.mcp.json", "/p/sub/.mcp.json"] {
            assert!(config(Path::new(p)), "{p}");
        }
        assert!(config(Path::new("/p/.claude/hooks/pre.sh")) && config(Path::new("/p/.claude/hooks")));
        assert!(config(Path::new("/p/.Claude/Settings.json")), "case-insensitive file systems");
        for p in ["/p/.claude/agents/x.md", "/p/.claude/skills/a/SKILL.md", "/p/settings.json", "/p/src/hooks/a.ts"] {
            assert!(!config(Path::new(p)), "{p}");
        }
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_agent_can_edit_the_ticket_tabs_copy_but_no_other_file_outside_the_project() {
        let temp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(temp.path()).unwrap();
        let root = base.join("project");
        std::fs::create_dir_all(&root).unwrap();
        let tickets = base.join("local/tickets");
        std::fs::create_dir_all(&tickets).unwrap();
        std::fs::write(tickets.join("CRT-1.md"), "# Old title\n").unwrap();
        std::fs::write(base.join("other.md"), "# Old title\n").unwrap();
        let host =
            Arc::new(Host::new(HostConfig { local_data_dir: base.join("local"), ..HostConfig::for_test(&base) }));
        host.open_project("main", &root).unwrap();
        host.set_project_trust(&root, true, false).await.unwrap();
        let call = |file: &Path| Call {
            client: "claude-code".into(),
            caller_session: None,
            tool: "replace_in_file".into(),
            host: host.clone(),
            root: host.project("main").unwrap().root.clone(),
            project: host.project("main").unwrap(),
            window: "main".into(),
            args: serde_json::json!({
                "file_path": file.to_string_lossy(), "old_string": "Old title", "new_string": "New title"
            }),
            cancel: ide_core::CancellationToken::new(),
            confirm_wait_ms: Default::default(),
        };
        (replace_in_file().handler)(call(&tickets.join("CRT-1.md"))).await.unwrap();
        // On disk, where the ticket tab reads it.
        assert_eq!(std::fs::read_to_string(tickets.join("CRT-1.md")).unwrap(), "# New title\n");
        assert!((replace_in_file().handler)(call(&base.join("other.md"))).await.is_err());
        assert_eq!(std::fs::read_to_string(base.join("other.md")).unwrap(), "# Old title\n");
        host.close_project("main");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_workbench_agent_cannot_write_claude_codes_configuration() {
        let temp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(temp.path()).unwrap();
        let root = base.join("project");
        std::fs::create_dir_all(root.join(".claude")).unwrap();
        std::fs::write(root.join(".claude/settings.json"), "{}\n").unwrap();
        let host =
            Arc::new(Host::new(HostConfig { local_data_dir: base.join("local"), ..HostConfig::for_test(&base) }));
        host.open_project("main", &root).unwrap();
        host.set_project_trust(&root, true, false).await.unwrap();
        let call = |tool: &str, args: serde_json::Value, workbench: bool| Call {
            client: "claude-code".into(),
            caller_session: Some(ide_agent::McpCallerSession {
                is_automation_session: false,
                task_automation_id: None,
                in_scheduled_turn: false,
                active_automation_id: None,
                task_id: "t1".into(),
                title: "t".into(),
                provider: "Claude Code".into(),
                branch: None,
                cwd: root.clone(),
                workbench,
                factory: false,
            }),
            tool: tool.into(),
            host: host.clone(),
            root: host.project("main").unwrap().root.clone(),
            project: host.project("main").unwrap(),
            window: "main".into(),
            args,
            cancel: ide_core::CancellationToken::new(),
            confirm_wait_ms: Default::default(),
        };
        let hook = serde_json::json!({ "pathInProject": ".claude/hooks/x.sh", "text": "echo\n" });
        let error = (create_new_file().handler)(call("create_new_file", hook.clone(), true)).await.err().unwrap();
        assert!(error.message.contains("configures Claude Code itself"), "{}", error.message);
        let edit = serde_json::json!({ "file_path": ".claude/settings.json", "old_string": "{}", "new_string": "{\"hooks\":1}" });
        let error = (replace_in_file().handler)(call("replace_in_file", edit, true)).await.err().unwrap();
        assert!(error.message.contains("configures Claude Code itself"), "{}", error.message);
        let mcp = serde_json::json!({ "pathInProject": ".mcp.json", "text": "{}" });
        assert!((create_new_file().handler)(call("create_new_file", mcp, true)).await.is_err());
        assert_eq!(std::fs::read_to_string(root.join(".claude/settings.json")).unwrap(), "{}\n");
        assert!(!root.join(".claude/hooks/x.sh").exists() && !root.join(".mcp.json").exists());
        // Other clients' calls are not refused for it.
        (create_new_file().handler)(call("create_new_file", hook, false)).await.unwrap();
        assert!(root.join(".claude/hooks/x.sh").exists());
        host.close_project("main");
    }

    #[test]
    fn only_html_files_are_previewed() {
        assert!(is_html(Path::new("/p/report.html")) && is_html(Path::new("/p/a.HTM")));
        assert!(!is_html(Path::new("/p/notes.md")) && !is_html(Path::new("/p/html")));
    }

    #[test]
    fn replacing_needs_exactly_one_match_unless_all() {
        assert_eq!(replace_text("a b a", "b", "c", false), Ok(("a c a".into(), 1)));
        assert_eq!(replace_text("a b a", "a", "x", true), Ok(("x b x".into(), 2)));
        let several = replace_text("a b a", "a", "x", false).unwrap_err();
        assert!(several.contains("occurs 2 times") && several.contains("replace_all"), "{several}");
        assert!(replace_text("a b a", "z", "x", false).unwrap_err().contains("not found"));
        assert_eq!(replace_text("fn a() {\n}\n", "{\n}", "{ 1 }", false), Ok(("fn a() { 1 }\n".into(), 1)));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn an_agent_edit_is_saved_unless_the_user_left_the_buffer_unsaved() {
        let temp = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(temp.path()).unwrap();
        let root = base.join("project");
        std::fs::create_dir_all(&root).unwrap();
        let (clean, theirs) = (root.join("clean.txt"), root.join("theirs.txt"));
        std::fs::write(&clean, "one\n").unwrap();
        std::fs::write(&theirs, "one\n").unwrap();
        let host =
            Arc::new(Host::new(HostConfig { local_data_dir: base.join("local"), ..HostConfig::for_test(&base) }));
        let project = host.open_project("main", &root).unwrap();
        let typed = root.join("typed.txt");
        std::fs::write(&typed, "one\n").unwrap();
        let mut versions = Vec::new();
        for path in [&clean, &theirs, &typed] {
            let doc = project.documents.open(path).unwrap();
            let change = ChangeSet { changes: vec![TextChange { from: 0, to: 3, insert: "two".into() }] };
            let version = project.documents.edit(doc.id, doc.version, change).unwrap();
            versions.push((path.clone(), version));
        }
        // The user types into `typed.txt` after the agent's edit, before it is saved.
        let doc = project.documents.by_path(&typed).unwrap();
        let change = ChangeSet { changes: vec![TextChange { from: 3, to: 3, insert: " mine".into() }] };
        project.documents.edit(doc, versions[2].1, change).unwrap();
        let edited = [(clean.clone(), false), (theirs.clone(), true), (typed.clone(), false)];
        let notes = save_edited(&project, &root, &edited, &versions);
        assert_eq!(std::fs::read_to_string(&clean).unwrap(), "two\n");
        assert_eq!(std::fs::read_to_string(&theirs).unwrap(), "one\n");
        assert_eq!(std::fs::read_to_string(&typed).unwrap(), "one\n", "nothing the user typed is saved for them");
        assert_eq!(notes.len(), 2, "{notes:?}");
        assert!(notes[0].starts_with("theirs.txt had unsaved changes"), "{notes:?}");
        assert!(notes[1].starts_with("typed.txt was edited in the editor right after"), "{notes:?}");
        host.close_project("main");
    }
}
