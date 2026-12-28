/** The pictures of a board's styles, and the folder its other pictures are served from. The cut takes those itself. */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, parse } from "node:path";

export const MOST_PICTURE = 2 << 20;

const TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};
const MEDIA: Record<string, string> = Object.fromEntries(Object.entries(TYPES).map(([type, end]) => [end, type]));

export interface Picture {
  name: string;
  bytes: Buffer;
}

/** The files that can stand for an address: beside the board, or named by the address's last part. */
export class PictureFolder {
  readonly #files = new Map<string, string>();

  constructor(folders: string[]) {
    for (const folder of folders) {
      if (!existsSync(folder)) throw new Error(`There is no folder of pictures at ${folder}`);
      for (const file of readdirSync(folder)) {
        const { name, ext } = parse(file);
        const end = ext.slice(1).toLowerCase().replace("jpeg", "jpg");
        if (!MEDIA[end]) continue;
        // By the whole name and without its ending: addresses of a canvas have none.
        for (const key of [file, name]) if (!this.#files.has(key)) this.#files.set(key, join(folder, file));
      }
    }
  }

  find(address: string): string | null {
    const last = address.split(/[?#]/)[0]!.split("/").at(-1) ?? "";
    return this.#files.get(last) ?? null;
  }
}

export const mediaType = (file: string): string =>
  MEDIA[parse(file).ext.slice(1).toLowerCase().replace("jpeg", "jpg")] ?? "application/octet-stream";

export class Pictures {
  readonly taken = new Map<string, Picture>();
  /** Addresses nothing was found for, each once. */
  readonly missing = new Set<string>();
  readonly #folder: PictureFolder;

  constructor(folder: PictureFolder) {
    this.#folder = folder;
  }

  add(bytes: Buffer, end: string): string {
    const name = `${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}.${end}`;
    this.keep(name, bytes);
    return `book:pictures/${name}`;
  }

  /** A picture that has its name already: one of a drawing. */
  keep(name: string, bytes: Buffer): void {
    if (bytes.length > MOST_PICTURE) throw new Error(`a picture has ${bytes.length} bytes, more than the book takes`);
    this.taken.set(name, { name, bytes });
  }

  /** Every `url(…)` of a style sheet. */
  inStyles(css: string): string {
    const address = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]*))\s*\)/g;
    return css.replace(address, (all, double?: string, single?: string, bare?: string) => {
      const named = double ?? single ?? bare ?? "";
      if (/^(?:#|book:)/.test(named)) return all;
      const found = this.#take(named);
      // `none` is right for a background and for a mask, and an unknown address would be refused by the book.
      return found ? `url(${found})` : "none";
    });
  }

  #take(address: string): string | null {
    const data = /^data:([\w.+/-]+)((?:;[\w=.-]+)*),([\s\S]*)$/.exec(address);
    if (data) {
      const end = TYPES[data[1]!];
      if (!end) return this.#miss(address.slice(0, 40));
      const isBase64 = data[2]!.includes(";base64");
      return this.add(isBase64 ? Buffer.from(data[3]!, "base64") : Buffer.from(decodeURIComponent(data[3]!)), end);
    }
    const file = this.#folder.find(address);
    return file ? this.add(readFileSync(file), TYPES[mediaType(file)]!) : this.#miss(address);
  }

  #miss(address: string): null {
    this.missing.add(address);
    return null;
  }
}
