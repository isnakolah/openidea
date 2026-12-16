/** The test method around a line, in any language whose tests name themselves. */
export interface TestAt {
  name: string;
  /** 0-based line of its declaration. */
  line: number;
  body: string;
}

const DECLARATIONS: readonly { file: RegExp; mark: RegExp; name: RegExp }[] = [
  {
    file: /\.cs$/,
    mark: /\[(?:Fact|Theory|Test|TestCase|TestMethod)\b/,
    name: /\b(?:Task|void|ValueTask)\s+(\w+)\s*\(/,
  },
  { file: /\.(?:java|kt)$/, mark: /@(?:Test|ParameterizedTest)\b/, name: /\b(?:void|fun)\s+(`[^`]+`|\w+)\s*\(/ },
  { file: /\.py$/, mark: /\bdef\s+test_/, name: /\bdef\s+(test_\w+)\s*\(/ },
  { file: /\.php$/, mark: /\bfunction\s+test|#\[Test\]|@test\b/, name: /\bfunction\s+(\w+)\s*\(/ },
  { file: /\.[jt]sx?$/, mark: /\b(?:it|test)(?:\.\w+)?\(/, name: /\b(?:it|test)(?:\.\w+)?\(\s*["'`]([^"'`]+)/ },
];

/** Something that sends requests: the rest has nothing a flow could do. */
const SENDS =
  /\.(?:Get|Post|Put|Patch|Delete|Send)\w*Async\s*\(|\b(?:mockMvc|webTestClient|restTemplate|given\(\)|RestAssured)\b|\b(?:client|app|request)\w*\.(?:get|post|put|patch|delete)(?:Json)?\s*\(|->(?:get|post|put|patch|delete)(?:Json)?\(/i;

export function testAt(path: string, text: string, line: number): TestAt | null {
  const kind = DECLARATIONS.find((d) => d.file.test(path));
  if (!kind) return null;
  const lines = text.split("\n");
  const marks = lines.flatMap((l, i) => (kind.mark.test(l) ? [i] : []));
  let at = -1;
  for (const m of marks) if (m <= line) at = m;
  // On the attributes above, or the summary over them.
  if (at < 0) return null;
  const next = marks.find((m) => m > at) ?? lines.length;
  let named = -1;
  let name = "";
  for (let i = at; i < Math.min(next, at + 12); i++) {
    const found = kind.name.exec(lines[i]!)?.[1];
    if (!found) continue;
    named = i;
    name = found.replaceAll("`", "");
    break;
  }
  if (named < 0) return null;
  const body = lines.slice(at, next).join("\n").trimEnd();
  return SENDS.test(body) ? { name, line: named, body } : null;
}
