/**
 * What the person changed by hand in the project beside the team, and how the Committer sorts it: a note on a
 * booking in two commits, and three files that stay out. The Commit window reads all of it from the window's own
 * calls, so they are answered here.
 */
import type { BranchInfo, FileStatus, LeftFile, OwnCommitPlan, SheetFile, VcsRoot } from "@/platform/ipc";
import { setInvokeRoute } from "@/platform/tauriCore";
import { BASE, SERVICE } from "./activity";
import { orderFileAt } from "./changes";
import { file, keyAt, leftFile, MASKED_KEY, sideOf } from "./sheet";
import { inRoot, putFiles, ROOT } from "./task-files";

const BOOKING = "src/Tables/Booking.cs";
const STORE = "src/Tables/BookingStore.cs";
const SHOULD = "tests/Tables/BookingShould.cs";
const VIEW = "web/Staff/StaffView.razor";
const STYLE = "web/Staff/staff.css";
const NOTES = "todo.txt";
const ENV = ".env.test";

// Every line as a patch marks it: " " in both, "-" before only, "+" after only.
const booking = ` using Acme.Shops;
 using Acme.Time;

 namespace Acme.Tables;

 /// <summary>
 /// A table that is kept for a guest. It is written once, when the
 /// guest books, and it is never changed after that: whoever comes later
 /// or with more people books again.
 /// </summary>
 [Record("bookings")]
 public class Booking
 {
     public int Guests { get; init; }
     public TimeOnly At { get; init; }
+
+    /// <summary>What the guests asked for, in their own words.</summary>
+    public string? Note { get; init; }
 }`;

const store = ` using Acme.Data;
 using Acme.Time;

 namespace Acme.Tables;

 /// <summary>Keeps the bookings of one shop.</summary>
 public sealed class BookingStore
 {
     private readonly IDatabase db;
     private readonly IClock clock;

     public BookingStore(IDatabase db, IClock clock)
     {
         this.db = db;
         this.clock = clock;
     }

     /// <summary>The bookings that are still to come, the next one first.</summary>
     public IReadOnlyList<Booking> Coming()
     {
         return db.Bookings
             .Where(booking => booking.At >= clock.Now)
             .OrderBy(booking => booking.At)
             .ToList();
     }

     /// <summary>The booking that was made last.</summary>
     public Booking Last() => db.Bookings[^1];

     /// <summary>How many guests are booked at a time.</summary>
     public int GuestsAt(TimeOnly at)
     {
         return db.Bookings
             .Where(booking => booking.At == at)
             .Sum(booking => booking.Guests);
     }

     /// <summary>Keeps a new booking.</summary>
     public void Save(Booking booking)
     {
-        db.Insert(booking.Guests, booking.At);
+        db.Insert(booking.Guests, booking.At, booking.Note);
     }

     /// <summary>Takes a booking out, when the guest calls it off.</summary>
     public void Remove(Booking booking)
     {
         db.Delete(booking.Guests, booking.At);
     }

     /// <summary>Whether anybody is booked at a time.</summary>
     public bool IsBooked(TimeOnly at)
     {
         return GuestsAt(at) > 0;
     }
 }`;

const should = ` using Acme.Tables;
 using Xunit;

 namespace Acme.Tables.Tests;

 public class BookingShould
 {
     private readonly BookingStore store = new(new FakeDatabase(), new FakeClock());

     private static Booking ABooking(string? note = null) => new()
     {
         Guests = 4,
         At = new TimeOnly(19, 30),
         Note = note,
     };

     [Fact]
     public void Keeps_how_many_come()
     {
         store.Save(ABooking());
         Assert.Equal(4, store.Last().Guests);
     }
 
+    [Fact]
+    public void Keeps_the_note()
+    {
+        store.Save(ABooking("By the window"));
+        Assert.Equal("By the window", store.Last().Note);
+    }
 }`;

const view = ` @page "/staff"
 @inject BookingStore Bookings
 @inject IClock Clock

 <PageTitle>Today</PageTitle>

 <h1>Today</h1>

 @if (!coming.Any())
 {
     <p>Nobody is booked for the rest of the day.</p>
 }

 <table class="bookings">
   <thead>
     <tr>
       <th>Time</th>
       <th>Guests</th>
       <th>Note</th>
     </tr>
   </thead>
   <tbody>
   @foreach (var booking in coming)
   {
   <tr>
     <td>@booking.At</td>
     <td>@booking.Guests</td>
+    <td class="note" title="@booking.Note">@booking.Note</td>
   </tr>
   }
   </tbody>
 </table>

 @code {
     private IReadOnlyList<Booking> coming = [];

     protected override void OnInitialized() => coming = Bookings.Coming();
 }`;

const style = ` .bookings {
   width: 100%;
   border-collapse: collapse;
 }

 .bookings th {
   text-align: left;
   font-weight: 600;
 }

 .bookings td {
   padding: 8px 12px;
   border-top: 1px solid var(--line);
 }

 .bookings tr:first-child td {
   border-top: 0;
 }
+.note { max-width: 240px; overflow: hidden; text-overflow: ellipsis; }`;

const CHANGED: Record<string, string[]> = {
  [BOOKING]: booking.split("\n"),
  [STORE]: store.split("\n"),
  [SHOULD]: should.split("\n"),
  [VIEW]: view.split("\n"),
  [STYLE]: style.split("\n"),
};

const NOT_IN_GIT: Record<string, string> = {
  [ENV]: `PAYMENTS_KEY=${MASKED_KEY}\n`,
  [NOTES]: "note on a booking, then ask Ida about allergies\ntablet: does the table plan scroll?\n",
};

/** The line of `SERVICE`, from 1, that held nothing but white space. */
const SPACES_AT = 62;
const serviceNow = () => orderFileAt(SERVICE, BASE)!;
const serviceBefore = () =>
  serviceNow()
    .split("\n")
    .map((l, i) => (i === SPACES_AT - 1 ? "  " : l))
    .join("\n");

const textBefore = (path: string): string | null => {
  const lines = CHANGED[path];
  if (lines) return sideOf("before", lines);
  return path === SERVICE ? serviceBefore() : null;
};
const textNow = (path: string): string | null => {
  const lines = CHANGED[path];
  if (lines) return sideOf("after", lines);
  return path === SERVICE ? serviceNow() : (NOT_IN_GIT[path] ?? null);
};

/** The changed files in the order of the Commit window. */
const TRACKED = [BOOKING, STORE, SHOULD, SERVICE, VIEW, STYLE];
const status = (path: string, change: FileStatus["unstaged"]): FileStatus => ({
  path: inRoot(path),
  relPath: path,
  staged: null,
  unstaged: change,
  renamedFrom: null,
});

const HEAD = "9e04c1d7".padEnd(40, "0");

const LEFT: LeftFile[] = [
  leftFile(file(SERVICE, 1, 1), "onlySpaces", "Only white space"),
  leftFile(file(NOTES, 2, 0, "added"), "yours", "Your notes", { by: "You", canDiscard: false }),
  leftFile(file(ENV, 1, 0, "added"), "secret", "Holds a key", { secrets: [keyAt(0)] }),
];

const plan = (): OwnCommitPlan => ({
  id: "own-1",
  branch: "main",
  head: HEAD,
  commits: [
    {
      id: "1",
      subject: "Keep a note with a table booking",
      body: null,
      files: [file(BOOKING, 3, 0), file(STORE, 1, 1), file(SHOULD, 6, 0)],
    },
    {
      id: "2",
      subject: "Show the note in the staff view",
      body: null,
      files: [file(VIEW, 1, 0), file(STYLE, 1, 0)],
    },
  ],
  left: LEFT,
  note: null,
  fallback: null,
  author: null,
  authorDate: null,
  runHooks: null,
});

const IDENTITY: Record<string, string> = { "user.name": "Dana", "user.email": "dana@example.test" };

/** Puts the changes in the project and answers what the Commit window asks about them. */
export function serveOwnChanges(): void {
  const paths = [...TRACKED, ...Object.keys(NOT_IN_GIT)];
  putFiles(Object.fromEntries(paths.map((path) => [path, textNow(path)!])));
  /** The commits made here, and the files each of them took. */
  let made: { commit: string; paths: string[] }[] = [];
  let count = 0;

  const head = () => made.at(-1)?.commit ?? HEAD;
  const changes = (): FileStatus[] => {
    const gone = new Set(made.flatMap((m) => m.paths));
    return [
      ...TRACKED.map((path) => status(path, "modified")),
      ...Object.keys(NOT_IN_GIT).map((path) => status(path, "untracked")),
    ].filter((f) => !gone.has(f.relPath));
  };
  const root = (): VcsRoot => ({
    root: ROOT,
    branchRoot: ROOT,
    kind: "git",
    operation: null,
    head: "main",
    headCommit: head(),
    hasRemotes: true,
    hasTags: false,
  });
  const branch = (): BranchInfo => ({
    head: "main",
    headCommit: head(),
    upstream: null,
    ahead: 0,
    behind: 0,
    operation: null,
  });
  const relative = (path: string) => (path.startsWith(`${ROOT}/`) ? path.slice(ROOT.length + 1) : path);

  /** Makes the commits of `of` in the sample, and says which. */
  const create = (of: OwnCommitPlan) => {
    const commits = of.commits.map((c) => ({
      commit: `c0${(++count).toString(16)}`.padEnd(40, "a"),
      paths: c.files.map((f: SheetFile) => f.path),
    }));
    made = [...made, ...commits];
    return { branch: "main", commits: commits.map((c) => c.commit), note: null };
  };

  setInvokeRoute((command, args) => {
    const of = (args ?? {}) as { path?: string; key?: string; plan?: OwnCommitPlan; commits?: string[] };
    const path = relative(of.path ?? "");
    const answer = (value: unknown) => Promise.resolve(value);
    switch (command) {
      case "vcs_roots":
        return answer([root()]);
      case "vcs_status":
      case "vcs_status_paths":
        return answer(changes());
      case "vcs_branch_info":
        return answer(branch());
      case "vcs_stashes":
        return answer([]);
      case "vcs_config_get":
        return answer(IDENTITY[of.key ?? ""] ?? null);
      case "vcs_file_at":
        return answer(textBefore(path));
      case "fs_read_text": {
        const text = textNow(path);
        return text === null ? null : answer(text);
      }
      case "fs_probe": {
        const text = textNow(path);
        return text === null ? null : answer({ size: text.length, binary: false, tooLarge: false });
      }
      case "factory_commit_plan":
        return answer(plan());
      case "factory_commit_create":
        return answer(create(of.plan!));
      case "factory_commit_undo":
        made = made.filter((m) => !of.commits?.includes(m.commit));
        return answer(null);
      default:
        return null;
    }
  });
}

/** The files that Git knows, which the Commit window ticks. */
export const TICKED = TRACKED.map(inRoot);
