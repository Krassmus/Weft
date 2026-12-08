import { useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Image as TauriImage } from "@tauri-apps/api/image";
import { readImage as readOsImage, readText as readOsText } from "@tauri-apps/plugin-clipboard-manager";
import { readFile } from "@tauri-apps/plugin-fs";
import {
  addImageBlockToLayout,
  addImageBlockToPage,
  pasteBlockInto,
  pasteBlocksInto,
  pastePageAfter,
  pasteTableBlockInto,
  pasteTextBlockInto,
  removeBlock,
  removeBlocks,
  removeGroup,
  removeLayoutBlock,
  removePage,
  updateBlock,
  updateLayoutBlock,
} from "../../core/document/actions";
import type { ClipboardEntry } from "../../core/document/clipboard";
import {
  WORDLESS_COPY_TEXT,
  clipboardEntryHtml,
  clipboardEntryOfSelection,
  clipboardEntryPlainText,
  getClipboard,
  parseClipboardHtml,
  parseClipboardText,
  setClipboard,
} from "../../core/document/clipboard";
import { useDocumentStore } from "../../core/document/store";
import { clipboardGrid, tableCellAt } from "../../core/document/table";
import type { Grid } from "../../core/document/table";
import { defaultLanguageOf, effectiveLanguage } from "../../core/document/translations";
import type { BlockContainerRef, SelectionRef } from "../../core/document/store";
import { isTauri } from "../../core/io/fileIO";
import { tr } from "../../core/i18n/tr";
import { tableActions, tableNow } from "./blocks/tableActions";
import { useTableCell } from "./blocks/tableCellStore";

function isEditableTarget(el: Element | null): boolean {
  if (!el) return false;
  if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  return (el as HTMLElement).isContentEditable;
}

/** Which page a "paste page" should land next to, given what's currently selected. */
function resolveCurrentPageId(selection: SelectionRef | null): string | null {
  if (selection?.type === "page") return selection.pageId;
  if ((selection?.type === "block" || selection?.type === "blocks") && selection.container.kind === "page") return selection.container.pageId;
  if (selection?.type === "group") return selection.pageId;
  return null;
}

/** Which page/layout a "paste block/image/text" should land in, given what's currently selected. */
function resolveBlockTarget(selection: SelectionRef | null): BlockContainerRef | null {
  if (selection?.type === "page") return { kind: "page", pageId: selection.pageId };
  if (selection?.type === "layout") return { kind: "layout", layoutId: selection.layoutId };
  if (selection?.type === "block" || selection?.type === "blocks") return selection.container;
  if (selection?.type === "group") return { kind: "page", pageId: selection.pageId };
  return null;
}

// Starting footprint for a pasted image, centered on the slide - there's no cursor position to
// center on the way a drag-drop has (see Canvas.tsx's own dropPosition). addImageBlockToPage/
// addImageBlockToLayout immediately reshape it to the image's own aspect ratio (see fitToAspect
// in document/actions.ts), so only the starting area matters. Same numbers as Canvas.tsx's
// DROP_MEDIA_WIDTH/HEIGHT so a pasted image starts at the same size a dropped one does.
const PASTE_MEDIA_WIDTH = 40;
const PASTE_MEDIA_HEIGHT = 30;
// Several files copied from Finder at once (see pasteClipboardFiles) cascade each further one a
// bit, same idea as offsetPosition's own paste-a-block nudge in document/actions.ts, so they
// don't land in one exact pile.
const PASTE_CASCADE_PERCENT = 4;

function centeredPastePosition(cascadeIndex = 0) {
  const offset = cascadeIndex * PASTE_CASCADE_PERCENT;
  return {
    x: 50 - PASTE_MEDIA_WIDTH / 2 + offset,
    y: 50 - PASTE_MEDIA_HEIGHT / 2 + offset,
    width: PASTE_MEDIA_WIDTH,
    height: PASTE_MEDIA_HEIGHT,
  };
}

// Extensions read_clipboard_file_paths' results are checked against - anything else on the
// clipboard's file list (a .pdf, a folder, ...) is left for the next paste strategy to handle
// instead of being force-fit into an image block.
const IMAGE_FILE_EXTENSIONS: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  heic: "image/heic",
  heif: "image/heif",
};

function imageMimeTypeForPath(path: string): string | null {
  const ext = path.split(".").pop()?.toLowerCase();
  return (ext && IMAGE_FILE_EXTENSIONS[ext]) || null;
}

function fileNameFromPath(path: string): string {
  return path.split(/[\\/]/).pop() || "bild";
}

function escapeHtml(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

/** Wraps plain clipboard text as one <p> per line, HTML-escaped - deliberately never the
 * clipboard's own text/html representation (a webpage's or email's markup, its own inline styles
 * and all), which pasteFromClipboard doesn't even look at. Unlike pasting into an existing text
 * block's own content on-canvas - a real contentEditable paste, sanitized by the browser's own
 * paste pipeline before it ever reaches this app's code - this path would otherwise assign
 * arbitrary external markup straight into a new block's `html` and render it completely
 * unsanitized (every block's `html` is trusted, unescaped content everywhere else in this
 * codebase - see BlockView.tsx/player.runtime.js's own `innerHTML = block.html`), so only the
 * safe plain-text form is ever used to build one here. */
function textToParagraphs(text: string): string {
  const lines = text.split(/\r\n|\r|\n/).filter((line) => line.length > 0);
  return (lines.length > 0 ? lines : [text]).map((line) => `<p>${escapeHtml(line)}</p>`).join("");
}

function pasteEntry(entry: ClipboardEntry, selection: SelectionRef | null): void {
  const { select } = useDocumentStore.getState();
  if (entry.kind === "page") {
    const afterPageId = resolveCurrentPageId(selection);
    if (!afterPageId) return;
    const newPageId = pastePageAfter(afterPageId, entry.page);
    if (newPageId) select({ type: "page", pageId: newPageId });
  } else if (entry.kind === "blocks") {
    const target = resolveBlockTarget(selection);
    if (!target) return;
    const { blockIds, groupIds } = pasteBlocksInto(target, entry.blocks, entry.groups);
    // What was pasted is what is selected: the group when the copy was one group, else the blocks together.
    if (blockIds.length === 0) return;
    if (target.kind === "page" && groupIds.length === 1 && blockIds.length === entry.blocks.length && entry.groups[0].blockIds.length === entry.blocks.length) {
      select({ type: "group", pageId: target.pageId, groupId: groupIds[0] });
    } else if (blockIds.length > 1) select({ type: "blocks", container: target, blockIds });
    else select({ type: "block", container: target, blockId: blockIds[0] });
  } else {
    const target = resolveBlockTarget(selection);
    if (!target) return;
    const newBlockId = pasteBlockInto(target, entry.block);
    if (newBlockId) select({ type: "block", container: target, blockId: newBlockId });
  }
}

async function pasteImageBlob(
  blob: Blob,
  selection: SelectionRef | null,
  fileName = tr("ui.pasted_image_png"),
  cascadeIndex = 0,
): Promise<void> {
  const target = resolveBlockTarget(selection);
  if (!target) return;
  const { select } = useDocumentStore.getState();
  const file = new File([blob], fileName, { type: blob.type || "image/png" });
  const position = centeredPastePosition(cascadeIndex);
  const blockId =
    target.kind === "page"
      ? await addImageBlockToPage(target.pageId, file, position)
      : await addImageBlockToLayout(target.layoutId, file, position);
  select({ type: "block", container: target, blockId });
}

/**
 * Cmd+C on one or more files in Finder puts a *file reference* on the OS pasteboard, not pixel
 * data - tauri-plugin-clipboard-manager's readImage() (see pasteFromClipboard) still "succeeds"
 * against that, but with the generic per-extension icon macOS synthesizes as a fallback "image"
 * representation, never the actual photo (confirmed against the real app - that's what showed up
 * as a plain "jpg" placeholder box instead of the picture that was copied). read_clipboard_file_
 * paths (src-tauri/src/lib.rs) reads the real path list off the pasteboard instead, via arboard's
 * own file_list() support - which the clipboard-manager plugin's own JS API doesn't expose at
 * all - so the actual file can be loaded from disk with its original bytes/format intact, exactly
 * like picking it via the file input already does. Silently does nothing (false) when the
 * clipboard holds no file reference, or none of the files it does hold look like an image by
 * extension - the caller falls through to the next paste strategy exactly the same either way.
 */
async function pasteClipboardFiles(selection: SelectionRef | null): Promise<boolean> {
  const paths = await invoke<string[]>("read_clipboard_file_paths");
  const imagePaths = paths.filter((path) => imageMimeTypeForPath(path));
  if (imagePaths.length === 0) return false;
  for (let i = 0; i < imagePaths.length; i++) {
    const path = imagePaths[i];
    const mimeType = imageMimeTypeForPath(path);
    if (!mimeType) continue;
    const bytes = await readFile(path);
    const blob = new Blob([bytes as BlobPart], { type: mimeType });
    await pasteImageBlob(blob, selection, fileNameFromPath(path), i);
  }
  return true;
}

function pasteOsText(text: string, selection: SelectionRef | null): void {
  const target = resolveBlockTarget(selection);
  if (!target) return;
  const { select } = useDocumentStore.getState();
  const blockId = pasteTextBlockInto(target, textToParagraphs(text));
  select({ type: "block", container: target, blockId });
}

/** Cells from a spreadsheet: into the table that is selected, from the cell clicked last (else its first one) - or a new table on the slide. */
function pasteGrid(grid: Grid, selection: SelectionRef | null): void {
  const target = resolveBlockTarget(selection);
  if (!target) return;
  const { select, doc, editingLanguage } = useDocumentStore.getState();
  const table = selection?.type === "block" ? tableNow(selection.blockId) : null;
  if (table) {
    const cell = useTableCell.getState();
    const row = cell.blockId === table.id ? table.rows.findIndex((r) => r.id === cell.rowId) : -1;
    const column = cell.blockId === table.id ? table.columns.findIndex((c) => c.id === cell.columnId) : -1;
    // (A cell covered by a merged one is that one's.)
    const at = row >= 0 && column >= 0 ? tableCellAt(table, row, column) : null;
    const { languages } = doc.content;
    tableActions(table.id, (patch) => {
      if (target.kind === "page") updateBlock(target.pageId, table.id, patch);
      else updateLayoutBlock(target.layoutId, table.id, patch as never);
    }).paste(
      at ? table.rows.findIndex((r) => r.id === at.row) : 0,
      at ? table.columns.findIndex((c) => c.id === at.column) : 0,
      grid,
      effectiveLanguage(languages, editingLanguage),
      defaultLanguageOf(languages),
    );
    return;
  }
  select({ type: "block", container: target, blockId: pasteTableBlockInto(target, grid) });
}

/**
 * The desktop app's own look at a table on the clipboard, before the image: a spreadsheet puts a picture of the cells there as well. Cells are text
 * with tabs between them; the HTML next to it (merged cells, bold words) is read when the webview gives it.
 */
async function pasteClipboardTable(selection: SelectionRef | null): Promise<boolean> {
  let text: string;
  try {
    text = await readOsText();
  } catch {
    return false;
  }
  // (A picture alone has no text; what Weft itself copied is handled by the general way below.)
  if (!text || parseClipboardText(text)) return false;
  let html = "";
  try {
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes("text/html")) html = await (await item.getType("text/html")).text();
    }
  } catch {
    // (Without the HTML the text has what is needed.)
  }
  // (What Weft itself copied is handled by the general way below.)
  if (html && parseClipboardHtml(html)) return false;
  const grid = clipboardGrid(html, text);
  if (!grid) return false;
  pasteGrid(grid, selection);
  return true;
}

/** Re-encodes a clipboard-manager Image (raw RGBA pixels, see readImage below) as a PNG Blob via
 * an offscreen canvas - addImageBlockToPage/addImageBlockToLayout (see pasteImageBlob) expect a
 * regular image File, the same thing a picked or dropped file already is, not the plugin's own
 * Rust-backed Image handle. */
async function tauriImageToPngBlob(image: TauriImage): Promise<Blob> {
  const { width, height } = await image.size();
  const rgba = await image.rgba();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D-Canvas-Kontext nicht verfügbar");
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("canvas.toBlob lieferte null"))), "image/png");
  });
}

/**
 * Reads the real OS clipboard first - a Weft page/block this window or a *different* Weft
 * window/launch copied (see WEFT_CLIPBOARD_MARKER in clipboard.ts), an image copied from any
 * other app (Keynote, Preview, a browser, Finder, ...), or plain text - and only falls back to
 * the in-app clipboard (see clipboard.ts) when the OS read itself fails outright (unsupported or
 * denied), never merely because the OS clipboard happens to hold something that isn't Weft's own
 * data. That distinction matters: whatever's actually on the OS clipboard is, by construction,
 * the single most recently copied thing from *any* source (an external copy always overwrites
 * what a prior Weft copy wrote there, exactly like copying in any two ordinary applications
 * does), so treating the in-app clipboard as equally authoritative whenever it's merely
 * non-empty would let a stale Weft copy silently win over something genuinely copied more
 * recently outside the app.
 *
 * An image is checked first, via Tauri's own clipboard-manager plugin and read_clipboard_file_
 * paths command rather than the web Clipboard API below - confirmed against the real desktop app
 * (not just a platform-support guess): navigator.clipboard.read() reliably returns plain text
 * inside this app's WKWebView, but never exposes an image/* item at all for an image copied in
 * Keynote or a file copied in Finder, even though both plainly put image data on the real
 * pasteboard. Within that Tauri-only step, a file reference (pasteClipboardFiles - a Finder file
 * copy) is tried before raw pixel data (readImage - an in-app "Copy" of an image object, e.g. in
 * Keynote, or a screenshot): readImage() "succeeds" against a Finder file copy too, but only with
 * the generic per-extension icon macOS synthesizes as a fallback "image" representation for it,
 * never the actual photo - see pasteClipboardFiles' own doc comment. Neither finding anything
 * falls through to the marker/OS-text handling below exactly like it would if this whole step
 * weren't here first.
 */
async function pasteFromClipboard(): Promise<void> {
  const { selection } = useDocumentStore.getState();

  if (isTauri()) {
    if (await pasteClipboardFiles(selection)) return;
    if (await pasteClipboardTable(selection)) return;
    try {
      await pasteImageBlob(await tauriImageToPngBlob(await readOsImage()), selection);
      return;
    } catch {
      // No image on the clipboard right now - fall through to the marker/OS-image/text handling
      // below, same as any other path that found nothing to paste.
    }
  }

  try {
    const items = await navigator.clipboard.read();
    let fallbackText: string | null = null;
    for (const item of items) {
      let html = "";
      // What Weft itself copied: its structure, hidden in the HTML next to the text others get (see clipboardEntryHtml).
      if (item.types.includes("text/html")) {
        html = await (await item.getType("text/html")).text();
        const entry = parseClipboardHtml(html);
        if (entry) {
          pasteEntry(entry, selection);
          return;
        }
      }
      if (item.types.includes("text/plain")) {
        const text = await (await item.getType("text/plain")).text();
        const entry = parseClipboardText(text);
        if (entry) {
          pasteEntry(entry, selection);
          return;
        }
        if (fallbackText === null) fallbackText = text;
        // Cells of a spreadsheet - before the picture of them that comes along.
        const grid = clipboardGrid(html, text);
        if (grid) {
          pasteGrid(grid, selection);
          return;
        }
      }
      const imageType = item.types.find((t) => t.startsWith("image/"));
      if (imageType) {
        await pasteImageBlob(await item.getType(imageType), selection);
        return;
      }
    }
    // A copy without words (a shape) leaves just WORDLESS_COPY_TEXT in the clipboard when the webview cleaned the structure out of the HTML:
    // then it is Weft's own last copy that is meant, if there is one.
    if (fallbackText === WORDLESS_COPY_TEXT && getClipboard()) {
      pasteEntry(getClipboard() as ClipboardEntry, selection);
      return;
    }
    if (fallbackText !== null && fallbackText.trim()) pasteOsText(fallbackText, selection);
  } catch {
    // navigator.clipboard.read() unsupported or denied here (some webviews only implement
    // readText, or the page/window isn't focused) - the best available fallback without real OS
    // access is the in-app clipboard, exactly how this worked before OS integration existed.
    const clip = getClipboard();
    if (clip) pasteEntry(clip, selection);
  }
}

/** Whether some text of the page is marked (selected) - not just a caret. */
function hasMarkedText(): boolean {
  const marked = window.getSelection();
  return !!marked && !marked.isCollapsed && marked.toString().trim() !== "";
}

/** Puts a copy on the OS clipboard as its text, plain and as HTML, with Weft's own structure hidden in the HTML (see clipboardEntryHtml). Where
 * the clipboard takes no HTML, just the text goes there - a paste into Weft then finds the in-app clipboard (see getClipboard). */
function writeOsClipboard(entry: ClipboardEntry): void {
  const clipboard = navigator.clipboard;
  if (!clipboard) return;
  const text = clipboardEntryPlainText(entry) || WORDLESS_COPY_TEXT;
  const plainOnly = () => void clipboard.writeText(text).catch(() => {});
  if (typeof ClipboardItem === "undefined" || !clipboard.write) {
    plainOnly();
    return;
  }
  const item = new ClipboardItem({
    "text/plain": new Blob([text], { type: "text/plain" }),
    "text/html": new Blob([clipboardEntryHtml(entry)], { type: "text/html" }),
  });
  clipboard.write([item]).catch(plainOnly);
}

/**
 * Cmd/Ctrl+C copies the selected page or block into both the in-app clipboard (see
 * core/document/clipboard.ts) and, best-effort, the real OS clipboard as tagged text (see
 * WEFT_CLIPBOARD_MARKER) - so Cmd/Ctrl+V can paste it back not just in this same session, but
 * from a different Weft window, or after relaunching the app. Cmd/Ctrl+X does the same but also
 * removes the original (like Delete, see useDeleteSelection.ts, plus clearing the now-stale
 * selection). Cmd/Ctrl+V pastes right next to whatever is currently selected - see
 * pasteFromClipboard for the full priority order between a Weft page/block, an image, and plain
 * text, all copied from anywhere on the system, not just from within Weft.
 *
 * A plain window keydown listener rather than React's synthetic events, since the shortcut has
 * to fire no matter which part of the editor last had focus - but it backs off whenever focus is
 * in a text input/textarea/contenteditable, so normal text copy/cut/paste there keeps working
 * untouched (including pasting rich text into an existing text/quiz block, which goes through the
 * browser's own native, already-sanitizing contentEditable paste, never through this hook at
 * all).
 */
export function useCopyPaste(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;

    function onKeyDown(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.shiftKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key !== "c" && key !== "v" && key !== "x") return;
      if (isEditableTarget(document.activeElement)) return;
      // Text the author has marked - in the side panel, in a hint, anywhere - is what Cmd/Ctrl+C copies then: the browser's own copy
      // (the selected element or page is only copied when no text is marked).
      if (key === "c" && hasMarkedText()) return;

      const { doc, selection, select } = useDocumentStore.getState();
      const content = doc.content;

      if (key === "c" || key === "x") {
        const entry = clipboardEntryOfSelection(content, selection);
        if (!entry) return;

        setClipboard(entry);
        // Best-effort: a failed/denied OS write still leaves the in-app clipboard above working
        // for the rest of this session, exactly like before OS integration existed.
        writeOsClipboard(entry);

        if (key === "x") {
          if (selection?.type === "page") removePage(selection.pageId);
          else if (selection?.type === "group") removeGroup(selection.pageId, selection.groupId);
          else if (selection?.type === "blocks") removeBlocks(selection.container, selection.blockIds);
          else if (selection?.type === "block") {
            if (selection.container.kind === "page") removeBlock(selection.container.pageId, selection.blockId);
            else removeLayoutBlock(selection.container.layoutId, selection.blockId);
          }
          select(null);
        }
        e.preventDefault();
        return;
      }

      // "v" - isEditableTarget already ruled out a native paste being interrupted here.
      e.preventDefault();
      void pasteFromClipboard();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
