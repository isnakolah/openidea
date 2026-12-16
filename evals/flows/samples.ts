/** The sample APIs Claude builds flows for, and the bugs planted in each afterwards. */
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");
const samples = join(import.meta.dirname, "samples");

export interface PlantedBug {
  what: string;
  file: string;
  find: string;
  replace: string;
}

export interface Sample {
  id: string;
  dir: string;
  /** Run once in the copy: dependencies and a first build. */
  prepare: string[][];
  /** Starts the API at `port`; its first answer says it is up. */
  start: (port: number) => { command: string[]; env?: Record<string, string> };
  /** Answers once the API is up. */
  ready: string;
  needs: string;
  bugs: PlantedBug[];
}

const handlers = "Features/Todos";
const products = "src/main/java/samples/ProductController.java";
const books = "app/Http/Controllers/BookController.php";

export const SAMPLES: Sample[] = [
  {
    id: "aspnet",
    dir: join(root, "fixtures/aspnet-minimal-api"),
    prepare: [["dotnet", "build", "--nologo", "-v", "q"]],
    start: (port) => ({
      command: ["dotnet", "run", "--no-launch-profile"],
      env: { ASPNETCORE_URLS: `http://localhost:${port}`, DOTNET_ROLL_FORWARD: "Major" },
    }),
    ready: "/health",
    needs: "dotnet",
    bugs: [
      {
        what: "Completing a todo doesn't complete it",
        file: `${handlers}/Commands/CompleteTodoCommand.cs`,
        find: "Done = true",
        replace: "Done = false",
      },
      {
        what: "A deleted todo stays",
        file: "Common/TodoStore.cs",
        find: "_todos.TryRemove(id, out _)",
        replace: "_todos.ContainsKey(id)",
      },
      {
        what: "The done filter is the wrong way round",
        file: `${handlers}/Queries/ListTodosQuery.cs`,
        find: "t.Done == done",
        replace: "t.Done != done",
      },
      {
        what: "The title is saved in capitals",
        file: `${handlers}/Commands/CreateTodoCommand.cs`,
        find: "request.Title.Trim()",
        replace: "request.Title.Trim().ToUpperInvariant()",
      },
      {
        what: "Deleting an unknown todo says it worked",
        file: `${handlers}/TodoEndpoints.cs`,
        find: "await handler.HandleAsync(request, cancellationToken) ? TypedResults.NoContent()",
        replace: "await handler.HandleAsync(request, cancellationToken) || true ? TypedResults.NoContent()",
      },
      {
        what: "Purging deletes unfinished todos too",
        file: `${handlers}/Commands/PurgeCompletedCommand.cs`,
        find: "store.All().Where(t => t.Done)",
        replace: "store.All()",
      },
    ],
  },
  {
    id: "spring",
    dir: join(samples, "spring"),
    prepare: [["gradle", "bootJar", "-q", "--no-daemon"]],
    start: (port) => ({ command: ["gradle", "bootRun", "-q", "--no-daemon", `--args=--server.port=${port}`] }),
    ready: "/api/products",
    needs: "gradle",
    bugs: [
      {
        what: "Selling doesn't take from the stock",
        file: products,
        find: "product.stock() - given.amount()",
        replace: "product.stock()",
      },
      {
        what: "More than the stock can be sold",
        file: products,
        find: "if (given.amount() > product.stock())",
        replace: "if (false)",
      },
      { what: "The stock filter is ignored", file: products, find: "inStock == null ||", replace: "true ||" },
      {
        what: "A new name isn't saved",
        file: products,
        find: "Product product = new Product(id, given.name(), given.stock());",
        replace: "Product product = new Product(id, find(id).name(), given.stock());",
      },
      {
        what: "A deleted product stays",
        file: products,
        find: "products.remove(find(id).id());",
        replace: "find(id);",
      },
      { what: "An empty name is accepted", file: products, find: "given.name().isBlank()", replace: "false" },
    ],
  },
  {
    id: "fastapi",
    dir: join(samples, "fastapi"),
    prepare: [
      ["python3", "-m", "venv", ".venv"],
      [".venv/bin/pip", "install", "-q", "-r", "requirements.txt"],
    ],
    start: (port) => ({ command: [".venv/bin/uvicorn", "app:app", "--port", String(port), "--log-level", "warning"] }),
    ready: "/openapi.json",
    needs: "python3",
    bugs: [
      { what: "Archiving doesn't archive", file: "app.py", find: '{"archived": True}', replace: '{"archived": False}' },
      {
        what: "The archived filter is ignored",
        file: "app.py",
        find: "if archived is None or n.archived == archived",
        replace: "",
      },
      { what: "A new body isn't saved", file: "app.py", find: ', "body": given.body}', replace: "}" },
      { what: "A deleted note stays", file: "app.py", find: "del notes[find(note_id).id]", replace: "find(note_id)" },
      {
        what: "An unknown note is a server error",
        file: "app.py",
        find: "if note_id not in notes:",
        replace: "if False:",
      },
      {
        what: "Archiving twice works",
        file: "app.py",
        find: "if find(note_id).archived:",
        replace: "if find(note_id).archived and False:",
      },
    ],
  },
  {
    id: "laravel",
    dir: join(samples, "laravel"),
    // The framework's own files come from its template; the sample is copied over them.
    prepare: [
      ["composer", "create-project", "laravel/laravel", ".app", "^12", "--quiet", "--no-interaction"],
      ["cp", "-R", "app", "routes", ".app/"],
      ["cp", "-R", ".app/.", "."],
      ["rm", "-rf", ".app"],
      ["php", "artisan", "install:api", "--without-migration-prompt", "--quiet"],
    ],
    start: (port) => ({ command: ["php", "artisan", "serve", `--port=${port}`] }),
    ready: "/api/books",
    needs: "composer",
    bugs: [
      { what: "Lending doesn't lend", file: books, find: "['lent'] = true;", replace: "['lent'] = false;" },
      { what: "The lent filter is ignored", file: books, find: "$lent === null ||", replace: "true ||" },
      {
        what: "A new author isn't saved",
        file: books,
        find: "'title' => $request->input('title'), 'author' => $request->input('author')];\n        $this->save($all);\n\n        return response()->json($all",
        replace:
          "'title' => $request->input('title')];\n        $this->save($all);\n\n        return response()->json($all",
      },
      { what: "A deleted book stays", file: books, find: "unset($all['books'][$id]);", replace: "" },
      {
        what: "A lent book can be lent again",
        file: books,
        find: "if ($all['books'][$id]['lent']) {",
        replace: "if (false) {",
      },
      {
        what: "An empty title is accepted",
        file: books,
        find: "trim((string) $request->input('title')) === ''",
        replace: "false",
      },
    ],
  },
];
