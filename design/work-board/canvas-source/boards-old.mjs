// Boards of the main canvas that nothing in the proposal replaces, on the same base as the rest.
import { SECTIONS } from './boards-before-merge.mjs';
const GONE = ['Task', 'TaskBuilding', 'TaskFailed', 'TaskDone', 'Ticket', 'TicketLong', 'TicketDraft', 'TicketHanded', 'TicketLinked', 'TicketFollow', 'Comments', 'CommentsResolved', 'CommentsReply', 'CommentsSent', 'CommentsWrite', 'Health', 'HealthApplied'];
export const OLD = Object.fromEntries(SECTIONS.flatMap((s) => s.boards).filter((b) => !GONE.includes(b.file.replace('.dc.html', ''))).map((b) => [b.file.replace('.dc.html', ''), b]));
OLD.TaskPlanned.init = { at: 'task', pos: 0, tkOpen: true };
OLD.TaskPlanned.title = 'Planned: nothing is built yet, the whole ticket read';
