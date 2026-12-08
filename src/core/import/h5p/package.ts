import { unzipSync, strFromU8 } from "fflate";

/**
 * A .h5p file is a zip: `h5p.json` (what it is: the title, the main library, the licence), `content/content.json` (the parameters of that library,
 * with other libraries nested in it), `content/images/...` and so on, and the code of the libraries - which is never read here, let alone run.
 */

export class H5pError extends Error {
  constructor(readonly code: "not-h5p") {
    super("Not an H5P file");
    this.name = "H5pError";
  }
}

/** A file or an address as the parameters name it: `{ path: "images/x.png", mime, width, height, copyright }`. */
export interface H5pFile {
  path?: string;
  mime?: string;
  width?: number;
  height?: number;
  copyright?: H5pCopyright;
}

export interface H5pCopyright {
  title?: string;
  author?: string;
  source?: string;
  license?: string;
  version?: string;
}

/** A piece of content inside another one. */
export interface H5pNode {
  library: string;
  params: Params;
  metadata?: H5pMetadata;
}

export interface H5pMetadata {
  title?: string;
  license?: string;
  licenseVersion?: string;
  source?: string;
  authors?: { name?: string; role?: string }[];
}

/** Parameters are whatever the file says: every reading of them checks what it gets. */
export type Params = Record<string, unknown>;

export const obj = (value: unknown): Params => (value && typeof value === "object" && !Array.isArray(value) ? (value as Params) : {});
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const str = (value: unknown): string => (typeof value === "string" ? value : "");
export const num = (value: unknown, fallback = 0): number => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

/** "H5P.MultiChoice 1.16" -> "MultiChoice". */
export const typeName = (library: string) => library.split(" ")[0].replace(/^H5P\./, "");

export function nodeOf(value: unknown): H5pNode | null {
  const node = obj(value);
  const library = str(node.library);
  return library ? { library, params: obj(node.params), metadata: obj(node.metadata) as H5pMetadata } : null;
}

export interface H5pPackage {
  title: string;
  main: H5pNode;
  metadata: H5pMetadata;
  /** A file of `content/`, by the path the parameters name it with. */
  file(path: string): Uint8Array | undefined;
}

export function openPackage(bytes: Uint8Array): H5pPackage {
  let files: Record<string, Uint8Array>;
  let info: Params;
  let params: unknown;
  try {
    files = unzipSync(bytes, { filter: (entry) => entry.name === "h5p.json" || entry.name.startsWith("content/") });
    info = obj(JSON.parse(strFromU8(files["h5p.json"])));
    params = JSON.parse(strFromU8(files["content/content.json"]));
  } catch {
    throw new H5pError("not-h5p");
  }
  const library = str(info.mainLibrary);
  if (!library) throw new H5pError("not-h5p");
  return {
    title: str(info.title).trim(),
    main: { library, params: obj(params) },
    metadata: info as H5pMetadata,
    file: (path) => files[`content/${path.replace(/#.*$/, "")}`],
  };
}
