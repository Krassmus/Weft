import { createId } from "../id";
import { aspectRatioNumeric } from "../aspectRatio";
import { useAssetStore } from "../assets/assetStore";
import { isVideoConversionAvailable, soundDroppedOf, transcodeToH264 } from "../io/videoTranscode";
import { isNotEverywherePlayable, sniffVideoCodec } from "../io/videoCodec";
import type {
  ActionEffect,
  ActionEffectType,
  AspectRatio,
  Block,
  BlockEffect,
  BlockGroup,
  BlockPosition,
  Branch,
  CustomFont,
  Layout,
  NewBlock,
  NewStaticBlock,
  Page,
  StaticBlock,
  TimelineEdgeKind,
  PageTrigger,
  Transition,
  TransitionType,
  UUID,
  VariableCondition,
  VariableDef,
  InteractiveStyle,
  VariableType,
  WeftModule,
  ModuleLicense,
} from "../types";
import { isMediaBlock } from "../types";
import { insertOrdered, moveOrdered, moveOrderedRun, orderedIdRecord, orderedKeys, orderedValues } from "./ordering";
import { findChain, reorderedLinks } from "../eventGraph/chains";
import { assignPatch, plain, reconcileById, removeWhere } from "./plain";
import { tableOfGrid } from "./table";
import type { Grid } from "./table";
import { applyPlaceholderStyle, plainParagraphs } from "./placeholders";
import { isBuiltInLicense } from "../license/licenses";
import { branchPageIds, sequenceOf } from "./sequence";
import { planSlideMove } from "./slideMoves";
import { imageToPng, LOGO_FILE } from "../io/coverImage";
import type { SlideMove, SlideMoveKind } from "./slideMoves";
import { DEFAULT_TRANSITION_DURATION_MS } from "./transitions";
import { defaultLanguageOf, imageAssetPatch, rotateDefaultLanguage } from "./translations";
import { defaultInitialValue, isBooleanVariable } from "./variables";
import { defaultActionEffect, defaultEntranceEffect, defaultExitEffect } from "./blockEffects";
import {
  blockEffectNodeId,
  conditionNodeId,
  canTriggerFrom,
  createDefaultPageTimeline,
  appendToWeiterChain,
  placeActionEffect,
  ensureButtonTrigger,
  ensureEffectTriggers,
  groupEffectNodeId,
  ensureListItemTriggers,
  isListPerItem,
  isChainOrderAllowed,
  spliceOutOfTriggers,
  isEndNodeId,
  quizEndNodeId,
  quizSubmitNodeId,
  setDisappearsOnResume,
  SHOWN_BY_TIME_MARK_EFFECT,
  isMadeByTimeMark,
  setTriggerEdge,
  syncPageTimelineEvents,
  videoResumeNodeId,
  videoStartNodeId,
  videoStopNodeId,
} from "./pageTimeline";
import type { BlockContainerRef } from "./store";
import { useDocumentStore } from "./store";
import { filesAsAssets } from "./filesActions";
import { tr } from "../i18n/tr";
import { actionEffectTypesOf, descriptorOf, isLayoutOnlyKind, isPageOnlyKind, isReorderableEventId, isTaskBlock } from "../blocks/registry";

function edit(label: string, recipe: (draft: WeftModule) => void) {
  useDocumentStore.getState().edit(label, recipe);
}

function emptyPage(layoutId: string | null): Page {
  return {
    id: createId(),
    layoutId,
    blocks: {},
    groups: [],
    timeline: createDefaultPageTimeline(),
  };
}

/** A jump page (see PageJump): no blocks, never shown - what it does is in `jump`. */
function emptyJumpPage(): Page {
  return { ...emptyPage(null), jump: { targets: [], defaultPageId: null } };
}

// ---- Module settings -------------------------------------------------

export function setModuleTitle(title: string) {
  edit("Titel ändern", (m) => {
    m.title = title;
  });
}

/** Marks the module as a template (WeftModule.template) or takes the mark off. */
export function setTemplate(template: boolean) {
  edit("Vorlage ändern", (m) => {
    if (template) m.template = true;
    else delete m.template;
  });
}

/** The licence the module is passed on under (see ModuleLicense): a built-in one by its id, one of the author's own with its name and text. */
export function setModuleLicense(license: ModuleLicense) {
  edit("Lizenz ändern", (m) => {
    // (Only what belongs to the kind: a built-in licence is its id alone.)
    m.license = plain(isBuiltInLicense(license.id) ? { id: license.id } : { id: license.id, name: license.name ?? "", text: license.text ?? "" });
  });
}

/** The cover picture of the module (see WeftModule.coverAssetId): any picture, kept as a PNG. */
export async function setCoverImage(file: File): Promise<void> {
  const png = await imageToPng(file);
  const assetId = createId();
  useAssetStore.getState().setAsset(assetId, png);
  edit("Titelbild setzen", (m) => {
    m.assets.push({ id: assetId, fileName: LOGO_FILE, mimeType: "image/png" });
    m.coverAssetId = assetId;
  });
}

/** Takes the cover picture away: the module then has a picture of its first slide. */
export function clearCoverImage() {
  edit("Titelbild entfernen", (m) => {
    delete m.coverAssetId;
  });
}

export function setAspectRatio(aspectRatio: AspectRatio) {
  edit("Seitenverhältnis ändern", (m) => {
    m.aspectRatio = aspectRatio;
  });
}

/**
 * Sets the languages the module is offered in (ordered - the first is the default). Changing which
 * language is first also swaps every block's own wording to the new default's (see
 * rotateDefaultLanguage), so what the blocks' plain fields hold is always the default language's
 * text. One undo step, however many blocks that touches.
 */
export function setLanguages(languages: string[]) {
  edit("Sprachen ändern", (m) => {
    const oldDefault = defaultLanguageOf(m.languages);
    const newDefault = defaultLanguageOf(languages);
    if (oldDefault && newDefault && oldDefault !== newDefault) rotateDefaultLanguage(m, oldDefault, newDefault);
    m.languages = languages;
  });
}

/** Whether the slides are light or dark (WeftModule.brightness). */
export function setBrightness(brightness: "light" | "dark") {
  edit("Helligkeitsmodus ändern", (m) => {
    m.brightness = brightness;
  });
}

/** The accent colour of the standard elements (WeftModule.accentColor); null: none (the look from before there was one). */
export function setAccentColor(color: string | null) {
  edit("Akzentfarbe ändern", (m) => {
    if (color === null) delete m.accentColor;
    else m.accentColor = color;
  });
}

/** How buttons and quiz answers look (WeftModule.interactiveStyle). */
export function setInteractiveStyle(style: InteractiveStyle) {
  edit("Stil interaktiver Elemente ändern", (m) => {
    m.interactiveStyle = style;
  });
}

export function setKeyboardNavigationEnabled(enabled: boolean) {
  edit("Tastatur-Navigation umschalten", (m) => {
    m.keyboardNavigationEnabled = enabled;
  });
}

// ---- Variables ---------------------------------------------------------

export function addVariable(name: string, type: VariableType) {
  const variable: VariableDef = { id: createId(), name, type, initialValue: defaultInitialValue(type) };
  if (type === "computed") variable.expression = "";
  edit("Variable hinzufügen", (m) => {
    m.variables.push(variable);
  });
  return variable.id;
}

export function updateVariable(id: string, patch: Partial<Omit<VariableDef, "id" | "fixed">>) {
  edit("Variable bearbeiten", (m) => {
    const variable = m.variables.find((v) => v.id === id);
    if (!variable) return;
    // The built-in variable keeps its name, and its type can only go between Ja/Nein and Berechnet.
    const allowed = variable.fixed
      ? { expression: patch.expression, type: patch.type === "boolean" || patch.type === "computed" ? patch.type : undefined }
      : patch;
    for (const [key, value] of Object.entries(allowed)) if (value !== undefined) Object.assign(variable, { [key]: plain(value) });
    if (patch.type !== undefined && patch.type === variable.type) {
      // A new type starts from that type's own empty value, and only a computed variable has a
      // formula.
      variable.initialValue = defaultInitialValue(patch.type);
      if (patch.type === "computed") variable.expression ??= "";
      else delete variable.expression;
    }
  });
}

export function removeVariable(id: string) {
  edit("Variable entfernen", (m) => {
    removeWhere(m.variables, (v) => v.id === id && !v.fixed);
  });
}

// ---- Sequence: pages & logic blocks -------------------------------------

export function addPageToSequence(afterIndex: number, layoutId: string | null) {
  const page = emptyPage(layoutId);
  edit("Folie hinzufügen", (m) => {
    m.pages[page.id] = page;
    insertOrdered(m.sequence, page.id, { kind: "page", pageId: page.id }, afterIndex + 1);
  });
  return page.id;
}

export function addJumpToSequence(afterIndex: number) {
  const page = emptyJumpPage();
  edit("Sprungfolie hinzufügen", (m) => {
    m.pages[page.id] = page;
    insertOrdered(m.sequence, page.id, { kind: "page", pageId: page.id }, afterIndex + 1);
  });
  return page.id;
}

export function addLogicBlockToSequence(afterIndex: number, layoutId: string | null) {
  const branchPage = emptyPage(layoutId);
  const branch: Branch = { id: createId(), label: tr("ui.branch_1"), condition: null, pages: orderedIdRecord([branchPage.id]) };
  const logicBlockId = createId();
  edit("Verzweigung hinzufügen", (m) => {
    m.pages[branchPage.id] = branchPage;
    m.logicBlocks[logicBlockId] = { id: logicBlockId, name: tr("ui.branching"), branches: [branch] };
    insertOrdered(m.sequence, logicBlockId, { kind: "logic", logicBlockId }, afterIndex + 1);
  });
  return logicBlockId;
}

export function moveSequenceNode(from: number, to: number) {
  if (from === to) return;
  edit("Reihenfolge ändern", (m) => {
    const id = orderedKeys(m.sequence)[from];
    if (id !== undefined) moveOrdered(m.sequence, id, to);
  });
}

export function removeSequenceNodeAt(index: number) {
  edit("Element entfernen", (m) => {
    const id = orderedKeys(m.sequence)[index];
    if (id !== undefined) delete m.sequence[id];
  });
}

export function removeLogicBlock(logicBlockId: string) {
  edit("Verzweigung löschen", (m) => {
    delete m.sequence[logicBlockId];
  });
}

/** Removes a page wherever it lives - the main sequence or a branch - without the caller having
 * to know which (unlike removeSequenceNodeAt/removePageFromBranch, used by the Sidebar's own
 * context menus, which already have that location at hand from the row they're rendering). Used
 * by the Delete/Backspace shortcut, where the selection only carries a page id. */
export function removePage(pageId: string) {
  edit("Folie löschen", (m) => {
    const location = locatePage(m, pageId);
    if (!location) return;
    if (location.kind === "top") {
      delete m.sequence[pageId];
    } else {
      const branch = m.logicBlocks[location.logicBlockId]?.branches.find((b) => b.id === location.branchId);
      if (branch) delete branch.pages[pageId];
    }
  });
}

export function setPageLayout(pageId: string, layoutId: string | null) {
  edit("Layout zuweisen", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    page.layoutId = layoutId;
    // The texts the page had for placeholders of the layout it had are texts of their own now (they stay where they were),
    // unless the new layout happens to be the one they belong to.
    const placeholders = layoutId ? m.layouts[layoutId]?.blocks : undefined;
    for (const block of Object.values(page.blocks)) {
      if (block.kind === "text" && block.placeholderOf && placeholders?.[block.placeholderOf]?.kind !== "placeholder") {
        delete block.placeholderOf;
      }
    }
  });
}

/**
 * The text a page has for placeholder `placeholderId` of its layout: a text block that stands where the placeholder stands and
 * starts out formatted like it (empty - ready to be typed into). Returns the block's id (the existing one, if there is one).
 */
export function createPlaceholderText(pageId: string, placeholderId: string): string | null {
  let result: string | null = null;
  edit("Platzhalter-Text anlegen", (m) => {
    const page = m.pages[pageId];
    const placeholder = page?.layoutId ? m.layouts[page.layoutId]?.blocks[placeholderId] : undefined;
    if (!page || !placeholder || placeholder.kind !== "placeholder") return;
    const existing = Object.values(page.blocks).find((b) => b.kind === "text" && b.placeholderOf === placeholderId);
    if (existing) {
      result = existing.id;
      return;
    }
    const block = defaultBlockFor("text") as NewBlock & { kind: "text" };
    block.position = { ...placeholder.position };
    block.html = applyPlaceholderStyle(placeholder.html, [""]);
    block.placeholderOf = placeholderId;
    insertOrdered(page.blocks, block.id, block);
    syncPageTimelineEvents(page);
    result = block.id;
  });
  return result;
}

/** The formatting of placeholder `placeholderId` of a layout on the texts of every page that uses the layout (the words stay). */
export function applyPlaceholderFormattingToPages(layoutId: string, placeholderId: string) {
  edit("Formatierung auf alle Folien anwenden", (m) => {
    const placeholder = m.layouts[layoutId]?.blocks[placeholderId];
    if (!placeholder || placeholder.kind !== "placeholder") return;
    for (const text of textsOfPlaceholder(m, layoutId, placeholderId)) {
      if (text.kind !== "text") continue;
      text.html = applyPlaceholderStyle(placeholder.html, plainParagraphs(text.html));
      for (const translation of Object.values(text.translations ?? {})) {
        if (translation.html !== undefined) translation.html = applyPlaceholderStyle(placeholder.html, plainParagraphs(translation.html));
      }
    }
  });
}

/** Brings back the formatting of the placeholder on the text a page has for it: the words stay, everything else is the sample's. */
export function resetPlaceholderFormatting(pageId: string, blockId: string) {
  edit("Formatierung zurücksetzen", (m) => {
    const page = m.pages[pageId];
    const block = page?.blocks[blockId];
    if (!page || !block || block.kind !== "text" || !block.placeholderOf || !page.layoutId) return;
    const placeholder = m.layouts[page.layoutId]?.blocks[block.placeholderOf];
    if (!placeholder || placeholder.kind !== "placeholder") return;
    block.html = applyPlaceholderStyle(placeholder.html, plainParagraphs(block.html));
    for (const translation of Object.values(block.translations ?? {})) {
      if (translation.html !== undefined) translation.html = applyPlaceholderStyle(placeholder.html, plainParagraphs(translation.html));
    }
  });
}

/** The transition of a "Nächste Folie" event (`endId`: "end", or a quiz outcome's own) of a page. */
function endTransitionOf(m: WeftModule, pageId: string, endId: string): Transition | undefined {
  return m.pages[pageId]?.timeline.ends[endId]?.transition;
}

export function setEndTransitionType(pageId: string, endId: string, type: TransitionType) {
  edit("Übergang ändern", (m) => {
    const transition = endTransitionOf(m, pageId, endId);
    if (!transition) return;
    // A new type starts at its own natural length - unless the duration had been changed by hand
    // (anything other than the previous type's default), which is kept.
    const untouched = transition.durationMs === DEFAULT_TRANSITION_DURATION_MS[transition.type];
    transition.type = type;
    if (untouched) transition.durationMs = DEFAULT_TRANSITION_DURATION_MS[type];
  });
}

/** Direction / content-only / hard edge / iris center - the options that only some transition types
 * have (see Transition in core/types.ts). */
export function updateEndTransition(pageId: string, endId: string, patch: Partial<Omit<Transition, "type" | "durationMs">>) {
  edit("Übergang ändern", (m) => {
    const transition = endTransitionOf(m, pageId, endId);
    if (transition) assignPatch(transition, patch);
  });
}

export function setEndTransitionDuration(pageId: string, endId: string, durationMs: number) {
  edit("Übergangsdauer ändern", (m) => {
    const transition = endTransitionOf(m, pageId, endId);
    if (transition) transition.durationMs = durationMs;
  });
}

export function addLayout(name: string) {
  const layout: Layout = { id: createId(), name, blocks: {} };
  edit("Layout hinzufügen", (m) => {
    m.layouts[layout.id] = layout;
  });
  return layout.id;
}

export function renameLayout(layoutId: string, name: string) {
  edit("Layout umbenennen", (m) => {
    const layout = m.layouts[layoutId];
    if (layout) layout.name = name;
  });
}

export function renameLogicBlock(logicBlockId: string, name: string) {
  edit("Verzweigung umbenennen", (m) => {
    const logicBlock = m.logicBlocks[logicBlockId];
    if (logicBlock) logicBlock.name = name;
  });
}

// ---- Branches ------------------------------------------------------------

/**
 * Branches are evaluated in array order like if/else-if/else: every branch but the last must
 * carry a condition, and the last branch is always the unconditional fallback. A new branch is
 * therefore inserted just before the trailing branch (which stays last and stays condition-less)
 * rather than appended after it - appending would silently turn the old "sonst" into a
 * conditional branch and leave nothing as the fallback.
 */
/** The condition a new branch or way out starts with: the first variable, compared with the value a Ja/Nein variable would have
 * to be "Ja" for ("= Ja"), else with its empty value. */
function defaultCondition(variable: VariableDef | undefined): VariableCondition {
  return {
    variableId: variable?.id ?? "",
    comparator: "eq",
    value: variable ? (isBooleanVariable(variable) ? true : variable.type === "number" ? 0 : "") : 0,
  };
}

export function addBranch(logicBlockId: string, layoutId: string | null) {
  const page = emptyPage(layoutId);
  const branchId = createId();
  edit("Zweig hinzufügen", (m) => {
    m.pages[page.id] = page;
    const logicBlock = m.logicBlocks[logicBlockId];
    if (!logicBlock) return;
    const branch: Branch = {
      id: branchId,
      label: tr("ui.new_branch"),
      condition: defaultCondition(m.variables[0]),
      pages: orderedIdRecord([page.id]),
    };
    logicBlock.branches.splice(Math.max(logicBlock.branches.length - 1, 0), 0, branch);
  });
  return branchId;
}

/**
 * Moves a branch up (-1) or down (1) in the order the conditions are checked in. The last branch is always the "sonst" without a
 * condition: the branch that ends up last loses its condition, and the one that was last and moves up gets a new one.
 */
export function moveBranch(logicBlockId: string, branchId: string, direction: -1 | 1) {
  edit("Zweig verschieben", (m) => {
    const branches = m.logicBlocks[logicBlockId]?.branches;
    if (!branches) return;
    const from = branches.findIndex((b) => b.id === branchId);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= branches.length) return;
    const moved = plain(branches[from]);
    branches.splice(from, 1);
    branches.splice(to, 0, moved);
    branches[branches.length - 1].condition = null;
    for (const branch of branches.slice(0, -1)) if (!branch.condition) branch.condition = plain(defaultCondition(m.variables[0]));
  });
}

export function removeBranch(logicBlockId: string, branchId: string) {
  edit("Zweig entfernen", (m) => {
    const logicBlock = m.logicBlocks[logicBlockId];
    if (!logicBlock) return;
    removeWhere(logicBlock.branches, (b) => b.id === branchId);
    // If the removed branch was the trailing "sonst", promote the new last branch into that role.
    const newLast = logicBlock.branches[logicBlock.branches.length - 1];
    if (newLast) newLast.condition = null;
  });
}

export function renameBranch(logicBlockId: string, branchId: string, label: string) {
  edit("Zweig umbenennen", (m) => {
    const branch = m.logicBlocks[logicBlockId]?.branches.find((b) => b.id === branchId);
    if (branch) branch.label = label;
  });
}

/** Edits the fields of a non-last branch's condition; never used on the trailing "sonst" branch. */
export function updateBranchCondition(logicBlockId: string, branchId: string, patch: Partial<VariableCondition>) {
  edit("Bedingung ändern", (m) => {
    const branch = m.logicBlocks[logicBlockId]?.branches.find((b) => b.id === branchId);
    if (!branch) return;
    branch.condition = plain({ ...(branch.condition ?? { variableId: "", comparator: "eq", value: 0 }), ...patch });
  });
}

/** Where in a branch a new page goes: right after `afterPageId` if that is one of its pages, else at the end. */
function indexInBranchAfter(branch: Branch, afterPageId: string | undefined): number | undefined {
  const index = afterPageId === undefined ? -1 : branchPageIds(branch).indexOf(afterPageId);
  return index === -1 ? undefined : index + 1;
}

export function addPageToBranch(logicBlockId: string, branchId: string, layoutId: string | null, afterPageId?: string) {
  const page = emptyPage(layoutId);
  edit("Folie zu Zweig hinzufügen", (m) => {
    m.pages[page.id] = page;
    const branch = m.logicBlocks[logicBlockId]?.branches.find((b) => b.id === branchId);
    if (branch) insertOrdered(branch.pages, page.id, {}, indexInBranchAfter(branch, afterPageId));
  });
  return page.id;
}

export function addJumpToBranch(logicBlockId: string, branchId: string, afterPageId?: string) {
  const page = emptyJumpPage();
  edit("Sprungfolie zu Zweig hinzufügen", (m) => {
    m.pages[page.id] = page;
    const branch = m.logicBlocks[logicBlockId]?.branches.find((b) => b.id === branchId);
    if (branch) insertOrdered(branch.pages, page.id, {}, indexInBranchAfter(branch, afterPageId));
  });
  return page.id;
}

// ---- Jump pages ------------------------------------------------------------

/** A new way out at the end of the list of a jump page's conditions: its condition starts as "first variable = its empty value". */
export function addJumpTarget(pageId: string, targetPageId: string) {
  edit("Sprungziel hinzufügen", (m) => {
    const jump = m.pages[pageId]?.jump;
    if (!jump) return;
    jump.targets.push({ id: createId(), pageId: targetPageId, condition: plain(defaultCondition(m.variables[0])) });
  });
}

export function updateJumpTarget(pageId: string, targetId: string, patch: { pageId?: string; condition?: Partial<VariableCondition> }) {
  edit("Sprungziel ändern", (m) => {
    const target = m.pages[pageId]?.jump?.targets.find((t) => t.id === targetId);
    if (!target) return;
    if (patch.pageId !== undefined) target.pageId = patch.pageId;
    if (patch.condition) target.condition = plain({ ...target.condition, ...patch.condition });
  });
}

export function removeJumpTarget(pageId: string, targetId: string) {
  edit("Sprungziel entfernen", (m) => {
    const jump = m.pages[pageId]?.jump;
    if (jump) removeWhere(jump.targets, (t) => t.id === targetId);
  });
}

/** Moves a way out up (-1) or down (1) in the order they are checked in. */
export function moveJumpTarget(pageId: string, targetId: string, direction: -1 | 1) {
  edit("Reihenfolge ändern", (m) => {
    const targets = m.pages[pageId]?.jump?.targets;
    if (!targets) return;
    const from = targets.findIndex((t) => t.id === targetId);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= targets.length) return;
    const moved = plain(targets[from]);
    targets.splice(from, 1);
    targets.splice(to, 0, moved);
  });
}

export function setJumpDefault(pageId: string, targetPageId: string | null) {
  edit("Standardziel ändern", (m) => {
    const jump = m.pages[pageId]?.jump;
    if (jump) jump.defaultPageId = targetPageId;
  });
}

export function removePageFromBranch(logicBlockId: string, branchId: string, pageId: string) {
  edit("Folie aus Zweig entfernen", (m) => {
    const branch = m.logicBlocks[logicBlockId]?.branches.find((b) => b.id === branchId);
    if (branch) delete branch.pages[pageId];
  });
}

/** Where a page reference can live: the top-level sequence, or a specific branch's page list. */
export type PageContainerRef = { kind: "top" } | { kind: "branch"; logicBlockId: string; branchId: string };

/**
 * Moves a page reference from wherever it currently lives (top-level sequence or any branch,
 * found via locatePage - same lookup removePage uses) to a position in `target`, which may be a
 * different container than the one it started in (e.g. dragging a branch page out to the main
 * sequence, or into another branch) or the same one (a plain reorder). The Page object itself
 * never moves - pages always live in the flat m.pages dictionary regardless of which list of ids
 * points at them - so this only ever touches the reference arrays (m.sequence / a branch's
 * pageIds), same as removePage/addPageToBranch do individually. Used by the Sidebar's drag-reorder
 * (see useDragReorder.ts), which no longer restricts a drag to the container it started in.
 *
 * `toIndex` is where to splice the page back in *after* it's already been removed from its
 * origin - the same convention moveSequenceNode's own `to` uses - not its raw pre-removal
 * position. useDragReorder's finish() already does that arithmetic once (it has to, to also
 * serve moveSequenceNode); redoing it here for the same-container case double-adjusted and
 * silently turned some same-container drags (moving an earlier row later) into a no-op.
 */
export function movePageTo(pageId: string, target: PageContainerRef, toIndex: number) {
  edit("Folie verschieben", (m) => {
    const from = locatePage(m, pageId);
    if (!from) return;

    const fromBranch = from.kind === "branch" ? m.logicBlocks[from.logicBlockId]?.branches.find((b) => b.id === from.branchId) : undefined;
    const targetBranch = target.kind === "branch" ? m.logicBlocks[target.logicBlockId]?.branches.find((b) => b.id === target.branchId) : undefined;
    if (target.kind === "branch" && !targetBranch) return;

    // Within one list it's only the page's own order key that changes (so a move made at the same
    // time by someone else can't leave two copies); between lists it leaves one and joins the other.
    if (from.kind === "top" && target.kind === "top") moveOrdered(m.sequence, pageId, toIndex);
    else if (fromBranch && fromBranch === targetBranch) moveOrdered(fromBranch.pages, pageId, toIndex);
    else {
      if (from.kind === "top") delete m.sequence[pageId];
      else if (fromBranch) delete fromBranch.pages[pageId];
      if (target.kind === "top") insertOrdered(m.sequence, pageId, { kind: "page", pageId }, toIndex);
      else if (targetBranch) insertOrdered(targetBranch.pages, pageId, {}, toIndex);
    }
  });
}

/** One keyboard step of a slide (see planSlideMove): returns what it did, or null when it could go nowhere. */
export function moveSlide(pageId: string, move: SlideMove): SlideMoveKind | null {
  const plan = planSlideMove(useDocumentStore.getState().doc.content, pageId, move);
  if (!plan) return null;
  movePageTo(pageId, plan.container, plan.index);
  return plan.kind;
}

/** One place up or down for an entry of the main sequence that is a logic block (the keyboard's step in the slide list): its branches go with it. */
export function moveLogicBlockStep(logicBlockId: string, by: -1 | 1): boolean {
  const content = useDocumentStore.getState().doc.content;
  const index = sequenceOf(content).findIndex((node) => node.kind === "logic" && node.logicBlockId === logicBlockId);
  const target = index + by;
  if (index === -1 || target < 0 || target >= Object.keys(content.sequence).length) return false;
  moveSequenceNode(index, target);
  return true;
}

// ---- Blocks ----------------------------------------------------------------

function defaultBlockFor(kind: Block["kind"]): NewBlock {
  const base = { id: createId(), entranceEffect: defaultEntranceEffect(), exitEffect: defaultExitEffect() };
  const described = descriptorOf(kind);
  if (described) return { ...base, ...described.defaults(), kind, position: { ...described.placement.box } } as NewBlock;
  throw new Error(`The kind "${kind}" has no descriptor.`);
}

export function addBlockToPage(pageId: string, kind: Block["kind"]) {
  const block = defaultBlockFor(kind);
  edit("Block hinzufügen", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    insertOrdered(page.blocks, block.id, block);
    syncPageTimelineEvents(page);
    // The events of its own that a kind of block has in the chain (a logic block's script running) wait for Weiter at the end of it, like the Aufbau of
    // any block.
    if (descriptorOf(kind)?.events?.some((event) => event.inChain)) ensureEffectTriggers(page, [block.id]);
  });
  return block.id;
}

export function addBlockToLayout(layoutId: string, kind: StaticBlock["kind"]) {
  const block = defaultBlockFor(kind) as NewStaticBlock;
  edit("Block zu Layout hinzufügen", (m) => {
    const layout = m.layouts[layoutId];
    if (layout) insertOrdered(layout.blocks, block.id, block);
  });
  return block.id;
}

/** Pastes OS clipboard text (see useCopyPaste.ts) as a new TextBlock carrying `html` right away -
 * unlike addBlockToPage/addBlockToLayout's empty placeholder, which would need a second
 * updateBlock call to fill in and so show up as two separate undo steps for what's really one
 * paste. Unified across page/layout via BlockContainerRef like the layer-order actions above,
 * since there's nothing page-only here beyond syncPageTimelineEvents. */
export function pasteTextBlockInto(container: BlockContainerRef, html: string): string {
  const block = defaultBlockFor("text") as NewBlock & { kind: "text" };
  block.html = html;
  edit("Text einfügen", (m) => {
    if (container.kind === "page") {
      const page = m.pages[container.pageId];
      if (!page) return;
      insertOrdered(page.blocks, block.id, block);
      syncPageTimelineEvents(page);
    } else {
      const layout = m.layouts[container.layoutId];
      if (layout) insertOrdered(layout.blocks, block.id, block as NewStaticBlock);
    }
  });
  return block.id;
}

/** Pastes the cells of a spreadsheet (see clipboardGrid in table.ts) as a new table, in the middle of the slide and about as high as its rows. */
export function pasteTableBlockInto(container: BlockContainerRef, grid: Grid): string {
  const block = defaultBlockFor("table") as NewBlock & { kind: "table" };
  Object.assign(block, tableOfGrid(grid));
  const height = Math.min(80, Math.max(12, block.rows.length * 6.5 + 1));
  block.position = { ...block.position, x: 10, y: 50 - height / 2, width: 80, height };
  edit("Tabelle einfügen", (m) => {
    if (container.kind === "page") {
      const page = m.pages[container.pageId];
      if (!page) return;
      insertOrdered(page.blocks, block.id, block);
      syncPageTimelineEvents(page);
    } else {
      const layout = m.layouts[container.layoutId];
      if (layout) insertOrdered(layout.blocks, block.id, block as NewStaticBlock);
    }
  });
  return block.id;
}

/** assignPatch for a block: the lists of a table are changed item by item (see reconcileById). */
function assignBlockPatch(block: Block, patch: Partial<Block>): void {
  if (block.kind !== "table") {
    assignPatch(block, patch);
    return;
  }
  const rest = { ...patch } as Record<string, unknown>;
  for (const name of ["columns", "rows", "cells"] as const) {
    if (!rest[name]) continue;
    reconcileById(block[name] as { id: string }[], rest[name] as { id: string }[]);
    delete rest[name];
  }
  assignPatch(block, rest);
}

export function updateBlock(pageId: string, blockId: string, patch: Partial<Block>) {
  edit("Block bearbeiten", (m) => {
    const page = m.pages[pageId];
    const block = page?.blocks[blockId];
    if (!block) return;
    const hadEntrance = block.entranceEffect.type !== "off";
    const hadExit = block.exitEffect.type !== "off";
    const hadButtonAction = block.kind === "button" ? block.action : null;
    const hadListItems = block.kind === "list" && isListPerItem(block) ? new Set(block.items.map((item) => item.id)) : null;
    assignBlockPatch(block, patch);
    // A button turned into one that "goes on" gets its trigger to "Nächste Folie" (see ensureButtonTrigger).
    if (page && block.kind === "button" && block.action === "event" && hadButtonAction !== "event") ensureButtonTrigger(page, blockId);
    // An effect that has just been chosen gets its place in the chain of Weiter (see ensureEffectTriggers).
    if (page && ((!hadEntrance && block.entranceEffect.type !== "off") || (!hadExit && block.exitEffect.type !== "off"))) {
      ensureEffectTriggers(page, [blockId]);
    }
    // The autoplay switch of a video is what puts a trigger from the start of the page to its start there (and takes that one away
    // again) - there is no implicit default any more, see syncPageTimelineEvents.
    if (page && isMediaBlock(block) && "autoplay" in patch) {
      const to = videoStartNodeId(block.id);
      const existing = Object.values(page.timeline.triggers).find((t) => t.to === to);
      if (block.autoplay && !existing) setTriggerEdge(page.timeline, to, "start", 0, "timed");
      else if (!block.autoplay && existing && existing.from === "start" && !existing.weiter && existing.delayMs === 0) {
        setTriggerEdge(page.timeline, to, null, 0);
      }
    }
    // Only a quiz's/video's own timeline-relevant fields, or any block's entrance/exit effect
    // type (see makeBlockEffectNode's own visibility rule in pageTimeline.ts), can change what
    // the timeline should show, so skip the (cheap but pointless) resync for every other block
    // edit, e.g. a position drag. Who triggers an effect, and after what delay, lives in
    // page.timeline.triggers, not on the block itself - see setEventTrigger below.
    const touchesEffect = "entranceEffect" in patch || "exitEffect" in patch;
    const touchesList = block.kind === "list" && ("items" in patch || "itemEntrance" in patch);
    if (page && (isTaskBlock(block) || isMediaBlock(block) || touchesEffect || touchesList)) {
      syncPageTimelineEvents(page);
    }
    // A list whose items have an Aufbau of their own: a new item (or all of them, when the switch has just been turned on) takes its
    // place in the chain of Weiter - after the sync, which has dropped what the other mode had.
    if (page && block.kind === "list" && isListPerItem(block) && (touchesList || touchesEffect)) {
      const fresh = block.items.map((item) => item.id).filter((id) => !hadListItems?.has(id));
      ensureListItemTriggers(page, block.id, fresh);
    }
    // ...and when the switch has been turned off, the list as a whole gets its Aufbau's place.
    if (page && block.kind === "list" && !isListPerItem(block) && block.entranceEffect.type !== "off" && touchesList) {
      ensureEffectTriggers(page, [blockId]);
    }
  });
}

/** Gives a block a new Aktionseffekt (see ActionEffect) of `type`; it takes its place in the graph between the block's Aufbau and Abbau
 * (see placeActionEffect). Returns its id ("" when the block cannot have an effect of that type). */
export function addActionEffect(pageId: string, blockId: string, type: ActionEffectType): string {
  const effectId = createId();
  let added = false;
  edit("Aktionseffekt hinzufügen", (m) => {
    const page = m.pages[pageId];
    const block = page?.blocks[blockId];
    if (!page || !block) return;
    // A kind of effect that only another kind of block has (a highlight is for code) is not given.
    if (!actionEffectTypesOf(block).includes(type)) return;
    // (Read the list back after creating it: what `??=` evaluates to is the plain array, not the one in the document.)
    if (!block.actionEffects) block.actionEffects = [];
    block.actionEffects.push(defaultActionEffect(effectId, type));
    syncPageTimelineEvents(page);
    placeActionEffect(page, blockId, effectId);
    added = true;
  });
  return added ? effectId : "";
}

/** Changes an Aktionseffekt of a block. */
export function updateActionEffect(pageId: string, blockId: string, effectId: string, patch: Partial<Omit<ActionEffect, "id">>) {
  edit("Aktionseffekt bearbeiten", (m) => {
    const effect = m.pages[pageId]?.blocks[blockId]?.actionEffects?.find((e) => e.id === effectId);
    if (effect) assignPatch(effect, patch);
  });
}

/** Takes an Aktionseffekt away: what it triggered is triggered by what triggered it (see syncPageTimelineEvents). */
export function removeActionEffect(pageId: string, blockId: string, effectId: string) {
  edit("Aktionseffekt entfernen", (m) => {
    const page = m.pages[pageId];
    const effects = page?.blocks[blockId]?.actionEffects;
    if (!page || !effects) return;
    removeWhere(effects, (e) => e.id === effectId);
    syncPageTimelineEvents(page);
  });
}

/**
 * The one write path for every trigger edge on a page - a block's own Aufbau/Abbau (see
 * BlockEffectEditor in panels/BlockPanel.tsx), a video's own start, "Nächste Folie"'s own
 * (TriggerPicker.tsx/EventPanel.tsx), or a free-standing "event X also fires event Y" link created
 * directly in EventPanel.tsx - see PageTimeline.triggerEdges' own doc comment for why these all
 * share this one mechanism. `targetNodeId` must name a node in TRIGGERABLE_EVENT_TYPES
 * (document/pageTimeline.ts) or be "end"; `from` null removes whatever edge currently targets it
 * (see withTriggerEdge). `kind` defaults to "timed" (every pre-existing call site) - pass
 * "advance" for a Weiter-triggered edge, in which case `delayMs` is ignored.
 */
export function setEventTrigger(
  pageId: string,
  targetNodeId: string,
  from: string | null,
  delayMs: number,
  kind: TimelineEdgeKind = "timed",
) {
  edit("Auslöser bearbeiten", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    chainOnWeiter(page, targetNodeId, from, delayMs, kind);
    syncPageTimelineEvents(page);
  });
}

/**
 * "Ausgelöst durch: Variable" for the Aufbau/Abbau `targetNodeId`: it happens when `formula` (the language of the calculated variables) turns from
 * false to true, and once when the page is entered if it is true then. The formula is stored under the condition's own event (see
 * PageTimeline.conditions) and a trigger leads from that event to the target; changing the formula later is this same call.
 */
export function setConditionTrigger(pageId: string, targetNodeId: string, formula: string) {
  edit("Auslöser bearbeiten", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    const id = conditionNodeId(targetNodeId);
    page.timeline.conditions = { ...(page.timeline.conditions ?? {}), [id]: formula };
    chainOnWeiter(page, targetNodeId, id, 0, "timed");
    syncPageTimelineEvents(page);
  });
}

/** A new trigger from `from` to `to` (an event can have several incoming ones). */
export function addTrigger(pageId: string, from: string, to: string, delayMs = 0, weiter = false) {
  edit("Auslöser hinzufügen", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    let id = `t:${to}`;
    for (let n = 2; id in page.timeline.triggers; n++) id = `t:${to}:${n}`;
    page.timeline.triggers[id] = { from, to, delayMs, weiter };
  });
}

/** Changes one trigger of a page - where it comes from, where it goes, its delay, whether it waits for Weiter. */
export function updateTrigger(pageId: string, triggerId: string, patch: Partial<Pick<PageTrigger, "from" | "to" | "delayMs" | "weiter">>) {
  edit("Auslöser bearbeiten", (m) => {
    const trigger = m.pages[pageId]?.timeline.triggers[triggerId];
    if (trigger) assignPatch(trigger, patch);
  });
}

/** Block `blockId` disappears when the video goes on at `resumeId` ("Video läuft weiter") - or not any more (see setDisappearsOnResume
 * in document/pageTimeline.ts). */
export function setDisappearsOnResumeOf(pageId: string, blockId: string, resumeId: string, on: boolean) {
  edit("Auslöser bearbeiten", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    setDisappearsOnResume(page, blockId, resumeId, on);
    syncPageTimelineEvents(page);
  });
}

/**
 * The short form of a trigger in the dialog of a video's time marks: "Lässt erscheinen" - block `blockId` appears when the video reaches
 * the time mark `stopPointId`, or not any more. It is the block's Aufbau (one that is off becomes one without animation, so that it has an
 * event to be triggered), triggered by the time mark's event; everything the graph does with it stays. Taking it away again removes that
 * trigger (and the "disappears when the video goes on" Abbau that went with it), and an Aufbau that nothing triggers any more and that was
 * only there for this goes back to off.
 */
export function setStopPointShows(pageId: string, videoId: string, stopPointId: string, blockId: string, on: boolean) {
  edit("Auslöser bearbeiten", (m) => {
    const page = m.pages[pageId];
    const block = page?.blocks[blockId];
    if (!page || !block || blockId === videoId) return;
    const stopId = videoStopNodeId(videoId, stopPointId);
    const entranceId = blockEffectNodeId(blockId, "entrance");
    const triggers = page.timeline.triggers;
    const existing = Object.keys(triggers).filter((id) => triggers[id].from === stopId && triggers[id].to === entranceId);
    if (on) {
      if (existing.length === 0) {
        if (block.entranceEffect.type === "off") block.entranceEffect = { ...SHOWN_BY_TIME_MARK_EFFECT };
        let id = `t:${entranceId}`;
        for (let n = 2; id in triggers; n++) id = `t:${entranceId}:${n}`;
        triggers[id] = { from: stopId, to: entranceId, delayMs: 0, weiter: false };
      }
    } else {
      for (const id of existing) delete triggers[id];
      setDisappearsOnResume(page, blockId, videoResumeNodeId(videoId, stopPointId), false);
      const stillTriggered = Object.values(triggers).some((t) => t.to === entranceId);
      if (isMadeByTimeMark(block.entranceEffect) && !stillTriggered) block.entranceEffect = { type: "off", durationMs: 500 };
    }
    syncPageTimelineEvents(page);
  });
}

export function removeTrigger(pageId: string, triggerId: string) {
  edit("Auslöser entfernen", (m) => {
    const page = m.pages[pageId];
    if (page) delete page.timeline.triggers[triggerId];
  });
}

/**
 * Puts the events of a linear chain (see findChain in core/eventGraph/chains.ts) in another order: `order` is the chain's events
 * as they are to happen. The links keep their properties (delay, waits for Weiter) where they are - the rhythm stays, the events
 * move. Does nothing if `order` is not a permutation of the chain `order[0]` is part of.
 */
export function reorderChain(pageId: string, order: string[]) {
  edit("Reihenfolge ändern", (m) => {
    const page = m.pages[pageId];
    if (!page || order.length < 2) return;
    const chain = findChain(page.timeline, order[0], isReorderableEventId);
    if (!isChainOrderAllowed(order)) return;
    if (!chain || chain.nodeIds.length !== order.length || !order.every((id) => chain.nodeIds.includes(id))) return;
    const lastOut = chain.triggerIds.length > chain.nodeIds.length ? page.timeline.triggers[chain.triggerIds[chain.nodeIds.length]]?.to : null;
    for (const [id, link] of reorderedLinks(chain, order, lastOut ?? null)) {
      const trigger = page.timeline.triggers[id];
      if (!trigger) continue;
      trigger.from = link.from;
      trigger.to = link.to;
    }
    syncPageTimelineEvents(page);
  });
}

/** The title of an event in the graph: the author's own instead of the standard one; empty means the standard title again. */
export function setEventTitle(pageId: string, eventId: string, title: string) {
  edit("Titel ändern", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    // Kept as typed (a space at the end is on its way to the next word - the field shows what is stored); the panel trims it when
    // the field is left. Only a title of nothing but whitespace is no title.
    // (Read the collection back after creating it: what `??=` evaluates to is the plain object, not the one in the document.)
    if (title.trim()) {
      if (!page.timeline.titles) page.timeline.titles = {};
      page.timeline.titles[eventId] = title;
    } else if (page.timeline.titles) delete page.timeline.titles[eventId];
  });
}

/** setTriggerEdge for one event - and when this makes it the next link after what "Nächste Folie" was waiting for, "Nächste Folie"
 * goes after it, so that leaving the page stays the last link of the chain (a new build is added before it, not next to it). */
function chainOnWeiter(page: Page, targetNodeId: string, from: string | null, delayMs: number, kind: TimelineEdgeKind): void {
  setTriggerEdge(page.timeline, targetNodeId, from, delayMs, kind);
  if (kind !== "advance" || !from || isEndNodeId(targetNodeId)) return;
  const endTrigger = Object.values(page.timeline.triggers).find((t) => t.to === "end" && t.weiter);
  if (endTrigger && endTrigger.from === from && !canTriggerFrom(page, targetNodeId, "end")) return;
  if (endTrigger && endTrigger.from === from) endTrigger.from = targetNodeId;
}

/**
 * "Weiter zur nächsten Folie" of a quiz's outcome: switching it on gives the page a "Nächste Folie" event of its own for that outcome,
 * with the transition of the page's own, and a trigger from the outcome to it (1,5 seconds later, so that the feedback is still
 * to be seen); switching it off takes both away.
 */
export function setQuizAdvance(pageId: string, quizId: string, outcome: "richtig" | "falsch", on: boolean) {
  edit("Weiter nach dem Quiz", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    const endId = quizEndNodeId(quizId, outcome);
    if (on) {
      if (!page.timeline.ends[endId]) page.timeline.ends[endId] = plain({ transition: page.timeline.ends["end"]?.transition ?? { type: "none", durationMs: 500 } });
      page.timeline.triggers[`t:${endId}`] = { from: quizSubmitNodeId(quizId, outcome), to: endId, delayMs: 1500, weiter: false };
    } else {
      delete page.timeline.ends[endId];
      for (const [id, trigger] of Object.entries(page.timeline.triggers)) if (trigger.to === endId) delete page.timeline.triggers[id];
    }
    syncPageTimelineEvents(page);
  });
}

/** Sets the presenter notes of a page (see Page.notes) in `language` - the default language's go into `notes`, the others' into
 * `notesTranslations`. An empty text takes the entry away. */
export function setPageNotes(pageId: string, text: string, language: string | null, defaultLanguage: string | null) {
  edit("Moderatornotizen", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    if (language === null || language === defaultLanguage) {
      if (text) page.notes = text;
      else delete page.notes;
      return;
    }
    if (text) page.notesTranslations = { ...page.notesTranslations, [language]: text };
    else if (page.notesTranslations) {
      delete page.notesTranslations[language];
      if (Object.keys(page.notesTranslations).length === 0) delete page.notesTranslations;
    }
  });
}

export function removeBlock(pageId: string, blockId: string) {
  edit("Block entfernen", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    delete page.blocks[blockId];
    // A removed block can't stay a member of a group it no longer exists in; a group left with
    // fewer than 2 members isn't a group anymore (see BlockGroup's own doc comment in types.ts).
    for (const group of page.groups) group.blockIds = group.blockIds.filter((id) => id !== blockId);
    removeWhere(page.groups, (g) => g.blockIds.length < 2);
    syncPageTimelineEvents(page);
  });
}

// ---- Groups (page-only - see BlockGroup's own doc comment in core/types.ts) -------------------

/** Removes every existing group that shares any member with `ids` - called before forming a new
 * group from a selection that might already include whole existing groups (see SelectionRef's
 * `"blocks"` variant in store.ts: a block can only ever belong to one group at a time, and
 * grouping never nests - regrouping a selection that touches old groups just replaces them). */
function dissolveGroupsTouching(page: Page, ids: UUID[]): void {
  const idSet = new Set(ids);
  removeWhere(page.groups, (g) => g.blockIds.some((id) => idSet.has(id)));
}

/** The ids among `ids` that are in `blocks`, in the blocks' own stacking order. */
function inStackingOrder(blocks: Record<UUID, Block>, ids: UUID[]): UUID[] {
  const idSet = new Set(ids);
  return orderedKeys(blocks).filter((id) => idSet.has(id));
}

/** Makes `ids` one contiguous run, in their original relative order, at the stacking position
 * their previously topmost (last-rendered) member held - so forming a group doesn't silently
 * reorder the page's visual stack. Contiguity itself is the invariant groupBlocks has to establish
 * and then maintain (PagePanel.tsx's sidebar bracket rendering relies on every group's members
 * sitting next to each other in the page's block order). Returns the members in that order. */
function groupToTopmostPosition(blocks: Record<UUID, Block>, ids: UUID[]): UUID[] {
  const members = inStackingOrder(blocks, ids);
  if (members.length === 0) return members;
  const memberSet = new Set(members);
  const order = orderedKeys(blocks);
  const topmostOriginalIndex = order.reduce((max, id, i) => (memberSet.has(id) ? i : max), -1);
  const insertAt = order.slice(0, topmostOriginalIndex).filter((id) => !memberSet.has(id)).length;
  moveOrderedRun(blocks, members, insertAt);
  return members;
}

/** Moves every one of `ids` to one edge of `blocks` together, as one contiguous run in their
 * relative order - the group equivalent of bringBlockToFront/sendBlockToBack below. */
function moveGroupToEdge(blocks: Record<UUID, Block>, ids: UUID[], edge: "front" | "back"): void {
  moveOrderedRun(blocks, inStackingOrder(blocks, ids), edge === "front" ? Number.MAX_SAFE_INTEGER : 0);
}

/**
 * Groups `blockIds` on `pageId` into one new BlockGroup, dissolving any existing group(s) that
 * already touched them (see dissolveGroupsTouching) and making the full set contiguous in
 * page.blocks (see spliceGroupToTopmostPosition). Returns null (and writes nothing) if fewer than
 * two of the given ids still exist on the page - grouping a single block isn't meaningful.
 */
export function groupBlocks(pageId: string, blockIds: string[]): string | null {
  const groupId = createId();
  let created = false;
  edit("Objekte gruppieren", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    const ids = blockIds.filter((id) => id in page.blocks);
    if (ids.length < 2) return;
    dissolveGroupsTouching(page, ids);
    const members = groupToTopmostPosition(page.blocks, ids);
    page.groups.push({ id: groupId, blockIds: members });
    // What belonged to the groups that were dissolved (their own events) is dealt with like any other event that goes away.
    syncPageTimelineEvents(page);
    created = true;
  });
  return created ? groupId : null;
}

/** "Gruppe auflösen" - removes the group record only; its member blocks stay exactly where they
 * are, in place and independently selectable again (unlike removeGroup, which deletes them too). */
export function ungroupBlocks(pageId: string, groupId: string) {
  edit("Gruppe auflösen", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    removeWhere(page.groups, (g) => g.id === groupId);
    // The group's own events go; its members are then triggered where the group was.
    syncPageTimelineEvents(page);
  });
}

/** Deletes a group and every one of its member blocks together, in one undo step - used by the
 * Delete key and the sidebar's "×" on a group's header row (see useDeleteSelection.ts/
 * PagePanel.tsx). */
export function removeGroup(pageId: string, groupId: string) {
  edit("Gruppe entfernen", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    const group = page.groups.find((g) => g.id === groupId);
    if (!group) return;
    for (const id of group.blockIds) delete page.blocks[id];
    removeWhere(page.groups, (g) => g.id === groupId);
    syncPageTimelineEvents(page);
  });
}

/** Batched version of removeBlock - deletes every block in `blockIds` from `container` together,
 * in one undo step, used for a `"blocks"` multi-selection (see SelectionRef in store.ts). Also
 * runs the same group-membership cleanup removeBlock does for a page target, since a
 * multi-selection can include blocks that happen to belong to a group without the whole group
 * being selected. */
export function removeBlocks(container: BlockContainerRef, blockIds: string[]) {
  edit("Elemente entfernen", (m) => {
    const idSet = new Set(blockIds);
    if (container.kind === "page") {
      const page = m.pages[container.pageId];
      if (!page) return;
      for (const id of blockIds) delete page.blocks[id];
      for (const group of page.groups) group.blockIds = group.blockIds.filter((id) => !idSet.has(id));
      removeWhere(page.groups, (g) => g.blockIds.length < 2);
      syncPageTimelineEvents(page);
    } else {
      const layout = m.layouts[container.layoutId];
      if (!layout) return;
      for (const id of blockIds) delete layout.blocks[id];
    }
  });
}

/** One batched position setter for every member of a moving or resizing group (see Canvas.tsx) -
 * both compute the final position of every member up front and commit them all here in a single
 * undo step, rather than one updateBlock call per member. */
export function updateBlockPositions(container: BlockContainerRef, positions: { id: string; position: BlockPosition }[]) {
  edit("Position ändern", (m) => {
    const blocks: Record<UUID, Block> | undefined = container.kind === "page" ? m.pages[container.pageId]?.blocks : m.layouts[container.layoutId]?.blocks;
    if (!blocks) return;
    for (const { id, position } of positions) {
      const block = blocks[id];
      if (block) block.position = plain(position);
      // The texts the pages have for a placeholder move with it (a layout's blocks moved together, with the marquee or as a group).
      if (block?.kind === "placeholder" && container.kind === "layout") {
        for (const text of textsOfPlaceholder(m, container.layoutId, id)) text.position = plain({ ...position });
      }
    }
  });
}

/**
 * The Aufbau/Abbau of a group as a whole: an event of its own in the page's graph (see BlockGroup.entranceEffect), which triggers the
 * Aufbau/Abbau of every member - explicit triggers, shown in the graph as one event. The members carry the same effect themselves, so
 * the player needs nothing of the group.
 *
 * Choosing an effect for a group that had none takes the members out of the Weiter chain (each was waiting there on its own) and puts
 * the group's event at the end of it instead; "off" takes the group's event away again (what it triggered is then triggered where the
 * group event was triggered - see syncPageTimelineEvents).
 */
export function setGroupEffect(pageId: string, groupId: string, phase: "entrance" | "exit", effect: BlockEffect) {
  edit("Animation ändern", (m) => {
    const page = m.pages[pageId];
    const group = page?.groups.find((g) => g.id === groupId);
    if (!page || !group) return;
    const key = phase === "entrance" ? "entranceEffect" : "exitEffect";
    const hadGroupEffect = !!group[key] && group[key]!.type !== "off";
    group[key] = plain(effect);
    const memberNodes: string[] = [];
    for (const blockId of group.blockIds) {
      const block = page.blocks[blockId];
      if (!block) continue;
      if (phase === "entrance") block.entranceEffect = plain(effect);
      else block.exitEffect = plain(effect);
      memberNodes.push(blockEffectNodeId(blockId, phase));
    }
    const groupNode = groupEffectNodeId(groupId, phase);
    if (effect.type !== "off" && !hadGroupEffect) {
      for (const node of memberNodes) spliceOutOfTriggers(page, node);
      appendToWeiterChain(page, groupNode);
      for (const node of memberNodes) {
        page.timeline.triggers[`t:${node}`] = { from: groupNode, to: node, delayMs: 0, weiter: false };
      }
    } else if (effect.type !== "off") {
      // Members that are not driven by the group yet (one that got an effect of its own, one that came into the group later).
      for (const node of memberNodes) {
        if (!Object.values(page.timeline.triggers).some((t) => t.to === node)) {
          page.timeline.triggers[`t:${node}`] = { from: groupNode, to: node, delayMs: 0, weiter: false };
        }
      }
    }
    syncPageTimelineEvents(page);
  });
}

/** The trigger of a group's own Aufbau/Abbau event - the one trigger the group's panel edits. */
export function setGroupEventTrigger(
  pageId: string,
  groupId: string,
  phase: "entrance" | "exit",
  from: string | null,
  delayMs: number,
  kind: TimelineEdgeKind = "timed",
) {
  edit("Auslöser bearbeiten", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    chainOnWeiter(page, groupEffectNodeId(groupId, phase), from, delayMs, kind);
    syncPageTimelineEvents(page);
  });
}

/** "Ganz nach vorne" for a whole group (see bringBlockToFront below) - moves every member to the
 * end of the page's stacking order together, preserving their relative order, so the group stays on
 * top as one contiguous run. */
export function bringGroupToFront(pageId: string, groupId: string) {
  edit("Ganz nach vorne", (m) => {
    const page = m.pages[pageId];
    const group = page?.groups.find((g) => g.id === groupId);
    if (!page || !group) return;
    moveGroupToEdge(page.blocks, group.blockIds, "front");
  });
}

/** "Ganz nach hinten" - the mirror of bringGroupToFront above. */
export function sendGroupToBack(pageId: string, groupId: string) {
  edit("Ganz nach hinten", (m) => {
    const page = m.pages[pageId];
    const group = page?.groups.find((g) => g.id === groupId);
    if (!page || !group) return;
    moveGroupToEdge(page.blocks, group.blockIds, "back");
  });
}

// ---- Layer order - a page's/layout's blocks are stacked by their own `order` key, later renders on
// top of earlier (see BlockView.tsx: no block ever carries an explicit z-index), so "move" here
// always means "change that one block's order" - unified across both container kinds via
// BlockContainerRef rather than page/layout getting their own separate pair of functions (like most
// other block actions in this file do), since there's no page-only concern like
// syncPageTimelineEvents to keep separate for these three specifically. --------------------------

function blockRecord(m: WeftModule, container: BlockContainerRef): Record<UUID, Block> | undefined {
  return container.kind === "page" ? m.pages[container.pageId]?.blocks : m.layouts[container.layoutId]?.blocks;
}

/** Moves one block to `toIndex` in its container's stacking order (counted without the block
 * itself) - used by the sidebar's drag-reorder (see useDragReorder's own "block" kind in
 * PagePanel.tsx/LayoutPanel.tsx), which already computes the target index the same way page/
 * logic-block reordering does. */
export function reorderBlock(container: BlockContainerRef, blockId: string, toIndex: number) {
  edit("Element verschieben", (m) => {
    const blocks = blockRecord(m, container);
    if (blocks) moveOrdered(blocks, blockId, toIndex);
  });
}

/** Whether the block is a member of a group (the members of a group stand next to each other in the stacking order: one of them is not moved alone). */
export function isBlockGrouped(container: BlockContainerRef, blockId: string): boolean {
  if (container.kind !== "page") return false;
  const page = useDocumentStore.getState().doc.content.pages[container.pageId];
  return !!page?.groups.some((group) => group.blockIds.includes(blockId));
}

/** One level toward the front ("forward") or the back of the stacking order: the step of Cmd/Ctrl+] and +[. Returns false at the end. */
export function moveBlockOneStep(container: BlockContainerRef, blockId: string, direction: "forward" | "back"): boolean {
  const content = useDocumentStore.getState().doc.content;
  if (isBlockGrouped(container, blockId)) return false;
  const blocks = container.kind === "page" ? content.pages[container.pageId]?.blocks : content.layouts[container.layoutId]?.blocks;
  if (!blocks) return false;
  const keys = orderedKeys(blocks);
  const index = keys.indexOf(blockId);
  const target = direction === "forward" ? index + 1 : index - 1;
  if (index === -1 || target < 0 || target >= keys.length) return false;
  reorderBlock(container, blockId, target);
  return true;
}

/** "Ganz nach vorne" in a block's right-click menu (see BlockView.tsx) - moves it to the very end
 * of its container's stacking order, i.e. on top of every other block on this page/layout. */
export function bringBlockToFront(container: BlockContainerRef, blockId: string) {
  edit("Ganz nach vorne", (m) => {
    const blocks = blockRecord(m, container);
    if (blocks) moveOrdered(blocks, blockId, Number.MAX_SAFE_INTEGER);
  });
}

/** "Ganz nach hinten" - the mirror of bringBlockToFront above. */
export function sendBlockToBack(container: BlockContainerRef, blockId: string) {
  edit("Ganz nach hinten", (m) => {
    const blocks = blockRecord(m, container);
    if (blocks) moveOrdered(blocks, blockId, 0);
  });
}

// ---- Media sizing: fitting a picked/dropped image or video to its own aspect ratio -----------

async function imageAspectRatio(file: File): Promise<number> {
  // (createImageBitmap does not decode an SVG - a picture of no pixels of its own - so for one the size it says it has is read from the file.)
  if (file.type === "image/svg+xml" || /\.svg$/i.test(file.name)) return svgAspectRatio(await file.text());
  const bitmap = await createImageBitmap(file);
  try {
    return bitmap.width / bitmap.height;
  } finally {
    bitmap.close();
  }
}

/** The aspect ratio an SVG is drawn in: its width and height where it has both (in numbers: a percentage says nothing), else its viewBox, else a square. */
export function svgAspectRatio(source: string): number {
  const root = new DOMParser().parseFromString(source, "image/svg+xml").documentElement;
  if (!root || root.localName !== "svg") return 1;
  const size = (name: string) => {
    const value = root.getAttribute(name)?.trim() ?? "";
    return /%$/.test(value) ? 0 : parseFloat(value);
  };
  const [width, height] = [size("width"), size("height")];
  if (width > 0 && height > 0) return width / height;
  const box = (root.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  if (box.length === 4 && box[2] > 0 && box[3] > 0) return box[2] / box[3];
  return 1;
}

interface VideoProbe {
  aspect: number;
  /** Whether this browser could actually decode the file at all - false most commonly means an
   * iPhone/Mac export in HEVC/H.265, which only Safari can play back. Surfaced to the caller so
   * the UI can warn the author (see fileIO.ts's warnUnplayableVideo) - the exported module needs
   * to run wherever it's opened, not just in whichever browser uploaded it. */
  playable: boolean;
}

/** Reads a video file's own pixel aspect ratio and whether this browser can actually play it
 * back, via one throwaway <video> element (there's no createImageBitmap equivalent for video,
 * and a second element/object URL would just repeat the same probe). Aspect falls back to 16:9
 * if dimensions never became available - fitToAspect still needs *some* ratio, and a wrong guess
 * is only ever a one-time sizing nuisance the author can resize away, not a blocker to adding
 * the block at all; unlike `playable`, it doesn't gate the warning.
 *
 * Loading enough to decode and show one frame (loadeddata/canplay) turned out not to be proof
 * playback actually works: some engines can display a single keyframe for a codec they can't
 * sustain real decoding for at all, which is exactly what let a genuinely unplayable upload
 * through with no warning before - the editor's own paused preview looked completely normal,
 * and only autoplay in the live "Vorschau" (a real play() call) ever revealed the broken-play
 * icon. So this actually calls play() once loading gets that far, and only trusts the video's
 * own currentTime genuinely advancing afterwards - attached off-screen in the document while it
 * runs, since a detached element risks the same inconsistent decode behavior this is trying to
 * catch in the first place. */
function probeVideo(file: File): Promise<VideoProbe> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const videoEl = document.createElement("video");
    videoEl.muted = true;
    videoEl.playsInline = true;
    // Loops so a very short clip can't reach its natural end mid-probe (see the catch handler
    // below for what that does to play()'s promise) - irrelevant to real playback, this element
    // is thrown away the moment the probe settles either way.
    videoEl.loop = true;
    videoEl.style.cssText = "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;";
    document.body.appendChild(videoEl);

    let settled = false;
    let triedPlay = false;
    function aspectOf(): number {
      return videoEl.videoWidth && videoEl.videoHeight ? videoEl.videoWidth / videoEl.videoHeight : 16 / 9;
    }
    function finish(playable: boolean) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      videoEl.pause();
      videoEl.remove();
      URL.revokeObjectURL(url);
      resolve({ aspect: aspectOf(), playable });
    }
    function attemptPlayback() {
      if (triedPlay) return;
      triedPlay = true;
      videoEl
        .play()
        .then(() => {
          videoEl.ontimeupdate = () => finish(true);
          // Some engines resolve play() itself even though decoding then silently never
          // advances - give it a moment to actually move before giving up.
          setTimeout(() => finish(videoEl.currentTime > 0), 1500);
        })
        .catch(() => {
          // A very short clip can reach the end before play()'s own promise resolves, which
          // Chromium reports as an AbortError rejection here rather than a normal resolve +
          // immediate "ended" - `ended` still means it genuinely played through, not that
          // playback failed (loop above mostly prevents this, but a last frame decoded exactly
          // as play() settles is still possible).
          finish(videoEl.ended);
        });
    }
    videoEl.onloadeddata = attemptPlayback;
    videoEl.oncanplay = attemptPlayback;
    videoEl.onerror = () => finish(false);
    // Nothing above is guaranteed to fire at all for a codec this browser can't handle - the
    // container itself can be perfectly valid (so it's never rejected outright), it just never
    // manages to decode anything, so it sits "loading" forever instead of failing loudly.
    // Timing out therefore has to mean "not confirmed playable", not "probably fine" - everything
    // here is a local blob URL (no network fetch), so actually playing a frame should be
    // near-instant regardless of file size whenever it's going to work at all.
    const timer = setTimeout(() => finish(false), 8000);
    videoEl.preload = "auto";
    videoEl.src = url;
    videoEl.load();
  });
}

/** What a video upload came away with - whether it's confirmed playable, and if not, enough to
 * explain why (see fileIO.ts's warnUnplayableVideo): `ffmpegAttempted` distinguishes "no ffmpeg
 * to try" from "ffmpeg ran and still didn't produce a playable file", and `error` carries
 * whatever ffmpeg itself (or finding it) actually said, surfaced instead of just logged - a
 * silent "nothing happened, no idea why" is exactly the failure mode this exists to avoid. */
export interface VideoUploadResult {
  playable: boolean;
  ffmpegAttempted: boolean;
  error?: string;
  /** The size of the file that was stored (after a conversion, if one happened) - for warning about a
   * very large one, see warnAboutVideoUploads in io/fileIO.ts. */
  sizeBytes: number;
  /** The codec of the sound that the conversion had to leave out ("A_DTS", ...): the stored video has none (see soundDroppedOf in io/videoTranscode.ts). */
  soundDropped?: string;
}

/** `{ soundDropped }` for a converted file that came out without the sound of the original, else nothing - to be spread into a VideoUploadResult. */
function droppedSound(converted: File): { soundDropped?: string } {
  const codec = soundDroppedOf(converted);
  return codec ? { soundDropped: codec } : {};
}

/** The file to actually store for a video upload, plus its aspect ratio and its VideoUploadResult
 * - probes the file as given, and if that fails, tries converting it (by the system or a local ffmpeg: see
 * videoTranscode.ts) before giving up and handing back the original alongside `playable: false`.
 * A file that plays here but is in a codec not every browser plays (HEVC: see videoCodec.ts) is
 * converted all the same where something can convert. Kept as one shared step for all four setBlockVideo/setLayoutBlockVideo/
 * addVideoBlockToPage/addVideoBlockToLayout entry points, so a converted file only ever gets
 * probed and stored once rather than each of them re-implementing the same fallback chain. */
async function resolvePlayableVideo(file: File): Promise<{ file: File; aspect: number } & Omit<VideoUploadResult, "sizeBytes">> {
  const probe = await probeVideo(file);
  if (probe.playable) {
    // It plays here - but a codec that not every browser plays (HEVC from an iPhone: Safari plays it, Chrome on a Windows computer often does not) is converted
    // all the same, where something can convert, so that the module plays for the people it goes to as well. If that fails the file stays as it is: it plays.
    if (isNotEverywherePlayable(await sniffVideoCodec(file).catch(() => null)) && (await isVideoConversionAvailable())) {
      try {
        const converted = await transcodeToH264(file);
        const reprobe = await probeVideo(converted);
        if (reprobe.playable) return { file: converted, aspect: reprobe.aspect, playable: true, ffmpegAttempted: true, ...droppedSound(converted) };
      } catch (err) {
        console.error("Video-Konvertierung fehlgeschlagen:", err instanceof Error ? err.message : err);
      }
    }
    return { file, ...probe, ffmpegAttempted: false };
  }
  if (!(await isVideoConversionAvailable())) return { file, ...probe, ffmpegAttempted: false };
  try {
    const converted = await transcodeToH264(file);
    const reprobe = await probeVideo(converted);
    return { file: converted, aspect: reprobe.aspect, playable: reprobe.playable, ffmpegAttempted: true, ...droppedSound(converted) };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Video-Konvertierung fehlgeschlagen:", message);
    return { file, ...probe, ffmpegAttempted: true, error: message };
  }
}

/** A media file's own pixel aspect ratio, translated through the module's stage aspect ratio
 * into the width%/height% ratio a block needs to render that file edge-to-edge (percent axes
 * aren't equal-scale unless the stage itself is square, so this isn't just the file's raw
 * ratio). */
function percentRatioForAspect(mediaAspect: number): number {
  const stageAspect = aspectRatioNumeric(useDocumentStore.getState().doc.content.aspectRatio);
  return mediaAspect / stageAspect;
}

function clampPercent(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** Reshapes a block's rect to a given width%/height% ratio, keeping the same center and roughly
 * the same footprint (area), clamped to the stage - so a newly picked/dropped image or video
 * renders edge-to-edge in its selection box instead of letterboxed inside an unrelated
 * rectangle. Duplicated in spirit from clampMove in features/editor/blocks/resizeMath.ts rather
 * than imported, so core/ doesn't reach into features/. */
export function fitToAspect(position: BlockPosition, percentRatio: number): BlockPosition {
  const area = position.width * position.height;
  let width = Math.sqrt(area * percentRatio);
  let height = width / percentRatio;
  const scale = Math.min(1, 100 / width, 100 / height);
  width *= scale;
  height *= scale;
  const centerX = position.x + position.width / 2;
  const centerY = position.y + position.height / 2;
  return {
    ...position,
    x: clampPercent(centerX - width / 2, 0, 100 - width),
    y: clampPercent(centerY - height / 2, 0, 100 - height),
    width,
    height,
  };
}

/** Adds `file` (an image) to the document's assets without putting it on a slide - what a text can have behind its letters (see
 * richText.ts). Returns its id. */
export function addAssetFromFile(file: File): string {
  const assetId = createId();
  useAssetStore.getState().setAsset(assetId, file);
  edit("Bild hinzufügen", (m) => {
    m.assets.push({ id: assetId, fileName: file.name, mimeType: file.type || "application/octet-stream" });
  });
  return assetId;
}

/**
 * `language`: the language the picture is for, if it is not the module's default one - the image block then keeps it as its picture in that
 * language (and stays as it is: its place and shape are the default picture's). A picture of the default language is the block's own.
 */
export async function setBlockImage(pageId: string, blockId: string, file: File, language?: string | null) {
  const assetId = createId();
  useAssetStore.getState().setAsset(assetId, file);
  const percentRatio = percentRatioForAspect(await imageAspectRatio(file));
  edit("Bild setzen", (m) => {
    m.assets.push({ id: assetId, fileName: file.name, mimeType: file.type || "application/octet-stream" });
    const block = m.pages[pageId]?.blocks[blockId];
    if (block && block.kind === "image" && language && language !== defaultLanguageOf(m.languages) && m.languages.includes(language)) {
      Object.assign(block, imageAssetPatch(block, language, defaultLanguageOf(m.languages), assetId));
    } else if (block && block.kind === "image") {
      block.assetId = assetId;
      block.position = fitToAspect(block.position, percentRatio);
    } else if (block && block.kind === "revealer") {
      // The picture in the window.
      block.imageAssetId = assetId;
    } else if (block && block.kind === "list") {
      // The picture in front of the items.
      block.markerAssetId = assetId;
      block.marker = "image";
    }
  });
}

export async function setBlockVideo(pageId: string, blockId: string, file: File): Promise<VideoUploadResult> {
  const resolved = await resolvePlayableVideo(file);
  const assetId = createId();
  useAssetStore.getState().setAsset(assetId, resolved.file);
  edit("Video setzen", (m) => {
    m.assets.push({ id: assetId, fileName: resolved.file.name, mimeType: resolved.file.type || "video/mp4" });
    const block = m.pages[pageId]?.blocks[blockId];
    if (block && block.kind === "video") {
      block.assetId = assetId;
      block.position = fitToAspect(block.position, percentRatioForAspect(resolved.aspect));
    }
  });
  return { playable: resolved.playable, ffmpegAttempted: resolved.ffmpegAttempted, error: resolved.error, sizeBytes: resolved.file.size };
}

/** A sound file for an audio block (no conversion: the browsers play MP3, M4A, WAV and OGG themselves). */
export async function setBlockAudio(pageId: string, blockId: string, file: File): Promise<void> {
  const assetId = createId();
  useAssetStore.getState().setAsset(assetId, file);
  edit("Audio setzen", (m) => {
    m.assets.push({ id: assetId, fileName: file.name, mimeType: file.type || "audio/mpeg" });
    const block = m.pages[pageId]?.blocks[blockId];
    if (block && block.kind === "audio") block.assetId = assetId;
  });
}

export async function setLayoutBlockAudio(layoutId: string, blockId: string, file: File): Promise<void> {
  const assetId = createId();
  useAssetStore.getState().setAsset(assetId, file);
  edit("Audio setzen", (m) => {
    m.assets.push({ id: assetId, fileName: file.name, mimeType: file.type || "audio/mpeg" });
    const block = m.layouts[layoutId]?.blocks[blockId];
    if (block && block.kind === "audio") block.assetId = assetId;
  });
}

/** The texts of the pages that use `layoutId` that are the text for placeholder `blockId`. */
function textsOfPlaceholder(m: WeftModule, layoutId: string, blockId: string) {
  return Object.values(m.pages)
    .filter((page) => page.layoutId === layoutId)
    .flatMap((page) => Object.values(page.blocks).filter((b) => b.kind === "text" && b.placeholderOf === blockId));
}

export function updateLayoutBlock(layoutId: string, blockId: string, patch: Partial<Block>) {
  edit("Block bearbeiten", (m) => {
    const block = m.layouts[layoutId]?.blocks[blockId];
    if (!block) return;
    const oldHtml = block.kind === "placeholder" ? block.html : "";
    assignBlockPatch(block, patch);
    if (block.kind !== "placeholder") return;
    for (const text of textsOfPlaceholder(m, layoutId, blockId)) {
      if (text.kind !== "text") continue;
      // A text stands where its placeholder stands.
      if ("position" in patch) text.position = plain({ ...block.position });
      // A text that still has the formatting of the sample follows it when that changes - one the author formatted differently does not.
      if ("html" in patch && text.html === applyPlaceholderStyle(oldHtml, plainParagraphs(text.html))) {
        text.html = applyPlaceholderStyle(block.html, plainParagraphs(text.html));
      }
    }
  });
}

export function removeLayoutBlock(layoutId: string, blockId: string) {
  edit("Block entfernen", (m) => {
    const layout = m.layouts[layoutId];
    if (!layout) return;
    // The texts of the pages for a placeholder that goes are texts of their own from now on.
    for (const text of textsOfPlaceholder(m, layoutId, blockId)) {
      if (text.kind === "text") delete text.placeholderOf;
    }
    delete layout.blocks[blockId];
  });
}

export async function setLayoutBlockImage(layoutId: string, blockId: string, file: File, language?: string | null) {
  const assetId = createId();
  useAssetStore.getState().setAsset(assetId, file);
  const percentRatio = percentRatioForAspect(await imageAspectRatio(file));
  edit("Bild setzen", (m) => {
    m.assets.push({ id: assetId, fileName: file.name, mimeType: file.type || "application/octet-stream" });
    const block = m.layouts[layoutId]?.blocks[blockId];
    if (block && block.kind === "image" && language && language !== defaultLanguageOf(m.languages) && m.languages.includes(language)) {
      Object.assign(block, imageAssetPatch(block, language, defaultLanguageOf(m.languages), assetId));
    } else if (block && block.kind === "image") {
      block.assetId = assetId;
      block.position = fitToAspect(block.position, percentRatio);
    } else if (block && block.kind === "list") {
      block.markerAssetId = assetId;
      block.marker = "image";
    }
  });
}

export async function setLayoutBlockVideo(layoutId: string, blockId: string, file: File): Promise<VideoUploadResult> {
  const resolved = await resolvePlayableVideo(file);
  const assetId = createId();
  useAssetStore.getState().setAsset(assetId, resolved.file);
  edit("Video setzen", (m) => {
    m.assets.push({ id: assetId, fileName: resolved.file.name, mimeType: resolved.file.type || "video/mp4" });
    const block = m.layouts[layoutId]?.blocks[blockId];
    if (block && block.kind === "video") {
      block.assetId = assetId;
      block.position = fitToAspect(block.position, percentRatioForAspect(resolved.aspect));
    }
  });
  return { playable: resolved.playable, ffmpegAttempted: resolved.ffmpegAttempted, error: resolved.error, sizeBytes: resolved.file.size };
}

/** Drops a new image block onto a page/layout in one step, already carrying the file - used by
 * dragging an image in from the Finder (see Canvas.tsx), where there's no existing block to
 * attach it to yet the way setBlockImage/setLayoutBlockImage's picker flow has. `position` is
 * treated as a starting footprint (its area and center are kept) and reshaped to the image's own
 * aspect ratio - see fitToAspect. */
export async function addImageBlockToPage(pageId: string, file: File, position: BlockPosition) {
  const assetId = createId();
  const blockId = createId();
  useAssetStore.getState().setAsset(assetId, file);
  const percentRatio = percentRatioForAspect(await imageAspectRatio(file));
  edit("Bild hinzufügen", (m) => {
    m.assets.push({ id: assetId, fileName: file.name, mimeType: file.type || "application/octet-stream" });
    pushBlock(m.pages[pageId], {
      id: blockId,
      kind: "image",
      position: fitToAspect(position, percentRatio),
      assetId,
      alt: "",
      entranceEffect: defaultEntranceEffect(),
      exitEffect: defaultExitEffect(),
    });
  });
  return blockId;
}

/** Drops several pictures onto a page in one step as a gallery (GalleryBlock) - one block, in the order of the files, centred on `position` (whose size
 * it takes: a gallery is as large as the room it is given). Returns the id of the block. See addImageBlockToPage for the one picture. */
export function addGalleryBlockToPage(pageId: string, files: File[], position: BlockPosition): string {
  const block = defaultBlockFor("gallery") as NewBlock & { kind: "gallery" };
  block.position = position;
  const assets = files.map((file) => ({ id: createId(), fileName: file.name, mimeType: file.type || "application/octet-stream" }));
  files.forEach((file, i) => useAssetStore.getState().setAsset(assets[i].id, file));
  block.items = assets.map((asset) => ({ id: createId(), assetId: asset.id, caption: "" }));
  edit("Galerie hinzufügen", (m) => {
    const page = m.pages[pageId];
    if (!page) return;
    m.assets.push(...assets);
    insertOrdered(page.blocks, block.id, block);
    syncPageTimelineEvents(page);
  });
  return block.id;
}

/**
 * Drops files that are no picture, video or sound onto a page or layout as one files block (FilesBlock) in one step, in the order of the files, centred on `position`
 * (whose size it takes). Returns the id of the block - none if not one of the files could be read.
 */
export async function addFilesBlock(container: BlockContainerRef, files: File[], position: BlockPosition): Promise<string | null> {
  const created = await filesAsAssets(files);
  if (created.length === 0) return null;
  const block = defaultBlockFor("files") as NewBlock & { kind: "files" };
  block.position = position;
  block.files = created.map(({ entry }) => entry);
  edit(tr("ui.add_files_2"), (m) => {
    m.assets.push(...created.map(({ meta }) => meta));
    if (container.kind === "page") {
      const page = m.pages[container.pageId];
      if (!page) return;
      insertOrdered(page.blocks, block.id, block);
      syncPageTimelineEvents(page);
    } else {
      pushBlock(m.layouts[container.layoutId], block);
    }
  });
  return block.id;
}

export async function addImageBlockToLayout(layoutId: string, file: File, position: BlockPosition) {
  const assetId = createId();
  const blockId = createId();
  useAssetStore.getState().setAsset(assetId, file);
  const percentRatio = percentRatioForAspect(await imageAspectRatio(file));
  edit("Bild hinzufügen", (m) => {
    m.assets.push({ id: assetId, fileName: file.name, mimeType: file.type || "application/octet-stream" });
    pushBlock(m.layouts[layoutId], {
      id: blockId,
      kind: "image",
      position: fitToAspect(position, percentRatio),
      assetId,
      alt: "",
      entranceEffect: defaultEntranceEffect(),
      exitEffect: defaultExitEffect(),
    });
  });
  return blockId;
}

/** Drops a new video block onto a page/layout in one step - see addImageBlockToPage above, same
 * shape, just for a dropped video file. */
export async function addVideoBlockToPage(
  pageId: string,
  file: File,
  position: BlockPosition,
): Promise<{ blockId: string } & VideoUploadResult> {
  const resolved = await resolvePlayableVideo(file);
  const assetId = createId();
  const blockId = createId();
  useAssetStore.getState().setAsset(assetId, resolved.file);
  edit("Video hinzufügen", (m) => {
    m.assets.push({ id: assetId, fileName: resolved.file.name, mimeType: resolved.file.type || "video/mp4" });
    const page = m.pages[pageId];
    if (!page) return;
    pushBlock(page, {
      id: blockId,
      kind: "video",
      position: fitToAspect(position, percentRatioForAspect(resolved.aspect)),
      assetId,
      autoplay: false,
      loop: false,
      muted: false,
      controls: true,
      stopPoints: [],
      entranceEffect: defaultEntranceEffect(),
      exitEffect: defaultExitEffect(),
    });
    syncPageTimelineEvents(page);
  });
  return { blockId, playable: resolved.playable, ffmpegAttempted: resolved.ffmpegAttempted, error: resolved.error, sizeBytes: resolved.file.size };
}

export async function addVideoBlockToLayout(
  layoutId: string,
  file: File,
  position: BlockPosition,
): Promise<{ blockId: string } & VideoUploadResult> {
  const resolved = await resolvePlayableVideo(file);
  const assetId = createId();
  const blockId = createId();
  useAssetStore.getState().setAsset(assetId, resolved.file);
  edit("Video hinzufügen", (m) => {
    m.assets.push({ id: assetId, fileName: resolved.file.name, mimeType: resolved.file.type || "video/mp4" });
    pushBlock(m.layouts[layoutId], {
      id: blockId,
      kind: "video",
      position: fitToAspect(position, percentRatioForAspect(resolved.aspect)),
      assetId,
      autoplay: false,
      loop: false,
      muted: false,
      controls: true,
      stopPoints: [],
      entranceEffect: defaultEntranceEffect(),
      exitEffect: defaultExitEffect(),
    });
  });
  return { blockId, playable: resolved.playable, ffmpegAttempted: resolved.ffmpegAttempted, error: resolved.error, sizeBytes: resolved.file.size };
}

/** Drops a new audio block onto a page/layout in one step, already carrying the file (see addVideoBlockToPage). */
export async function addAudioBlockToPage(pageId: string, file: File, position: BlockPosition): Promise<string> {
  const assetId = createId();
  const blockId = createId();
  useAssetStore.getState().setAsset(assetId, file);
  edit("Audio hinzufügen", (m) => {
    m.assets.push({ id: assetId, fileName: file.name, mimeType: file.type || "audio/mpeg" });
    const page = m.pages[pageId];
    if (!page) return;
    pushBlock(page, { ...audioBlockFor(blockId, assetId, position) });
    syncPageTimelineEvents(page);
  });
  return blockId;
}

export async function addAudioBlockToLayout(layoutId: string, file: File, position: BlockPosition): Promise<string> {
  const assetId = createId();
  const blockId = createId();
  useAssetStore.getState().setAsset(assetId, file);
  edit("Audio hinzufügen", (m) => {
    m.assets.push({ id: assetId, fileName: file.name, mimeType: file.type || "audio/mpeg" });
    pushBlock(m.layouts[layoutId], { ...audioBlockFor(blockId, assetId, position) });
  });
  return blockId;
}

function audioBlockFor(id: string, assetId: string, position: BlockPosition): NewBlock {
  return {
    id,
    kind: "audio",
    // The player of a sound is a bar: a dropped position (the area the file was dropped on) is made one.
    position: { x: position.x, y: position.y, width: Math.max(position.width, 30), height: 12 },
    assetId,
    autoplay: false,
    loop: false,
    appearance: "player",
    stopPoints: [],
    entranceEffect: defaultEntranceEffect(),
    exitEffect: defaultExitEffect(),
  };
}

// ---- Copy / paste (Cmd/Ctrl+C / +V - see features/editor/useCopyPaste.ts) -------------------

type PageLocation =
  | { kind: "top"; index: number }
  | { kind: "branch"; logicBlockId: string; branchId: string; index: number };

function locatePage(m: WeftModule, pageId: string): PageLocation | null {
  if (pageId in m.sequence) return { kind: "top", index: orderedKeys(m.sequence).indexOf(pageId) };
  for (const logicBlock of Object.values(m.logicBlocks)) {
    for (const branch of logicBlock.branches) {
      const branchIndex = branchPageIds(branch).indexOf(pageId);
      if (branchIndex !== -1) return { kind: "branch", logicBlockId: logicBlock.id, branchId: branch.id, index: branchIndex };
    }
  }
  return null;
}

/** Adds `block` on top of a page's/layout's stack. */
function pushBlock(container: { blocks: Record<UUID, Block> } | undefined, block: NewBlock): void {
  if (container) insertOrdered(container.blocks, block.id, block);
}

function cloneBlockWithNewId(block: Block): Block {
  return { ...structuredClone(block), id: createId() };
}

/** Nudges a pasted block a few percent down-right so it doesn't land exactly on top of the
 * block it was copied from, clamped to stay on the slide - same clamp shape as clampMove in
 * features/editor/blocks/resizeMath.ts, duplicated rather than imported so core/ doesn't reach
 * into features/. */
function offsetPosition(position: BlockPosition): BlockPosition {
  return {
    ...position,
    x: Math.min(Math.max(position.x + 3, 0), 100 - position.width),
    y: Math.min(Math.max(position.y + 3, 0), 100 - position.height),
  };
}

/**
 * Pastes a copied page right after wherever `afterPageId` currently lives (top-level sequence or
 * a branch) - copy/paste always duplicates in place next to a reference page, never at some
 * unrelated spot, so "paste" reads the same as "duplicate this page". Returns null if
 * `afterPageId` no longer exists (e.g. it was deleted between copy and paste).
 */
/** `timeline` for a copy of its page whose blocks are `idMap` (old block id -> new): the ids of events carry the id of their block. */
function remapTimeline(timeline: Page["timeline"], idMap: Map<UUID, UUID>): Page["timeline"] {
  const remap = (id: string): string => {
    let result = id;
    for (const [from, to] of idMap) result = result.split(from).join(to);
    return result;
  };
  const triggers: Page["timeline"]["triggers"] = {};
  for (const trigger of Object.values(timeline.triggers)) {
    const next = { from: remap(trigger.from), to: remap(trigger.to), delayMs: trigger.delayMs, weiter: trigger.weiter };
    triggers[`t:${next.to}`] = next;
  }
  const ends: Page["timeline"]["ends"] = {};
  for (const [id, end] of Object.entries(timeline.ends)) ends[remap(id)] = plain(end);
  // (The conditions of "Ausgelöst durch: Variable" carry the id of the event they trigger.)
  const conditions = Object.entries(timeline.conditions ?? {}).map(([id, formula]) => [remap(id), formula] as const);
  return { triggers, ends, ...(conditions.length > 0 ? { conditions: Object.fromEntries(conditions) } : {}) };
}

export function pastePageAfter(afterPageId: string, sourcePage: Page): string | null {
  const newPageId = createId();
  let inserted = false;
  edit("Folie einfügen", (m) => {
    const location = locatePage(m, afterPageId);
    if (!location) return;
    // Tracked so sourcePage.groups' own blockIds (still pointing at the *old* blocks) can be
    // remapped onto the freshly cloned ones below - a pasted page's groups need to survive the
    // copy pointing at the right (new) blocks, exactly like its quiz/video timeline events do.
    const idMap = new Map<UUID, UUID>();
    // The clones keep their `order` keys, so the pasted page stacks exactly like the original.
    const blocks: Record<UUID, Block> = {};
    for (const block of orderedValues(sourcePage.blocks)) {
      const cloned = cloneBlockWithNewId(block);
      idMap.set(block.id, cloned.id);
      blocks[cloned.id] = cloned;
    }
    const groups: BlockGroup[] = sourcePage.groups.map((group) => ({
      id: createId(),
      blockIds: group.blockIds.map((id) => idMap.get(id)).filter((id): id is UUID => id !== undefined),
    }));
    const newPage: Page = {
      id: newPageId,
      layoutId: sourcePage.layoutId,
      blocks,
      groups,
      ...(sourcePage.jump && { jump: plain(sourcePage.jump) }),
      // The triggers and "Nächste Folie" events of the copy: the same graph, the ids of the events that belong to blocks naming
      // the new blocks.
      timeline: remapTimeline(sourcePage.timeline, idMap),
    };
    syncPageTimelineEvents(newPage);
    m.pages[newPageId] = newPage;
    if (location.kind === "top") {
      insertOrdered(m.sequence, newPageId, { kind: "page", pageId: newPageId }, location.index + 1);
    } else {
      const branch = m.logicBlocks[location.logicBlockId]?.branches.find((b) => b.id === location.branchId);
      if (branch) insertOrdered(branch.pages, newPageId, {}, location.index + 1);
    }
    inserted = true;
  });
  return inserted ? newPageId : null;
}

/**
 * Pastes a copied block into a page's or layout's own block list. Silently refuses a Quiz block
 * for a layout target, since layouts can't carry interactive/graded blocks (see StaticBlock).
 */
export function pasteBlockInto(
  target: { kind: "page"; pageId: string } | { kind: "layout"; layoutId: string },
  sourceBlock: Block,
): string | null {
  if (target.kind === "layout" && isPageOnlyKind(sourceBlock.kind)) return null;
  // A placeholder only exists in a layout.
  if (target.kind === "page" && isLayoutOnlyKind(sourceBlock.kind)) return null;
  const newBlock = cloneBlockWithNewId(sourceBlock);
  // A copy of a page's text for a placeholder is a text of its own (one placeholder has one text).
  if (newBlock.kind === "text") delete newBlock.placeholderOf;
  newBlock.position = offsetPosition(newBlock.position);

  let inserted = false;
  edit("Element einfügen", (m) => {
    if (target.kind === "page") {
      const page = m.pages[target.pageId];
      if (!page) return;
      insertOrdered(page.blocks, newBlock.id, newBlock);
      syncPageTimelineEvents(page);
      // A block pasted with an Aufbau/Abbau takes its place in the chain of Weiter.
      ensureEffectTriggers(page, [newBlock.id]);
      ensureButtonTrigger(page, newBlock.id);
    } else {
      const layout = m.layouts[target.layoutId];
      if (!layout) return;
      insertOrdered(layout.blocks, newBlock.id, newBlock as StaticBlock);
    }
    inserted = true;
  });
  return inserted ? newBlock.id : null;
}

/**
 * Pastes several copied blocks (a group, or blocks that were marked together) into a page's or layout's block list, all in one undo step: new ids, a
 * small shift down-right like pasteBlockInto, the stacking order they had, and the groups that were copied with them made again around the new
 * blocks. Returns the ids of the new blocks and of the new groups (empty when nothing could be pasted: a layout takes no page-only blocks, a page no
 * placeholders).
 */
export function pasteBlocksInto(
  target: { kind: "page"; pageId: string } | { kind: "layout"; layoutId: string },
  sourceBlocks: Block[],
  sourceGroups: Pick<BlockGroup, "blockIds" | "entranceEffect" | "exitEffect">[] = [],
): { blockIds: string[]; groupIds: string[] } {
  const idMap = new Map<UUID, UUID>();
  const clones: Block[] = [];
  for (const source of sourceBlocks) {
    if (target.kind === "layout" && isPageOnlyKind(source.kind)) continue;
    if (target.kind === "page" && isLayoutOnlyKind(source.kind)) continue;
    const clone = cloneBlockWithNewId(source);
    if (clone.kind === "text") delete clone.placeholderOf;
    clone.position = offsetPosition(clone.position);
    idMap.set(source.id, clone.id);
    clones.push(clone);
  }
  if (clones.length === 0) return { blockIds: [], groupIds: [] };

  const groupIds: string[] = [];
  edit("Elemente einfügen", (m) => {
    const container = target.kind === "page" ? m.pages[target.pageId] : m.layouts[target.layoutId];
    if (!container) {
      clones.length = 0;
      return;
    }
    // They are put in one after the other, in the order they were copied in (their stacking order), on top of what is there.
    for (const clone of clones) insertOrdered(container.blocks as Record<UUID, Block>, clone.id, clone as never);
    if (target.kind !== "page") return;
    const page = m.pages[target.pageId];
    for (const group of sourceGroups) {
      const blockIds = group.blockIds.map((id) => idMap.get(id)).filter((id): id is UUID => id !== undefined);
      if (blockIds.length < 2) continue;
      const id = createId();
      page.groups.push({
        id,
        blockIds,
        ...(group.entranceEffect && { entranceEffect: plain(group.entranceEffect) }),
        ...(group.exitEffect && { exitEffect: plain(group.exitEffect) }),
      });
      groupIds.push(id);
    }
    syncPageTimelineEvents(page);
    ensureEffectTriggers(page, clones.map((c) => c.id));
    for (const clone of clones) ensureButtonTrigger(page, clone.id);
  });
  return clones.length === 0 ? { blockIds: [], groupIds: [] } : { blockIds: clones.map((c) => c.id), groupIds };
}

// ---- Custom fonts (uploaded, unlike the curated set shipped with the app - see core/fonts/) --

function deriveFontFamilyName(fileName: string, existing: CustomFont[]): string {
  const base = fileName.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || "Eigene Schriftart";
  const taken = new Set(existing.map((f) => f.family));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Uploads a font file as a document asset (same blob store as images) and makes it selectable
 * in the font-family control - see BlockPanel.tsx and richText.ts's applyFormat("fontName", …).
 * Its family name is derived from the file name, not user-chosen, since that name is also what
 * gets written into every span/font tag that uses it. */
export function addCustomFont(file: File): { id: string; family: string } {
  const fontId = createId();
  useAssetStore.getState().setAsset(fontId, file);
  const family = deriveFontFamilyName(file.name, useDocumentStore.getState().doc.content.customFonts);
  edit("Schriftart hinzufügen", (m) => {
    m.customFonts.push({ id: fontId, family, fileName: file.name, mimeType: file.type || "font/woff2" });
  });
  return { id: fontId, family };
}

/** The module's colour scheme (WeftModule.colorPalette). Adding a colour that is already in it does nothing. */
export function addPaletteColor(color: string) {
  const hex = color.toLowerCase();
  if ((useDocumentStore.getState().doc.content.colorPalette ?? []).some((c) => c.color.toLowerCase() === hex)) return;
  edit("Farbe zum Farbschema hinzufügen", (m) => {
    (m.colorPalette ??= []).push({ id: createId(), color: hex });
  });
}

export function setPaletteColor(id: string, color: string) {
  edit("Farbe im Farbschema ändern", (m) => {
    const entry = (m.colorPalette ?? []).find((c) => c.id === id);
    if (entry) entry.color = color.toLowerCase();
  });
}

/** Moves a colour of the scheme to position `toIndex` of the list without it (as the drag reordering of the lists works, see useDragReorder). */
export function movePaletteColor(id: string, toIndex: number) {
  edit("Farbe im Farbschema verschieben", (m) => {
    const list = m.colorPalette;
    if (!list) return;
    const from = list.findIndex((c) => c.id === id);
    if (from < 0) return;
    // (A list entry of the document can't be put in again as it is: it is made anew.)
    const moved = { id: list[from].id, color: list[from].color };
    list.splice(from, 1);
    list.splice(Math.min(Math.max(toIndex, 0), list.length), 0, moved);
  });
}

export function removePaletteColor(id: string) {
  edit("Farbe aus dem Farbschema entfernen", (m) => {
    if (m.colorPalette) removeWhere(m.colorPalette, (c) => c.id === id);
  });
}

// ---- JavaScript libraries for the logic blocks (WeftModule.scriptLibraries) ----

/** Adds a library - or, when one of that file name is there already, puts the new code in its place (the usual way to bring in a changed
 * file). Returns its id. */
export function addScriptLibrary(fileName: string, code: string): string {
  const name = fileName.trim() || "library.js";
  const existing = (useDocumentStore.getState().doc.content.scriptLibraries ?? []).find((library) => library.fileName === name);
  if (existing) {
    edit("JavaScript-Bibliothek ersetzen", (m) => {
      const library = m.scriptLibraries?.find((l) => l.id === existing.id);
      if (library) library.code = code;
    });
    return existing.id;
  }
  const id = createId();
  edit("JavaScript-Bibliothek hinzufügen", (m) => {
    // (Not `(m.scriptLibraries ??= []).push(...)`: the value of that is the plain array that was put in, not the list of the document - the push would be lost.)
    if (!m.scriptLibraries) m.scriptLibraries = [];
    m.scriptLibraries.push({ id, fileName: name, code });
  });
  return id;
}

export function removeScriptLibrary(id: string) {
  edit("JavaScript-Bibliothek entfernen", (m) => {
    if (m.scriptLibraries) removeWhere(m.scriptLibraries, (l) => l.id === id);
  });
}

/** Moves a library to position `toIndex` of the list without it (the order is the order they are run in: one may need another). */
export function moveScriptLibrary(id: string, toIndex: number) {
  edit("JavaScript-Bibliothek verschieben", (m) => {
    const list = m.scriptLibraries;
    if (!list) return;
    const from = list.findIndex((l) => l.id === id);
    if (from < 0) return;
    // (A list entry of the document can't be put in again as it is: it is made anew.)
    const moved = { id: list[from].id, fileName: list[from].fileName, code: list[from].code };
    list.splice(from, 1);
    list.splice(Math.min(Math.max(toIndex, 0), list.length), 0, moved);
  });
}

export function removeCustomFont(id: string) {
  edit("Schriftart entfernen", (m) => {
    removeWhere(m.customFonts, (f) => f.id === id);
  });
}
