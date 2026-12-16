/** Two texts line by line, for showing the later one with what is new and what is gone. */
export function diffLines(before: string, after: string): { kind: "same" | "added" | "removed"; text: string }[] {
  // A field added after another gives that one a comma; the field is the same.
  const plain = (l: string) => l.replace(/,$/, "");
  const [a, b] = [before.split("\n"), after.split("\n")];
  let start = 0;
  while (start < a.length && start < b.length && plain(a[start]!) === plain(b[start]!)) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    plain(a[a.length - 1 - end]!) === plain(b[b.length - 1 - end]!)
  )
    end++;
  const [old, now] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
  const out: ReturnType<typeof diffLines> = b.slice(0, start).map((text) => ({ kind: "same", text }));
  // The longest common part, unless the two are so large that finding it would take long.
  const small = old.length * now.length <= 1_000_000;
  const width = now.length + 1;
  const longest = small ? new Uint32Array((old.length + 1) * width) : null;
  if (longest)
    for (let i = old.length - 1; i >= 0; i--)
      for (let j = now.length - 1; j >= 0; j--)
        longest[i * width + j] =
          plain(old[i]!) === plain(now[j]!)
            ? longest[(i + 1) * width + j + 1]! + 1
            : Math.max(longest[(i + 1) * width + j]!, longest[i * width + j + 1]!);
  let [i, j] = [0, 0];
  while (i < old.length || j < now.length) {
    if (longest && i < old.length && j < now.length && plain(old[i]!) === plain(now[j]!)) {
      out.push({ kind: "same", text: now[j]! });
      i++;
      j++;
    } else if (
      i < old.length &&
      (j >= now.length || !longest || longest[(i + 1) * width + j]! >= longest[i * width + j + 1]!)
    )
      out.push({ kind: "removed", text: old[i++]! });
    else out.push({ kind: "added", text: now[j++]! });
  }
  return [...out, ...b.slice(b.length - end).map((text) => ({ kind: "same" as const, text }))];
}
