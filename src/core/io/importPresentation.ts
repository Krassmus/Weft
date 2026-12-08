import { open } from "@tauri-apps/plugin-dialog";
import { tempDir } from "@tauri-apps/api/path";
import { readFile, remove } from "@tauri-apps/plugin-fs";
import { useAssetStore } from "../assets/assetStore";
import { importPptx, PptxError } from "../import/pptx/convert";
import type { ImportReport } from "../import/pptx/convert";
import { pptxLabels } from "../import/pptx/messages";
import { runsInTauri } from "../platform";
import { tr } from "../i18n/tr";
import { CURRENT_FORMAT_VERSION } from "../types";
import type { WeftDocument } from "../types";

const EXTENSIONS = ["pptx", "ppsx", "potx", "pptm"];

/** The person chooses a PowerPoint file; null: none. */
export async function pickPresentationFile(): Promise<{ bytes: Uint8Array; name: string } | null> {
  if (runsInTauri()) {
    const path = await open({ title: tr("ui.import_powerpoint"), multiple: false, filters: [{ name: tr("ui.powerpoint_presentation"), extensions: [...EXTENSIONS, "ppt"] }] });
    if (!path || Array.isArray(path)) return null;
    const bytes = await readFile(path);
    // (On a tablet the picker hands the app a copy of its own: that one is not needed any more.)
    if (path.startsWith((await tempDir()).replace(/\/+$/, "") + "/")) await remove(path).catch(() => undefined);
    return { bytes, name: decodeURIComponent(path.split(/[\\/]/).pop() ?? "") };
  }
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = [...EXTENSIONS, "ppt"].map((e) => `.${e}`).join(",");
    input.onchange = async () => {
      const file = input.files?.[0];
      resolve(file ? { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name } : null);
    };
    input.click();
  });
}

/** The presentation as a module that has no file yet; its pictures and videos are put where the editor looks for them. */
export function documentFromPresentation(bytes: Uint8Array, fileName: string): { doc: WeftDocument; report: ImportReport } {
  try {
    const { content, assets, report } = importPptx(bytes, { fileName, labels: pptxLabels() });
    const setAsset = useAssetStore.getState().setAsset;
    for (const asset of assets) setAsset(asset.id, new Blob([asset.bytes as BlobPart], { type: asset.mimeType }));
    return { doc: { formatVersion: CURRENT_FORMAT_VERSION, content }, report };
  } catch (error) {
    if (error instanceof PptxError) throw new Error(tr(error.code === "old-format" ? "ui.pptx_old_format" : "ui.pptx_not_a_presentation"));
    throw error;
  }
}
