import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { importPptx, PptxError } from "../src/core/import/pptx/convert";
import { H5pError, importH5p } from "../src/core/import/h5p/convert";
import type { H5pReport } from "../src/core/import/h5p/convert";
import { h5pIssueLines, h5pLabels } from "../src/core/import/h5p/messages";
import { fetchVideos, remoteVideos } from "../src/core/import/h5p/remote";
import type { ImportReport as PresentationReport } from "../src/core/import/pptx/convert";
import { issueLines, pptxLabels, repeatedLine } from "../src/core/import/pptx/messages";
import { tr } from "../src/core/i18n/tr";
import { CURRENT_FORMAT_VERSION } from "../src/core/types";
import * as actions from "../src/core/document/actions";
import { createEmptyDocument } from "../src/core/document/createEmptyDocument";
import { ensureBuiltinVariables } from "../src/core/document/variables";
import type { Block, WeftFileJson, WeftModule } from "../src/core/types";
import { buildOutline, outlineMarkdown } from "./inspect";
import type { Outline } from "./inspect";
import { CliError, formatNotice, loadWeft, requireCurrentFormat } from "./load";
import type { LoadedWeft } from "./load";
import { runOperations } from "./ops";
import type { Operation, OperationResult, PendingAsset } from "./ops";
import { setCurrentModule } from "./storeStub";
import { exportTexts, importTexts, isKnownLocale } from "./texts";
import type { ImportReport, TextsFile } from "./texts";
import { validate } from "./validate";
import type { Finding } from "./validate";
import { writeWeft } from "./write";
import { applyLive, liveCopy } from "./live";

/**
 * What the command line tool (main.ts) and the MCP server (mcp.ts) both do - one place, so that they cannot differ.
 */

export function inspectFile(file: string, options: { page?: string } = {}): { outline: Outline; markdown: string } {
  const loaded = loadWeft(file);
  const outline = buildOutline(loaded, options);
  const notice = formatNotice(loaded.json.formatVersion);
  return { outline, markdown: (notice ? `> Hinweis: ${notice}\n\n` : "") + outlineMarkdown(outline, options.page !== undefined) };
}

export function validateFile(file: string): { findings: Finding[] } {
  return { findings: validate(loadWeft(file)) };
}

export function exportTextsOf(file: string, options: { from?: string; to: string[]; onlyMissing?: boolean }): TextsFile {
  const loaded = loadWeft(file);
  return exportTexts(loaded.content, { file: basename(file), ...options });
}

// ---- writing ------------------------------------------------------------------------------------------------------------------

/** The file a change is written to: `output` if given; else, for a file that is a working copy of this tool (name.ai.weft), that
 * file itself; else name.ai.weft next to it - the original is never the target by accident. */
export function targetFor(file: string, output: string | undefined): { target: string; inPlace: boolean } {
  if (output) return { target: output, inPlace: output === file };
  const ext = extname(file) || ".weft";
  const stem = basename(file, ext);
  if (stem.endsWith(".ai")) return { target: file, inPlace: true };
  return { target: join(dirname(file), `${stem}.ai${ext}`), inPlace: false };
}

function findingKey(f: Finding): string {
  return `${f.code}|${f.page?.id ?? ""}|${f.blockId ?? ""}|${f.message}`;
}

export interface EditOutcome {
  target: string;
  wrote: boolean;
  results: OperationResult[];
  /** Findings of the result that the file did not have before. */
  introduced: Finding[];
  /** How many findings of each severity the result has (all, not only the new ones). */
  totals: { error: number; warning: number; info: number };
  /** Why nothing was written, if it was not. */
  refused?: string;
}

/** What running `operations` on a module comes to (nothing is written yet). */
export interface EditPlan {
  content: WeftModule;
  assets: PendingAsset[];
  results: OperationResult[];
  next: LoadedWeft;
  introduced: Finding[];
  totals: { error: number; warning: number; info: number };
}

/** Runs `operations` on a copy of the module and checks the result. Throws when an operation fails. */
export function planEdit(loaded: LoadedWeft, operations: Operation[]): EditPlan {
  requireCurrentFormat(loaded, "geändert");
  const before = new Set(validate(loaded).map(findingKey));
  const content = structuredClone(loaded.content);
  const { results, assets } = runOperations(content, operations);
  // The files that come with the change are part of the archive it makes (the check looks for them there).
  const files = new Set(loaded.files);
  for (const asset of assets) files.add(`assets/${asset.id}_${asset.fileName}`);
  const next: LoadedWeft = { ...loaded, content, files, json: { ...loaded.json, content } };
  const after = validate(next);
  const introduced = after.filter((f) => !before.has(findingKey(f)));
  const totals = { error: 0, warning: 0, info: 0 };
  for (const f of after) totals[f.severity]++;
  return { content, assets, results, next, introduced, totals };
}

/** Runs `operations` on a copy of the module in `file`, checks the result and writes it (see targetFor). Nothing is written when
 * an operation fails, or when the operations introduce errors (unless `allowErrors`), or on `dryRun`. */
export function editFile(
  file: string,
  operations: Operation[],
  options: { output?: string; dryRun?: boolean; allowErrors?: boolean; force?: boolean } = {},
): EditOutcome {
  const loaded = loadWeft(file);
  const { results, assets, introduced, totals, next } = planEdit(loaded, operations);
  const { target, inPlace } = targetFor(file, options.output);
  const outcome: EditOutcome = { target, wrote: false, results, introduced, totals };
  if (options.dryRun) {
    outcome.refused = "Probelauf: nichts geschrieben.";
    return outcome;
  }
  if (introduced.some((f) => f.severity === "error") && !options.allowErrors) {
    outcome.refused = "Die Änderungen erzeugen Fehler; nichts geschrieben. Mit allow_errors/--allow-errors trotzdem schreiben.";
    return outcome;
  }
  writeWeft(file, next.json, target, options.force || inPlace, assets);
  outcome.wrote = true;
  return outcome;
}

/** The same on the module that is open in the Weft app: the changes go into the app as one step of its undo history (see live.ts). */
export async function editLive(operations: Operation[], options: { dryRun?: boolean; allowErrors?: boolean } = {}): Promise<EditOutcome & { skipped?: number }> {
  const copy = await liveCopy({ assets: false });
  try {
    const loaded = loadWeft(copy.path);
    const { results, assets, introduced, totals, content } = planEdit(loaded, operations);
    const outcome: EditOutcome & { skipped?: number } = { target: "offenes Modul in Weft", wrote: false, results, introduced, totals };
    if (options.dryRun) {
      outcome.refused = "Probelauf: nichts geändert.";
      return outcome;
    }
    if (introduced.some((f) => f.severity === "error") && !options.allowErrors) {
      outcome.refused = "Die Änderungen erzeugen Fehler; nichts geändert. Mit allow_errors/--allow-errors trotzdem ändern.";
      return outcome;
    }
    const applied = await applyLive(loaded.content, content, assets, `Änderung durch KI (${operations.length} ${operations.length === 1 ? "Operation" : "Operationen"})`);
    outcome.wrote = true;
    outcome.skipped = applied.skipped;
    return outcome;
  } finally {
    copy.cleanup();
  }
}

// ---- a new module -------------------------------------------------------------------------------------------------------------

export function createModule(options: { title?: string; languages?: string[]; aspectRatio?: string; demo?: boolean; empty?: boolean }): WeftFileJson {
  const doc = createEmptyDocument();
  const content = doc.content;
  if (!options.demo) {
    content.pages = {};
    content.sequence = {};
    content.logicBlocks = {};
    content.variables = [];
    ensureBuiltinVariables(content.variables);
    const layout = Object.values(content.layouts)[0];
    layout.blocks = {};
    if (options.empty) {
      // Nothing at all to start from: no layout, no page (add_layout and add_page make them).
      content.layouts = {};
    } else {
      setCurrentModule(content);
      try {
        // The one layout has a placeholder for the title of each page, then one empty page to begin with.
        const placeholder = actions.addBlockToLayout(layout.id, "placeholder");
        actions.updateLayoutBlock(layout.id, placeholder, {
          label: "Titel",
          position: { x: 5, y: 5, width: 90, height: 15 },
          html: "<h1>Titel der Folie</h1>",
        } as never);
        actions.addPageToSequence(-1, layout.id);
      } finally {
        setCurrentModule(null);
      }
    }
  }
  if (options.title) content.title = options.title;
  if (options.aspectRatio) content.aspectRatio = options.aspectRatio as never;
  if (options.languages && options.languages.length > 0) {
    for (const language of options.languages) {
      if (!isKnownLocale(language)) throw new CliError(`„${language}" ist kein bekannter Sprachcode (zum Beispiel de_DE, fr_FR).`);
    }
    content.languages = options.languages;
  }
  return { formatVersion: doc.formatVersion, content };
}

export function newFile(output: string, options: Parameters<typeof createModule>[0] & { force?: boolean }): { target: string } {
  const json = createModule(options);
  // A module is a weft.json in a zip - nothing else is needed (Weft makes the player on the first save).
  writeWeft("", json, output, options.force);
  return { target: output };
}

// ---- PowerPoint and H5P ---------------------------------------------------------------------------------------------------------

export interface PresentationImportOutcome {
  target: string;
  report: PresentationReport | H5pReport;
  /** The report in words, in the tool's language. */
  summary: string;
}

export interface ImportFileOptions {
  output?: string;
  force?: boolean;
  /** false: videos that an H5P file only names by their address are not fetched, only embedded from there (without time marks). */
  download?: boolean;
}

/** An .h5p file as a new module next to it (or at `output`): see core/import/h5p/. */
async function importH5pFile(file: string, bytes: Uint8Array, options: ImportFileOptions): Promise<PresentationImportOutcome> {
  const target = options.output ?? join(dirname(file), `${basename(file, extname(file))}.weft`);
  // (Said before anything is fetched, not after.)
  if (existsSync(target) && !options.force) throw new CliError(`Die Datei „${target}" gibt es schon. Anderen Namen mit -o wählen oder --force zum Überschreiben.`);
  let result: ReturnType<typeof importH5p>;
  let downloaded: string[] = [];
  try {
    const videos = options.download === false ? [] : remoteVideos(bytes);
    const fetched = await fetchVideos(videos);
    downloaded = fetched.got.map(({ url, size }) => tr("ui.h5p_downloaded", { url, mb: (size / 1024 / 1024).toFixed(1) }));
    result = importH5p(bytes, { fileName: file, labels: h5pLabels(), downloads: fetched.downloads, failedDownloads: fetched.failed.map((f) => `${f.url} (${f.reason})`) });
  } catch (error) {
    if (error instanceof H5pError) throw new CliError(tr("ui.h5p_not_h5p"));
    throw error;
  }
  writeWeft("", { formatVersion: CURRENT_FORMAT_VERSION, content: result.content }, target, options.force, result.assets);
  const { report } = result;
  const lines = h5pIssueLines(report).map((line) => `  [${line.code}] ${line.text}${line.details ? `: ${line.details}` : ""}`);
  const summary = [...downloaded, tr("ui.h5p_report_pages", { n: report.pages }), ...(lines.length > 0 ? [`${tr("ui.pptx_report_not_taken")}:`, ...lines] : [])].join("\n");
  return { target, report, summary };
}

/** A .pptx (core/import/pptx/) or .h5p file as a new module next to it (or at `output`). */
export async function importPresentationFile(file: string, options: ImportFileOptions = {}): Promise<PresentationImportOutcome> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(file));
  } catch (error) {
    throw new CliError(`Die Datei „${file}" lässt sich nicht lesen: ${(error as Error).message}`);
  }
  if (/\.h5p$/i.test(file)) return importH5pFile(file, bytes, options);
  let result: ReturnType<typeof importPptx>;
  try {
    result = importPptx(bytes, { fileName: file, labels: pptxLabels() });
  } catch (error) {
    if (error instanceof PptxError) throw new CliError(tr(error.code === "old-format" ? "ui.pptx_old_format" : "ui.pptx_not_a_presentation"));
    throw error;
  }
  const target = options.output ?? join(dirname(file), `${basename(file, extname(file))}.weft`);
  writeWeft("", { formatVersion: CURRENT_FORMAT_VERSION, content: result.content }, target, options.force, result.assets);
  const { report } = result;
  const summary = [
    tr("ui.pptx_report_slides", { n: report.slides }),
    ...(report.repeated > 0 ? [repeatedLine(report)] : []),
    ...(report.issues.length > 0 ? [`${tr("ui.pptx_report_not_taken")}:`, ...issueLines(report).map((line) => `  [${line.code}] ${line.text} - ${line.slides}`)] : []),
    ...(report.fonts.length > 0 ? [`${tr("ui.pptx_report_fonts")}: ${report.fonts.map((f) => `${f.from} → ${f.to}`).join(", ")}`] : []),
  ].join("\n");
  return { target, report, summary };
}

// ---- texts --------------------------------------------------------------------------------------------------------------------

export interface TextImportOutcome {
  report: ImportReport;
  target: string;
  wrote: boolean;
}

export function importTextsFile(
  file: string,
  texts: TextsFile,
  options: { output?: string; dryRun?: boolean; force?: boolean } = {},
): TextImportOutcome {
  const loaded = loadWeft(file);
  requireCurrentFormat(loaded, "übersetzt");
  const content = structuredClone(loaded.content);
  const report = importTexts(content, texts);
  const languages = [...new Set(texts.items.flatMap((i) => Object.keys(i.translations ?? {})))];
  // A translation does not make a working copy of "this tool" (name.ai.weft) the way an edit does: it goes to name.<language>.weft.
  const ext = extname(file) || ".weft";
  const target = options.output ?? join(dirname(file), `${basename(file, ext)}.${languages[0] ?? "texte"}${ext}`);
  const changed = report.applied > 0 || report.addedLanguages.length > 0;
  if (options.dryRun || !changed) return { report, target, wrote: false };
  content.modifiedAt = new Date().toISOString();
  writeWeft(file, { ...loaded.json, content }, target, options.force);
  return { report, target, wrote: true };
}

export type { Block, WeftModule };
