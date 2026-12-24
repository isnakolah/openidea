/** A `.http` file in its editor for tests: the page around a real text editor. */
import { EditorView } from "@codemirror/view";
import { history } from "@codemirror/commands";
import { render } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { httpDoc, publishHttp } from "../httpDoc";
import { httpModelExtension } from "../source/model";
import { HttpEditor } from "./HttpEditor";

function Text({ path, text }: { path: string; text: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      doc: text,
      extensions: [history(), httpModelExtension, publishHttp(path)],
    });
    return () => view.destroy();
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- the text it opens with
  }, [path]);
  return <div ref={host} data-testid="source" />;
}

export function openHttpFile(path: string, text: string) {
  const view = render(
    <HttpEditor path={path} tabId="t">
      <Text path={path} text={text} />
    </HttpEditor>,
  );
  return { ...view, text: () => httpDoc(path)!.text };
}
