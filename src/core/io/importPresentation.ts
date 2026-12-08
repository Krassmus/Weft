import { open } from "@tauri-apps/plugin-dialog";
import { tempDir } from "@tauri-apps/api/path";
import { readFile, remove } from "@tauri-apps/plugin-fs";
import { useAssetStore } from "../assets/assetStore";
import { H5pError, importH5p } from "../import/h5p/convert";
import type { H5pReport } from "../import/h5p/convert";
import { h5pLabels } from "../import/h5p/messages";
import type { ImportedAsset } from "../import/media";
import { importPptx, PptxError } from "../import/pptx/convert";
import type { ImportReport } from "../import/pptx/convert";
import { pptxLabels } from "../import/pptx/messages";
import { isTouchDevice, runsInTauri } from "../platform";
import { tr } from "../i18n/tr";
import { CURRENT_FORMAT_VERSION } from "../types";
import type { WeftDocument, WeftModule } from "../types";

/** What Weft can make a new module of. */
export type ImportKind = "pptx" | "h5p";

/** What an import has to say about itself, with where it came from. */
export type ImportOutcome = { kind: "pptx"; report: ImportReport } | { kind: "h5p"; report: H5pReport };

const EXTENSIONS: Record<ImportKind, string[]> = { pptx: ["pptx", "ppsx", "potx", "pptm", "ppt"], h5p: ["h5p"] };

/** The person chooses a PowerPoint or H5P file; null: none. */
export async function pickImportFile(kind: ImportKind): Promise<{ bytes: Uint8Array; name: string } | null> {
  const extensions = EXTENSIONS[kind];
  if (runsInTauri()) {
    const filter = { name: tr(kind === "h5p" ? "ui.h5p_content" : "ui.powerpoint_presentation"), extensions };
    // (A tablet knows no type of file called H5P: with a filter for it, the file could not be chosen at all.)
    const filters = kind === "h5p" && isTouchDevice() ? undefined : [filter];
    const path = await open({ title: tr(kind === "h5p" ? "ui.import_h5p" : "ui.import_powerpoint"), multiple: false, filters });
    if (!path || Array.isArray(path)) return null;
    const bytes = await readFile(path);
    // (On a tablet the picker hands the app a copy of its own: that one is not needed any more.)
    if (path.startsWith((await tempDir()).replace(/\/+$/, "") + "/")) await remove(path).catch(() => undefined);
    return { bytes, name: decodeURIComponent(path.split(/[\\/]/).pop() ?? "") };
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = extensions.map((e) => `.${e}`).join(",");
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name } : null);
    };
    input.click();
  });
}

/** A module that has no file yet; its pictures and videos are put where the editor looks for them. */
function documentOf(content: WeftModule, assets: ImportedAsset[]): WeftDocument {
  const setAsset = useAssetStore.getState().setAsset;
  for (const asset of assets) setAsset(asset.id, new Blob([asset.bytes as BlobPart], { type: asset.mimeType }));
  return { formatVersion: CURRENT_FORMAT_VERSION, content };
}

/** The chosen file as a new module, with what the import has to say about it. */
export function documentFromImport(kind: ImportKind, bytes: Uint8Array, fileName: string): { doc: WeftDocument; outcome: ImportOutcome } {
  try {
    if (kind === "h5p") {
      const { content, assets, report } = importH5p(bytes, { fileName, labels: h5pLabels() });
      return { doc: documentOf(content, assets), outcome: { kind, report } };
    }
    const { content, assets, report } = importPptx(bytes, { fileName, labels: pptxLabels() });
    return { doc: documentOf(content, assets), outcome: { kind, report } };
  } catch (error) {
    if (error instanceof H5pError) throw new Error(tr("ui.h5p_not_h5p"));
    if (error instanceof PptxError) throw new Error(tr(error.code === "old-format" ? "ui.pptx_old_format" : "ui.pptx_not_a_presentation"));
    throw error;
  }
}
