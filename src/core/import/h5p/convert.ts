import { createId } from "../../id";
import type { ModuleLicense, SequenceEntry, SequenceNodeRef, VariableDef, WeftModule } from "../../types";
import { orderedRecordBy } from "../../document/ordering";
import { sequenceKey } from "../../document/sequence";
import { syncPageTimelineEvents } from "../../document/pageTimeline";
import { ensureBuiltinVariables, SUCCESS_VARIABLE_NAME } from "../../document/variables";
import type { ImportedAsset } from "../media";
import { atoms, imageAtom, textAtoms, videoAtom } from "./atoms";
import type { Atom } from "./atoms";
import { branching } from "./branching";
import { Builder } from "./builder";
import type { H5pIssueCode } from "./builder";
import { flow } from "./flow";
import { escapeHtml, plain } from "./html";
import { ENGLISH_LABELS } from "./labels";
import type { H5pLabels } from "./labels";
import { list, nodeOf, num, obj, openPackage, str, typeName } from "./package";
import type { H5pMetadata, H5pPackage } from "./package";
import { SLIDE_ASPECT, coursePresentation } from "./slides";
import { interactiveVideo } from "./video";

/**
 * An H5P content (.h5p) as a learning module: a course presentation keeps its slides, an interactive video becomes a video with time marks, a branching
 * scenario pages with buttons, everything else pages one after the other. What is answered gives points in a variable, which the last page of the player
 * lists. Nothing of the code in the file is read or run, and no browser is needed: the app and the command line tool use the same function.
 */

export { H5pError } from "./package";
export type { H5pIssueCode } from "./builder";

export interface H5pReport {
  /** The content type ("CoursePresentation"). */
  type: string;
  pages: number;
  /** What did not come over as it was; `details` are names of content types or files. */
  issues: { code: H5pIssueCode; count: number; details: string[] }[];
}

export interface H5pResult {
  content: WeftModule;
  assets: ImportedAsset[];
  report: H5pReport;
}

export interface H5pOptions {
  fileName?: string;
  labels?: Partial<H5pLabels>;
  /** Videos the file only names by their address, fetched beforehand (see remote.ts): they become files of the module, with time marks. */
  downloads?: ReadonlyMap<string, Uint8Array>;
  /** The addresses of videos that were asked for and could not be had: the report says so. */
  failedDownloads?: string[];
}

function questionSet(b: Builder, source: H5pPackage): void {
  const params = source.main.params;
  const introduction = obj(params.introPage);
  const behind = b.asset(params.backgroundImage, "image");
  if (introduction.showIntroPage === true) {
    const title = plain(str(introduction.title)) || source.title;
    const text = (title ? `<h2>${escapeHtml(title)}</h2>` : "") + str(introduction.introduction);
    flow(b, [...imageAtom(b, { file: introduction.backgroundImage }), ...textAtoms(b, text, 2.2)]);
  }
  const all: Atom[] = [];
  for (const question of list(params.questions).map(nodeOf)) {
    if (!question) continue;
    const own = atoms(b, question);
    if (own[0]) own[0] = { ...own[0], fresh: true };
    all.push(...own);
  }
  for (const page of flow(b, all)) if (behind) page.background = { assetId: behind.id };
  if (params.randomQuestions === true || num(params.poolSize) > 0) b.issue("question-pool");
}

function book(b: Builder, source: H5pPackage): void {
  const params = source.main.params;
  if (params.showCoverPage === true) {
    const cover = obj(params.bookCover);
    const medium = nodeOf(cover.coverMedium);
    const picture = medium && typeName(medium.library) === "Image" ? imageAtom(b, medium.params) : medium ? videoAtom(b, medium.params.sources) : [];
    flow(b, [...textAtoms(b, `<h2>${escapeHtml(source.title)}</h2>`, 2.4), ...picture, ...textAtoms(b, str(cover.coverDescription), 2.2)]);
  }
  for (const entry of list(params.chapters)) {
    const chapter = nodeOf(entry) ?? nodeOf(obj(entry).chapter);
    if (!chapter) continue;
    const own = atoms(b, chapter);
    if (own[0]) own[0] = { ...own[0], fresh: true, title: plain(chapter.metadata?.title ?? "") || own[0].title };
    flow(b, own);
  }
}

/** The licence H5P names, as the one of the module. What is not told is not given away: then all rights are reserved. */
function licenseOf(metadata: H5pMetadata & { license?: string }): ModuleLicense {
  const name = str(metadata.license).trim();
  const version = str(metadata.licenseVersion).trim();
  if (name === "CC BY" && (!version || version === "4.0")) return { id: "cc-by-4.0" };
  if (name === "CC BY-SA" && (!version || version === "4.0")) return { id: "cc-by-sa-4.0" };
  if (name === "CC0 1.0" || name === "CC0" || name === "ODC PDDL") return { id: "cc0" };
  if (!name || name === "U" || name === "C") return { id: "all-rights-reserved" };
  const full = [name, version].filter(Boolean).join(" ");
  return { id: "h5p", name: full, text: full };
}

/** A last page that names authors and sources, if the file knows any. */
function credits(b: Builder, source: H5pPackage): void {
  const lines: string[] = [];
  const metadata = source.metadata;
  const authors = list(metadata.authors).map((a) => str(obj(a).name)).filter(Boolean);
  if (authors.length > 0 || metadata.source) lines.push([source.title, authors.join(", "), str(metadata.source), str(metadata.license) === "U" ? "" : str(metadata.license)].filter(Boolean).join(" · "));
  for (const [file, c] of b.credits) lines.push([str(c.title) || file, str(c.author), str(c.source), str(c.license) === "U" ? "" : [str(c.license), str(c.version)].filter(Boolean).join(" ")].filter(Boolean).join(" · "));
  if (lines.length === 0) return;
  const previous = b.pages[b.pages.length - 1];
  const html = `<h3>${escapeHtml(b.labels.credits)}</h3><ul>${lines.map((line) => `<li>${escapeHtml(plain(line))}</li>`).join("")}</ul>`;
  const [page] = flow(b, textAtoms(b, html, 1.5));
  if (page && previous?.noWeiter) {
    page.noWeiter = true;
    page.add({ kind: "button", position: { x: 66, y: 86, width: 28, height: 9 }, text: b.labels.next, action: "advance" });
  }
}

export function importH5p(bytes: Uint8Array, options: H5pOptions = {}): H5pResult {
  const source = openPackage(bytes);
  const labels = { ...ENGLISH_LABELS, ...options.labels };
  const type = typeName(source.main.library);
  const b = new Builder(source, labels, type === "CoursePresentation" ? SLIDE_ASPECT : 16 / 9, options.downloads);
  for (const url of options.failedDownloads ?? []) b.issue("video-download", url);
  const main = { ...source.main, metadata: { ...source.metadata, title: source.title } };
  b.nested = (node) => (typeName(node.library) === "InteractiveVideo" ? interactiveVideo(b, node) : coursePresentation(b, node.params));

  if (type === "CoursePresentation") coursePresentation(b, main.params);
  else if (type === "InteractiveVideo") interactiveVideo(b, main);
  else if (type === "BranchingScenario") branching(b, main.params);
  else if (type === "InteractiveBook") book(b, source);
  else if (type === "QuestionSet") questionSet(b, source);
  else flow(b, atoms(b, main));
  credits(b, source);
  if (b.pages.length === 0) b.newPage();

  const variables: VariableDef[] = [];
  ensureBuiltinVariables(variables);
  if (b.pointsVariable) {
    variables.push({ id: b.pointsVariable, name: labels.points, type: "number", initialValue: 0 });
    // A question set says how much of it has to be right to pass: that is what `success` is.
    const pass = type === "QuestionSet" ? num(source.main.params.passPercentage) : 0;
    const success = variables.find((v) => v.name === SUCCESS_VARIABLE_NAME);
    if (pass > 0 && success && b.maxPoints > 0) {
      success.type = "computed";
      success.expression = `${labels.points} >= ${Math.ceil((b.maxPoints * pass) / 100)}`;
    }
  }

  const { layoutOf, all } = b.layouts();
  const pages = b.pages.map((draft) => draft.page(layoutOf(draft)));
  pages.forEach(syncPageTimelineEvents);

  const now = new Date().toISOString();
  const fromFile = options.fileName?.split(/[\\/]/).pop()?.replace(/\.h5p$/i, "").trim();
  const content: WeftModule = {
    id: createId(),
    title: plain(source.title) || fromFile || labels.title,
    aspectRatio: type === "CoursePresentation" ? "2:1" : "16:9",
    createdAt: now,
    modifiedAt: now,
    variables,
    layouts: Object.fromEntries(all().map((l) => [l.id, l])),
    pages: Object.fromEntries(pages.map((p) => [p.id, p])),
    logicBlocks: {},
    sequence: orderedRecordBy<SequenceNodeRef>(
      pages.map((p) => ({ kind: "page", pageId: p.id })),
      sequenceKey,
    ) as Record<string, SequenceEntry>,
    assets: b.assets.map(({ id, fileName, mimeType }) => ({ id, fileName, mimeType })),
    customFonts: [],
    colorPalette: [],
    languages: [],
    keyboardNavigationEnabled: type !== "BranchingScenario",
    license: licenseOf(source.metadata),
  };

  return {
    content,
    assets: b.assets,
    report: { type, pages: pages.length, issues: [...b.issues].map(([code, { count, details }]) => ({ code, count, details: [...details] })) },
  };
}
