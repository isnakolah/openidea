"""Notes and their tags, kept in memory. `evals/flows` plants bugs in it."""

from itertools import count

from fastapi import FastAPI, HTTPException, Query, Response
from pydantic import BaseModel, Field

app = FastAPI(title="Notes")
notes: dict[int, "Note"] = {}
ids = count(1)


class NoteIn(BaseModel):
    title: str = Field(min_length=1, max_length=80, examples=["Buy milk"])
    body: str = Field(default="", examples=["Two litres"])


class Note(NoteIn):
    id: int
    archived: bool = False


def find(note_id: int) -> Note:
    if note_id not in notes:
        raise HTTPException(404, "note.not_found")
    return notes[note_id]


@app.post("/api/notes", status_code=201)
def create_note(given: NoteIn) -> Note:
    note = Note(id=next(ids), title=given.title, body=given.body)
    notes[note.id] = note
    return note


@app.get("/api/notes")
def list_notes(archived: bool | None = Query(default=None)) -> list[Note]:
    return [n for n in notes.values() if archived is None or n.archived == archived]


@app.get("/api/notes/{note_id}", responses={404: {"description": "note.not_found"}})
def get_note(note_id: int) -> Note:
    return find(note_id)


@app.put("/api/notes/{note_id}", responses={404: {"description": "note.not_found"}})
def update_note(note_id: int, given: NoteIn) -> Note:
    note = find(note_id).model_copy(update={"title": given.title, "body": given.body})
    notes[note_id] = note
    return note


@app.post("/api/notes/{note_id}/archive", responses={404: {"description": "note.not_found"}, 409: {"description": "note.already_archived"}})
def archive_note(note_id: int) -> Note:
    if find(note_id).archived:
        raise HTTPException(409, "note.already_archived")
    notes[note_id] = notes[note_id].model_copy(update={"archived": True})
    return notes[note_id]


@app.delete("/api/notes/{note_id}", status_code=204, responses={404: {"description": "note.not_found"}})
def delete_note(note_id: int) -> Response:
    del notes[find(note_id).id]
    return Response(status_code=204)
