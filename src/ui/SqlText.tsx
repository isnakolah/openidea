import { Fragment, useMemo, type ReactNode } from "react";
import { SQL_START, SQL_TOKEN_VARS, sqlTokens } from "./sqlTokens";

/** SQL in the Color Scheme's SQL colours, for a statement shown outside an editor. */
export function SqlText({ sql }: { sql: string }): ReactNode {
  return useMemo(() => {
    let state = SQL_START;
    let offset = 0;
    const lines: ReactNode[] = [];
    for (const line of sql.split("\n")) {
      const [ranges, next] = sqlTokens(line, 0, state);
      state = next;
      const key = offset;
      offset += line.length + 1;
      const parts: ReactNode[] = [];
      let at = 0;
      for (const r of ranges) {
        if (r.start > at) parts.push(line.slice(at, r.start));
        parts.push(
          <span key={r.start} style={{ color: `var(${SQL_TOKEN_VARS[r.kind]})` }}>
            {line.slice(r.start, r.end)}
          </span>,
        );
        at = r.end;
      }
      if (at < line.length) parts.push(line.slice(at));
      lines.push(
        <Fragment key={key}>
          {key > 0 && "\n"}
          {parts}
        </Fragment>,
      );
    }
    return lines;
  }, [sql]);
}
