# Run and react: Pipeline, Alerts, Incident

Nobody has seen these rendered. Checked by `check.mjs` in the default state, in every `show` value, at six times of the
day, and with every confirm, tab, fold and picked run or rule open; by calling each page's handlers once in Node (only Send and the key handler failed, because the script has no open composer or real element); and by
adding up column widths at 1428, 1102 and 1088 px of page. All three: 0 problems, 0 hex, 0 off-scale, `light ok`.

| Screen | Height | Words before → after |
| --- | --- | --- |
| `Pipeline` | 856 (was 1030) | 390 → 304 |
| `Alerts` | 816 (was 960) | 545 → 290 |
| `Incident` | 996 (was 1340) | 774 → 414, the Lead's open window included |

## Pipeline

Changed
- 30 pipelines: 6 in full, worst first, 24 healthy behind one line (12 at a time). The filter searches all 30. The side list is gone.
- Any pipeline can be picked; its run shows below, stages in front. The log opens from a job, tests and scans from one row of tabs. All closed at first.
- Built actions: Run Pipeline… (pick the branch, the command follows), Run Again…, Cancel Run… (while it runs), Retry Stage…,
  Run Stage Again… (hover or focus), Approve…, Reject…. Confirming one shows it running. Prod says so in the confirm.
- YAML, commit, pull request and ticket are links on the run and in its menu.
- Time: stages, jobs, logs, the list and the counts are as they were at that minute. Healthy pipelines keep the last run they have now.

Own ideas
- **A stage is judged after it lands**: green jobs over a failing app do not make a green stage ("Since 10:41: 0.1% → 3.1% fail").
- **On one clock**: runs that shared the same minutes, above the api's 5xx. #51941 emptying the key inside #51938's nonprod stage is visible. Drag it to go back.

## Alerts

Changed
- Firings sit under their cause, with how far each is past its limit. Suspects, same order and ticks as System.
- One row per rule for three environments, a heartbeat, the last firing, and the file and line that declare it. 4 quiet ones fold.
- Silence… asks for how long, then shows under Silences with Remove the Silence…. Acknowledge… marks the row.
- Time: what fired at that minute. Before 10:44 nothing fires, and the page says what was already wrong. Rule definitions are today's.

Own ideas
- **Try another limit**: drag a rule's limit, or how often it looks, over the last 30 days: how many days it fires, and how much
  sooner today. It shows that a lower limit gains nothing here and looking every minute gains 2. Handed on as a task, never applied.
- **No rule saw it**: what went wrong and set nothing off, each with Make an Alert….

## Incident

Changed
- Three boxes answer it at a glance: Now, Tried, Next. They follow every step he runs.
- Timeline and log are one list, newest first, 9 shown. A click goes to that minute.
- The restore's confirm no longer starts open.
- The write-up is on the page from the start and fills in; Edit, Copy Summary, Post to ORD-812….
- Time: graph, steps, holds, timeline and write-up as they were. Before 10:58 it says the incident had not started.

Own ideas
- **Steps check themselves**: each says how it will show that it worked; the Lead reads that and marks it Worked, and the fallback says Not needed.
- **Play it from 10:28**: the incident plays back with the Lead's words above.

## Against round 1, the brief or the build

- Incident: resolving does **not** release the holds. The build releases them; releasing `deploy-configuration` would empty the Issuer again.
- Incident: replay runs the `bus-dead-letters` pipeline, as `Ask` and `Access` say; the build replays by itself.
- Pipeline: the api's prod stage reads "Not yet", held by the Lead, as on System; round 1 said it waits for him. Approve… is still there and warns.
- Pipeline: runs use `az pipelines run`, as System and `Ask` do; the build uses `az rest`. Cancel, retry and approve use `az rest`.
- Alerts: the prod firing of "Orders pipeline silent" moved from 25 to 18 Dec: System says prod had 7 days without an alert.
- Sample data I added: 14 pipelines and their run numbers, #51947 (validation of PR 8843, running), job times of #51938 and #51918, small peaks in the 30-day graph.

## Known limits

- On Pipeline and Alerts the Lead's window keeps its 10:52 messages when he looks at an earlier time, as on System. Incident hides them.
- The confirms for Approve and Reject show ‹placeholders› for the approval id.

## Other screens should match

- Same confirm texts for Restore Issuer and Move Traffic… as System.

## For the kit

- A choice in the confirm (`ask.opts`: branch, how long) and a note field (`ask.note`: approve, reject).
- Icons `mute` (Silence), `person`, `hammer` (faces of You and the Builder); a face class `.av`.
- A picked row, `.tr[data-on="true"]`.

## Fix round (to FACTS.md)

- Incident starts at 10:58. Before it: what the Lead gathered, and one thing done (it held the api's promotion at 10:52). Everything after is a step he runs.
- Incident: two new runbook steps. **Hold deploy-configuration…** pauses the pipeline (`az rest`, the CLI has no command) and joins the holds with Release…. **Fix the file from PR 8837** has Let the Lead Fix It.
- Incident: Resolve lists each hold with its own release.
- Incident: the Lead's message is from 10:52, and the picked time shows it from then. Height 980 to 996 for the fifth step.
- Pipeline: #51941 shows dev "No changes", nonprod "3 keys changed, one emptied", prod "No changes"; the logs say the same. Its line offers Let the Lead Fix It; Restore Issuer… is in the run's menu.
- Pipeline: running it again warns about nonprod only. #51918 started 09:31, gave dev its role at 09:40, and lacks Role Based Access Control Administrator.
- Alerts: a firing rule's own mark is Healthy; its row says since when. Dead letters count from 10:48:10 and 10:48:50.
- Restore Issuer… and Move Traffic… say "As you, Contributor until 12:40".
- No screen of mine mentions a change window, so the prod freeze is not on them.

The three questions are answered: Start an Incident stays, resolving keeps the holds, `az pipelines run` starts runs.
