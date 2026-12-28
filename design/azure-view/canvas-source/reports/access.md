# Designer `access`: Access, Cost, Settings

Nobody has seen these rendered. Checked by `check.mjs` (default, every `show`, the past, and every tab, fold, dialog and
stage), by calling the handlers in Node up to two steps deep (no errors), and by adding up widths and heights.

| Screen | Height | Words before → after |
| --- | --- | --- |
| `Access` | 1024 (was 1000) | 479 → 371 |
| `Cost` | 1064 (was 1760) | 784 → 345 |
| `Settings` | 936 (was 1140) | 617 → 248 |

## Access

Changed
- The state: "You can change nonprod until 12:40", with Extend…. Three cards and a table became one list of roles on a time axis.
- Activate…, Extend… and Deactivate… are one dialog: hours, reason (ticket first), and the command that follows them.
  The role's bar on the page grows as he picks the hours. A role that needs approval says so and then shows "Asked".
- **Blocked by a role**: what a missing role stops, each with the role that opens it. Greyed menu items elsewhere lead here.
- **Ends next**: the Contributor role, the pipelines' client secret (7 Jan), the TLS certificate (14 Jan).
- **PIM for Groups**: the `groups` tweak draws signed in, signed out, waiting for the browser, not allowed, just activated.
  After activating, a line says to run `az login` again, then to wait a few minutes.
- At an earlier time: roles, blocks and today's access follow the time. At 10:37 he could only look.

My ideas
- **One table, turned round**: "Who can do what on Key Vault"; click a name and it becomes "What can sp-orders-deploy do".
  A role that is missing and needed shows as Missing in its cell.
- **Roles by what they unlock** (Blocked by a role), so he need not know role names.
- **See the hours before asking**: the lighter bar while the dialog is open.

Against round 1
- "Request…" is Activate… for every role; the Approval column says who decides.
- "Rotate…" for the client secret is **Replace…**: federated sign-in, so nothing expires again. Rotating by command prints the secret.
- Round 1 said restoring the Issuer needs App Configuration Data Owner. The kit's command works with Contributor, so that claim is gone.

## Cost

Changed
- Four big cards became four rows: spent, forecast, budget, share, against November. A click filters the page.
- One chart: a bar a day, the days to come lighter, the budget as a dashed line, and the same as a table.
- Budgets sit in the environment rows (Edit Budget… in nonprod's menu). "By type" is a switch on the resource list.
- Every saving opens the confirm with its command, what it saves and its undo. The registry clean-up starts with a dry run.
- Forecast now follows what was built: each day left costs what its weekday cost on average.

My ideas
- **Try a saving**: tick one and January moves, in the environment row and in the total.
- **Cost per 1,000 requests** for each environment.
- **What a release costs a day**, before and after.

Time: Azure books cost by the day, so an earlier time shows the numbers of now and says so. Only what began at 10:41 drops out.

Against round 1: there is no "today so far". Cost Management has not booked today, and the old figures disagreed with System.

## Settings

Changed
- `.openidea/azure.toml` as a form and as the file, side by side. The file has the keys the loader accepts today, and one proposed: `replay_pipeline`.
- **Find Environments**, with what each one was found by. The rows show it in the `environments found` stage.
- First run is this page before there is a file. The `stage` tweak draws: no Azure CLI, not signed in, no settings yet,
  environments found. In Play they lead into each other; "Set Up Again…" in the file's menu starts it.
- No time control: settings have no "as of". The VPN state stays in the row.

My ideas
- **The two views are linked**: click a line and its field lights up, and the other way round. Unsaved lines have a blue edge.
- **Shared with the team / Only you, on this machine**: the VPN connection, notices and quiet hours are personal, so not in the file.
- **What this can read**: each kind of read by environment. Disconnect the VPN and the private ones turn, with Connect VPN beside them.

Against round 1
- Removed, because the loader refuses the keys or the value is fixed in the build: find by tags, gates to approve here,
  background rate, live every 2 s. The Azure DevOps project is read from the git remote.
- "What the Lead may do" was four fixed rows. It is now one message in the Lead's window.
- Before a role ends: 15 minutes, as built, not 10.

## What other screens must match

- December so far is $4,592, forecast $5,688 of $6,400 for all three. `Upcoming` says nonprod ends $85 under: it is $86 here.
- `Config`: the vault is `kv-orders-np-eus-001`; sp-orders-deploy lacks Role Based Access Control Administrator there.
- Nonprod's 95% includes about $12 of logs from the failing api today.

## For the kit

- The confirm with inputs (hours and reason), the small checkbox `.tick`, the note after an action `.after`, the form row `.fr`.

## Fix round, to `FACTS.md`

The director answered the three questions: System's tile becomes the month, Replace… stays, personal settings stay on this machine.

- `Access`: Reader comes from `grp-orders-developers`. In nonprod he reads dead-letter bodies through `grp-orders-sb-ops`, so that
  is no longer blocked; the prod one is, by a PIM role with an approver. The api's Key Vault role in nonprod is Not yet (refused
  09:58); the bff's 6 references resolve. The 09:40 grant in dev is in today's list. Remove Assignment… is greyed unless User
  Access Administrator is active, because Contributor cannot remove a role.
- `Cost`: 37 untagged images, 6.1 of 18.6 GB. That clean-up now saves $0, because the registry's price includes 100 GB
  (`Registry` says so). New saving: prod's Redis from 6 GB to 2.5 GB, $173 a month, the difference to what nonprod's size costs
  here. It needs Contributor on prod, so its button is Activate in PIM…. All savings: $329 a month. "Coming up" links to `Upcoming`.
- `Settings`: 40, 38 and 40 resources. The row for notices is "Azure notifications"; its tooltip names the group.

Settled after it: `[service_bus] replay_pipeline` is a proposed setting, new for the loader. `Settings` shows it in the file and
as "Replay dead letters with" in the form; left empty, OpenIDEA replays them itself. It is the one key drawn that the loader does not take yet.

Last fact: Contributor on nonprod is on both resource groups, containers and data. The role's row shows both, and activating, extending
or deactivating it sends one request for each.
In dev he is Contributor all the time, not through PIM: it is among the 4 always-on roles. `Cost` needed no change: its changes in
dev and nonprod run, and prod's Redis is greyed in the menu with Activate in PIM… on the row.
