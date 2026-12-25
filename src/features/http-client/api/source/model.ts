/** The `.http` text of an editor, read (`httpFile.ts`), as part of the editor's state. */
import { Annotation, StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import { parseHttp, type HttpFile } from "../httpFile";

export interface Model {
  file: HttpFile;
  /** False while a long text is being typed in: `file` is still the text before. */
  current: boolean;
  /** Reading it takes too long to do on every key. */
  slow: boolean;
}

/** A read of this long, of a text of this size, waits until the typing pauses. */
const SLOW_MS = 4;
const SLOW_LENGTH = 20_000;
export const PAUSE_MS = 120;

type Read = { file: HttpFile; slow: boolean };
/** The last few texts: the views and the form of one ask for the same. */
let recent: Read[] = [];

export function readHttp(text: string): Read {
  const known = recent.find((r) => r.file.text === text);
  if (known) return known;
  const started = performance.now();
  const file = parseHttp(text);
  const read = { file, slow: text.length > SLOW_LENGTH && performance.now() - started > SLOW_MS };
  recent = [read, ...recent].slice(0, 6);
  return read;
}

const wasRead = StateEffect.define<Model>();
/** This change has to be seen at once, however long the text is. */
export const readNow = Annotation.define<boolean>();

const read = (state: EditorState): Model => ({ ...readHttp(state.doc.toString()), current: true });

export const httpModel = StateField.define<Model>({
  create: read,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(wasRead)) return e.value;
    if (!tr.docChanged) return value;
    return value.slow && !tr.annotation(readNow) ? { ...value, current: false } : read(tr.state);
  },
});

/** The file as it is now, also in the middle of typing. */
export function fileOf(state: EditorState): HttpFile {
  const model = state.field(httpModel, false);
  return model?.current ? model.file : readHttp(state.doc.toString()).file;
}

const catchUp = ViewPlugin.fromClass(
  class {
    timer: ReturnType<typeof setTimeout> | undefined;
    constructor(readonly view: EditorView) {
      if (!view.state.field(httpModel).current) this.later();
    }
    update(u: ViewUpdate) {
      if (u.docChanged && !u.state.field(httpModel).current) this.later();
    }
    later() {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        const { state } = this.view;
        if (!state.field(httpModel).current) this.view.dispatch({ effects: wasRead.of(read(state)) });
      }, PAUSE_MS);
    }
    destroy() {
      clearTimeout(this.timer);
    }
  },
);

export const httpModelExtension: Extension = [httpModel, catchUp];
