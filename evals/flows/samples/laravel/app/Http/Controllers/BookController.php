<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/** Books and who has them, kept in one file. `evals/flows` plants bugs in it. */
class BookController extends Controller
{
    private function path(): string
    {
        return storage_path('app/books.json');
    }

    private function all(): array
    {
        return is_file($this->path()) ? json_decode(file_get_contents($this->path()), true) : ['next' => 1, 'books' => []];
    }

    private function save(array $all): void
    {
        file_put_contents($this->path(), json_encode($all, JSON_FORCE_OBJECT));
    }

    private function problem(int $status, string $code): JsonResponse
    {
        return response()->json(['code' => $code], $status);
    }

    public function index(Request $request): JsonResponse
    {
        $lent = $request->has('lent') ? $request->boolean('lent') : null;
        $books = array_filter($this->all()['books'], fn ($b) => $lent === null || $b['lent'] === $lent);

        return response()->json(array_values($books));
    }

    public function store(Request $request): JsonResponse
    {
        if (trim((string) $request->input('title')) === '') {
            return $this->problem(400, 'title.required');
        }
        $all = $this->all();
        $book = ['id' => $all['next']++, 'title' => $request->input('title'), 'author' => $request->input('author'), 'lent' => false];
        $all['books'][$book['id']] = $book;
        $this->save($all);

        return response()->json($book, 201);
    }

    public function show(int $id): JsonResponse
    {
        $book = $this->all()['books'][$id] ?? null;

        return $book ? response()->json($book) : $this->problem(404, 'book.not_found');
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $all = $this->all();
        if (! isset($all['books'][$id])) {
            return $this->problem(404, 'book.not_found');
        }
        $all['books'][$id] = [...$all['books'][$id], 'title' => $request->input('title'), 'author' => $request->input('author')];
        $this->save($all);

        return response()->json($all['books'][$id]);
    }

    public function lend(int $id): JsonResponse
    {
        $all = $this->all();
        if (! isset($all['books'][$id])) {
            return $this->problem(404, 'book.not_found');
        }
        if ($all['books'][$id]['lent']) {
            return $this->problem(409, 'book.already_lent');
        }
        $all['books'][$id]['lent'] = true;
        $this->save($all);

        return response()->json($all['books'][$id]);
    }

    public function destroy(int $id): JsonResponse|Response
    {
        $all = $this->all();
        if (! isset($all['books'][$id])) {
            return $this->problem(404, 'book.not_found');
        }
        unset($all['books'][$id]);
        $this->save($all);

        return response()->noContent();
    }
}
