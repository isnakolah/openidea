# Test round 2: tracks B (task chat) and C (board, Lead window, notices)

Frozen copy (commit 63532dbca), http://localhost:1462. **Chromium only**: Playwright's WebKit is not installed and nothing was installed. Line breaks, fades and motion are therefore not checked in the app's engine.

## Tested
- Scenes: TaskChat, TaskChatWriting, TaskChatAnswer, TaskChatJira, MotionChat, MotionAttach, LeadList, StandupTask, FactoryBoard, MotionBoard, MotionHand, MotionStory, MotionAsk, MotionLead, CommitAsk, Notice, NoticeWarn, NoticeError, NoticeLight, NoticeNarrow.
- Widths 1440, 1100, 900 (board also 1300, 1200, 1000, 950, 860); heights 900, 800, 700, 640, 600. Lead window at its default and narrowest width (resized with the arrow keys). Dark, and Light on a part of the scenes.
- Message boxes: one word, a long unbroken line, 12 and 40 lines, 3,000 characters pasted, spaces only, `@` + half a name, a pasted picture, chips, Esc, Tab order, send, Jira post and Undo, draft kept across tasks, leaving while the Lead writes.
- Lead's Markdown: headings, nested lists, table, code, long links, long word, quote (put into the sample talk by intercepting the request; no file changed).
- Names: rendered text, `title`, `aria-label`, `data-tooltip` and card menus of all the scenes, by script.
- Notices: three at once (step, dismiss, warning still there after 65 s), Set Aside + Undo timing, answer from a card menu.
- Board: resize, Done open and scrolled, card question, three-dot menu, ⌥↑, search by key and number, Tab focus.
- No page error or console error seen.

## Not tested
The other send key in Settings; German and Chinese; dragging a card by mouse; the Filter menu; whether movements look right; pointer on a notice stopping its clock; the limit notice at a real project opening (only the sample scene); icon tooltips outside the Work bar by eye (script found no icon-only button without `data-tooltip` on the board).

No hits for names beyond bug 6: no `#` number beside a key on any card, menu, notice or tooltip. Keys repeated inside branch and worktree paths are part of the path. LeadList's repeated keys are the sample's intended stress text.

Paths of pictures are under `scratch/test2/BC/`.

## Bugs

### 1. wrong: a long message in the Lead window pushes Send and + out of the window
Scene: TaskChat, LeadList (any scene with the Lead window). Dark, 1440 wide (same at 900 x 600).
Steps: window height 640 (or 700), click the Lead's box, enter 12 lines (40 lines at 700).
Expected: the box stops growing while Send and + are still inside the window, and scrolls inside.
Actual: the box grows past the bottom edge. Send is not visible at 640 and 600 with 12 lines, and at 700 with 40 lines (visible at 800 and 900). The "Waits for you" block is also pushed up over the last chat line, so two lines of text print over each other. Enter still sends.
Pictures: send-hidden-1440x640.png, send-hidden-board-1440x700.png, both-40-900x600.png. Always.

### 2. wrong: Undo after "Posted in Jira as you" loses what was typed
Scene: TaskChat, dark, 1440.
Steps: choose Jira under the task's box, replace the text with "Fixed in the next version.", Enter, press Undo in the notice.
Expected: the comment is deleted and the text is back in the box, ready to correct and send again.
Actual: "Deleted in Jira.", the box is empty and the text is nowhere. Pictures: jira-sent.png, jira-undo.png. Always.

### 3. wrong: the status bar's "N tasks" and its tooltip count different things
Scene: FactoryBoard, Notice (and NoticeError), 1440.
Steps: point at "4 tasks" at the bottom right.
Expected: numbers that add up to 4 and match the board.
Actual: "4 tasks", tooltip "1 building · 2 testing · 3 waiting for you" (6), while the Building column says 3. In NoticeError the label is "2 tasks" with the same tooltip. Picture of the bar: NoticeWarn.png. Always.

### 4. rough: raw backticks in a card's menu and in Notifications
Scene: TaskChat / FactoryBoard, dark, 1440.
Steps: (a) three dots on "Refuse orders after closing"; (b) open Notifications.
Expected: `opensAt` and `POST /orders` set as code, as in the Lead window and the card's popover, or plain.
Actual: "Add `opensAt` to the refusal?" and "a field to `POST /orders`" with the marks. Pictures: dots.png, notif-after.png. Always.

### 5. rough: the Lead window at its narrowest is not usable
Scene: LeadList, TaskChat; 1440 and 900.
Steps: focus the Lead window's resize edge, press → until it stops (about 160 px).
Expected: a minimum width at which the content still reads, or a layout made for it.
Actual: the plan's title is reduced to the letter "U"; "Waits for you" breaks into three lines; "Allow for #50 Only" runs to the block's right edge with no margin; the fourth question ("1 not blocking") is below the fold of its list with nothing saying so (it scrolls with the wheel); only a few words of chat show per line, about six lines in all. Pictures: LeadList-narrow-kbd.png, TaskChat-900-narrow.png. Always.

### 6. rough: the Lead's sentence names the same thing twice: "commented on CRT-733; it is on CRT-733."
Scene: TaskChat, FactoryBoard, any with the sample talk; all widths.
Steps: read the Lead's 15:06 message.
Expected: a Jira issue once ("Ida Holm commented on CRT-733.").
Actual: "Ida Holm commented on CRT-733; it is on CRT-733." The stored text is "…commented on CRT-733; it is on #52", and #52 is that issue's task, so the renaming produces the key twice. A real Lead can write the same. Picture: LeadList-narrow-kbd.png shows the window; the sentence is readable in TaskChat-900-light.png. Always.

### 7. rough: Work bar counters and icons show no tooltip on keyboard focus
Scene: FactoryBoard, 1440 and 900.
Steps: Tab from "Board" across the bar.
Expected: the same help the pointer gets; needed most at 1100 and narrower, where the counters are a bare "3" and "3".
Actual: Design and Factory show their tooltip; "3 need you", "3 updates", the refresh time, Search, Filter, More Pages and New Task show none. Picture: focus-need.png. Always.

### 8. rough: sending a comment moves the page
Scene: TaskChat, 1440 x 900.
Steps: page at the top, click the task's box, Enter.
Expected: the place being read stays; the answer takes room without shifting the text.
Actual: the page scrolls about 150 px: the summary leaves the view and the Lead's 15:03 card jumps from y=543 to y=393. Pictures: TaskChat-1440.png, send1.png. Always.

### 9. rough: task header cut at 900 with the Lead window narrow
Scene: TaskChat, 900, Lead window at narrowest.
Expected: "Usage 412k" folds into More, like the rest at narrow sizes.
Actual: it is cut to "Usa" at the right edge of the page. Picture: TaskChat-900-narrow.png. Always.

### 10. rough: in Done, the three dots cover the card's date
Scene: FactoryBoard, 1100, Done opened.
Steps: point at "Sign in with a phone number".
Expected: the date steps aside or the dots have their own place.
Actual: "20 [···": the dots sit on "20 Dec". Picture: done-dots.png. Always.

## Suggestions
1. Keep the board wider than the Lead window in small windows. At 860 to 1000 the Lead keeps 390 px and the board shows one and a half to two and a half columns with a cut card (board-860.png, board-1000.png).
2. Do not put your own confirmations ("Posted in Jira as you", "Deleted in Jira") on the bell's count: it rose from 3 to 5 from my own two clicks, and the 3 real questions are what it should mean (notif-after.png).
3. The Lead's box offers no `@` menu while the task's box does; a typed "@bui" just sits there (lead-at.png). Offer the same menu, or for "@ida" in the task's box say that only the team can be mentioned.
4. A picture pasted in the Lead's box becomes the text "[Image #1]", in the task's box a named chip with × (picture.png). Use the chip in both.
5. The Lead's wide code blocks scroll sideways with nothing showing that more follows; the line ends in mid-word (md-1440-0-mid.png). A fade or a scroll bar would say it.
