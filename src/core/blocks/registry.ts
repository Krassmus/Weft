import { tr } from "../i18n/tr";
import { actionEventSpec, conditionEventSpec, effectEventSpecs, pageEventLooks } from "./pageEvents";
import type { EffectEventSpec, EffectPhase } from "./pageEvents";
import type { ActionEffect, ActionEffectType, Block, TimelineEventType } from "../types";
import type { BlockDescriptor, EventTypeLook, FieldSpec, HtmlField, ListField, OwnEventSpec, TaskSpec, TextField } from "./types";
import { audioBlock } from "./audio/descriptor";
import { buttonBlock } from "./button/descriptor";
import { checkerBlock } from "./checker/descriptor";
import { clozeBlock } from "./cloze/descriptor";
import { filesBlock } from "./files/descriptor";
import { galleryBlock } from "./gallery/descriptor";
import { imageSliderBlock } from "./imageslider/descriptor";
import { iframeBlock } from "./iframe/descriptor";
import { imageBlock } from "./image/descriptor";
import { languageBlock } from "./language/descriptor";
import { linkBlock } from "./link/descriptor";
import { listBlock } from "./list/descriptor";
import { matchingBlock } from "./matching/descriptor";
import { placeholderBlock } from "./placeholder/descriptor";
import { progressBlock } from "./progress/descriptor";
import { quizBlock } from "./quiz/descriptor";
import { revealerBlock } from "./revealer/descriptor";
import { solutionBlock } from "./solution/descriptor";
import { tableBlock } from "./table/descriptor";
import { sortBlock } from "./sort/descriptor";
import { arrowBlock } from "./arrow/descriptor";
import { codeBlock } from "./code/descriptor";
import { scriptBlock } from "./script/descriptor";
import { shapeBlock } from "./shape/descriptor";
import { texBlock } from "./tex/descriptor";
import { textBlock } from "./text/descriptor";
import { videoBlock } from "./video/descriptor";

/**
 * Every kind of block that describes itself (see BlockDescriptor), by its kind. The stations that treat all blocks alike ask here; a kind that is
 * not in it yet is still known to them by hand - what they know by hand about the kinds that have not been moved here is below.
 */
const descriptors = new Map<string, BlockDescriptor<never>>();
/** What eventLookOf has gathered from the descriptors (made anew once a kind is registered). */
let eventLooks: Map<TimelineEventType, EventTypeLook> | undefined;

export function registerBlock<B extends Block>(descriptor: BlockDescriptor<B>): void {
  descriptors.set(descriptor.kind, descriptor as unknown as BlockDescriptor<never>);
  eventLooks = undefined;
}

registerBlock(solutionBlock);
registerBlock(galleryBlock);
registerBlock(imageSliderBlock);
registerBlock(iframeBlock);
registerBlock(linkBlock);
registerBlock(progressBlock);
registerBlock(languageBlock);
registerBlock(checkerBlock);
registerBlock(buttonBlock);
registerBlock(textBlock);
registerBlock(listBlock);
registerBlock(tableBlock);
registerBlock(clozeBlock);
registerBlock(quizBlock);
registerBlock(revealerBlock);
registerBlock(matchingBlock);
registerBlock(sortBlock);
registerBlock(imageBlock);
registerBlock(videoBlock);
registerBlock(audioBlock);
registerBlock(filesBlock);
registerBlock(shapeBlock);
registerBlock(arrowBlock);
registerBlock(codeBlock);
registerBlock(texBlock);
registerBlock(scriptBlock);
registerBlock(placeholderBlock);

/** The descriptor of a kind, if it has one. */
export function descriptorOf<B extends Block>(block: B): BlockDescriptor<B> | undefined;
export function descriptorOf(kind: string): BlockDescriptor | undefined;
export function descriptorOf(kindOrBlock: string | Block): BlockDescriptor | undefined {
  const kind = typeof kindOrBlock === "string" ? kindOrBlock : kindOrBlock.kind;
  return descriptors.get(kind) as unknown as BlockDescriptor | undefined;
}

export function describedKinds(): string[] {
  return [...descriptors.keys()];
}

/** The fields of a block's kind that the descriptor describes, by name (none for a kind without a descriptor). */
export function fieldsOf(block: Block): [string, FieldSpec][] {
  return Object.entries(descriptorOf(block)?.fields ?? {}) as [string, FieldSpec][];
}

// The kinds that have not been moved to a descriptor yet and have the events of a quiz / cannot be in a layout.
const TASK_KINDS_BY_HAND = new Set<string>();
const PAGE_ONLY_KINDS_BY_HAND = new Set<string>();

/** Whether the block has the events of a quiz in the page's graph: the first answer, submitted, and submitted right / wrong. */
export function isTaskBlock(block: { kind: string }): boolean {
  return TASK_KINDS_BY_HAND.has(block.kind) || !!descriptorOf(block.kind)?.task;
}

/** What the events of a task block are called, if its kind describes it (the other kinds name them by hand). */
export function taskSpecOf(block: { kind: string }): TaskSpec | undefined {
  return descriptorOf(block.kind)?.task;
}

/** The kinds of Aktionseffekt a block can have: move, shake and blink (every block), and those its kind adds (a code block: highlight). */
export const COMMON_ACTION_EFFECT_TYPES: ActionEffectType[] = ["move", "shake", "blink"];
export function actionEffectTypesOf(block: { kind: string }): ActionEffectType[] {
  return [...COMMON_ACTION_EFFECT_TYPES, ...(descriptorOf(block.kind)?.actionEffectTypes ?? [])];
}

/** An event of a block that is its own (see OwnEventSpec), as it is now: its node's id, and for an event of an item the item. */
export interface OwnEvent {
  spec: OwnEventSpec;
  id: string;
  /** What the timeline calls it now. */
  timelineType: TimelineEventType;
  itemId?: string;
  /** The place of the item in its list. */
  index?: number;
  /** The item itself. */
  item?: Record<string, unknown>;
}

/** Whether the block is on a page (its events are the page's) or in a layout (a block of the layout has no events of its own per page). */
export type Where = { onPage: boolean };

/** The events of a task - the first answer, submitted, and submitted right / wrong - which every kind with a `task` has the same ones of; the words are the
 * descriptor's (TaskSpec). `key` names them in taskEventId. */
function taskEventSpecs(task: TaskSpec): OwnEventSpec<Block>[] {
  return [
    {
      key: "fill",
      idPrefix: "quiz-fill",
      graphKind: "quiz-fill",
      timelineType: "quiz-fill-start",
      triggerable: false,
      cliAlias: "quiz-fill",
      label: () => tr(task.labels.fill),
      looks: { "quiz-fill-start": { label: () => tr("ui.fill_in"), hint: () => tr("ui.happens_as_soon_as_the_learner_2"), icon: "cursor", color: "violet", byLearner: true } },
    },
    {
      key: "submit",
      idPrefix: "quiz-submit",
      graphKind: "quiz-submit",
      timelineType: "quiz-submit",
      triggerable: false,
      cliAlias: "quiz-submit",
      label: () => tr(task.labels.submit),
      looks: { "quiz-submit": { label: () => tr("ui.quiz_submitted"), hint: () => tr("ui.happens_as_soon_as_the_quiz"), icon: "accept", color: "violet", byLearner: true } },
    },
    {
      key: "correct",
      idPrefix: "quiz-submit",
      idSuffix: "richtig",
      graphKind: "quiz-submit",
      timelineType: "quiz-submit-correct",
      triggerable: false,
      cliAlias: "quiz-correct",
      label: () => tr(task.labels.correct),
      looks: { "quiz-submit-correct": { label: () => tr("ui.quiz_submitted"), hint: () => tr("ui.happens_as_soon_as_the_quiz_2"), icon: "accept", color: "violet", byLearner: true } },
    },
    {
      // (Its own icon, not the checkmark of "richtig": the two outcome lanes should read apart from each other at a glance, not just by their label.)
      key: "incorrect",
      idPrefix: "quiz-submit",
      idSuffix: "falsch",
      graphKind: "quiz-submit",
      timelineType: "quiz-submit-incorrect",
      triggerable: false,
      cliAlias: "quiz-incorrect",
      label: () => tr(task.labels.incorrect),
      looks: { "quiz-submit-incorrect": { label: () => tr("ui.quiz_submitted"), hint: () => tr("ui.happens_as_soon_as_the_quiz_3"), icon: "decline", color: "violet", byLearner: true } },
    },
  ];
}

// (The ids of a task's events do not depend on the kind: one list of them for the ids.)
const TASK_EVENT_KEYS = ["fill", "submit", "correct", "incorrect"] as const;

/** The id of the node of an event of a task: the first answer, submitted, submitted right, submitted wrong. */
export function taskEventId(key: (typeof TASK_EVENT_KEYS)[number], blockId: string): string {
  const spec = taskEventSpecs({ labels: {} as never, cliNames: {} as never }).find((candidate) => candidate.key === key);
  if (!spec) throw new Error(`A task has no event "${key}".`);
  return `${spec.idPrefix}:${blockId}${spec.idSuffix ? `:${spec.idSuffix}` : ""}`;
}

function expandOwnEvents(spec: OwnEventSpec<Block>, block: Block, where: Where, events: OwnEvent[]): void {
  const idOf = (itemId?: string) => `${spec.idPrefix}:${block.id}${itemId !== undefined ? `:${itemId}` : ""}${spec.idSuffix ? `:${spec.idSuffix}` : ""}`;
  const typeOf = (): TimelineEventType => (typeof spec.timelineType === "function" ? spec.timelineType(block) : spec.timelineType);
  if (spec.perItem) {
    const items = ((block as unknown as Record<string, (Record<string, unknown> & { id: string })[] | undefined>)[spec.perItem]) ?? [];
    items.forEach((item, index) => {
      if (spec.exists && !spec.exists(block, where, item)) return;
      events.push({ spec: spec as unknown as OwnEventSpec, id: idOf(item.id), timelineType: typeOf(), itemId: item.id, index, item });
      for (const companion of spec.companions ?? []) {
        if (companion.exists && !companion.exists(block, where, item)) continue;
        const own = `${companion.idPrefix}:${block.id}:${item.id}${companion.idSuffix ? `:${companion.idSuffix}` : ""}`;
        events.push({ spec: companion as unknown as OwnEventSpec, id: own, timelineType: typeof companion.timelineType === "function" ? companion.timelineType(block) : companion.timelineType, itemId: item.id, index, item });
      }
    });
  } else if (!spec.exists || spec.exists(block, where)) events.push({ spec: spec as unknown as OwnEventSpec, id: idOf(), timelineType: typeOf() });
}

/** The events of its own that `block` has now: in the order of its descriptor, an event of items in the order of the items (each with the events that
 * follow it), then the events of its task, if it has one. None for a kind without. */
export function ownEventsOf(block: Block, where: Where): OwnEvent[] {
  const events: OwnEvent[] = [];
  const descriptor = descriptorOf(block);
  for (const spec of (descriptor?.events ?? []) as OwnEventSpec<Block>[]) expandOwnEvents(spec, block, where, events);
  if (descriptor?.task) for (const spec of taskEventSpecs(descriptor.task)) expandOwnEvents(spec, block, where, events);
  return events;
}

/** An Aufbau or an Abbau, of a block or of a group, that is there now (see EffectEventSpec). */
export interface EffectEvent {
  phase: EffectPhase;
  id: string;
  spec: EffectEventSpec;
}

/** The id of the Aufbau or the Abbau of a block (`of: "block"`) or of a group. */
export function effectEventId(of: "block" | "group", phase: EffectPhase, id: string): string {
  return `${effectEventSpecs[phase][of].idPrefix}:${id}`;
}

/** The Aufbau and the Abbau a block has now, in this order: each unless its effect is "off" - the Aufbau also not where an event of the block's own stands in for
 * it (see replacesEntrance). */
export function effectEventsOf(block: Block, where: Where): EffectEvent[] {
  const events: EffectEvent[] = [];
  if (block.entranceEffect.type !== "off" && !replacesEntrance(block, where)) events.push({ phase: "entrance", id: effectEventId("block", "entrance", block.id), spec: effectEventSpecs.entrance.block });
  if (block.exitEffect.type !== "off") events.push({ phase: "exit", id: effectEventId("block", "exit", block.id), spec: effectEventSpecs.exit.block });
  return events;
}

/** The Aufbau and the Abbau a group has now (an effect it does not have, or has "off", gives no event). */
export function groupEffectEventsOf(group: { id: string; entranceEffect?: { type: string } | null; exitEffect?: { type: string } | null }): EffectEvent[] {
  const events: EffectEvent[] = [];
  if (group.entranceEffect && group.entranceEffect.type !== "off") events.push({ phase: "entrance", id: effectEventId("group", "entrance", group.id), spec: effectEventSpecs.entrance.group });
  if (group.exitEffect && group.exitEffect.type !== "off") events.push({ phase: "exit", id: effectEventId("group", "exit", group.id), spec: effectEventSpecs.exit.group });
  return events;
}

/** What the timeline calls the Aufbau and the Abbau of blocks and of groups (a trigger can make each happen). */
export function triggerableEffectEventTypes(): TimelineEventType[] {
  return (["entrance", "exit"] as const).flatMap((phase) => [effectEventSpecs[phase].block.timelineType, effectEventSpecs[phase].group.timelineType]);
}

/** The id of an Aktionseffekt of a block. */
export function actionEventId(blockId: string, effectId: string): string {
  return `${actionEventSpec.idPrefix}:${blockId}:${effectId}`;
}

/** The block and the effect an id of an Aktionseffekt names (none: it is another event's). */
export function parseActionEventId(id: string): { blockId: string; effectId: string } | null {
  const match = new RegExp(`^${actionEventSpec.idPrefix}:([^:]+):([^:]+)$`).exec(id);
  return match ? { blockId: match[1], effectId: match[2] } : null;
}

/** The Aktionseffekte a block has now, each as the event it is: only a block of a page has them. */
export function actionEventsOf(block: Block, where: Where): { id: string; effect: ActionEffect; timelineType: TimelineEventType }[] {
  if (!where.onPage) return [];
  return (block.actionEffects ?? []).map((effect) => ({ id: actionEventId(block.id, effect.id), effect, timelineType: actionEventSpec.timelineTypes[effect.type] }));
}

/** What the timeline calls the Aktionseffekte (a trigger can make each happen). */
export function triggerableActionEventTypes(): TimelineEventType[] {
  return Object.values(actionEventSpec.timelineTypes);
}

/** The id of the condition that triggers the event `targetId` (see PageTimeline.conditions). */
export function conditionEventId(targetId: string): string {
  return `${conditionEventSpec.idPrefix}:${targetId}`;
}

export function isConditionEventId(id: string): boolean {
  return id.startsWith(`${conditionEventSpec.idPrefix}:`);
}

/** Whether an event is one that stands in the chain of Weiter a drag in the graph can reorder: an Aufbau or an Abbau of a block, an Aktionseffekt, an item of a list. */
export function isReorderableEventId(id: string): boolean {
  const prefixes = [effectEventSpecs.entrance.block.idPrefix, effectEventSpecs.exit.block.idPrefix, actionEventSpec.idPrefix, descriptorOf("list")?.events?.find((spec) => spec.key === "item")?.idPrefix ?? "list-item"];
  return prefixes.some((prefix) => id.startsWith(`${prefix}:`));
}

/** The short names `weft edit` knows events by (OwnEventSpec.cliAlias, and those of the Aufbau, the Abbau and the Aktionseffekte), each with how the id is made of
 * what follows the name: `blockOf` gives the id of the block a name, an alias or an id stands for. */
function eventAliases(): Map<string, (rest: string, blockOf: (ref: string) => string) => string> {
  const aliases = new Map<string, (rest: string, blockOf: (ref: string) => string) => string>();
  const specs: OwnEventSpec<Block>[] = describedKinds().flatMap((kind) => (descriptorOf(kind)?.events ?? []) as OwnEventSpec<Block>[]);
  specs.push(...taskEventSpecs({ labels: {} as never, cliNames: {} as never }));
  // (An event that follows another of the same item - the video going on after a time mark - is an event of items like it.)
  for (const { spec, perItem } of specs.flatMap((candidate) => [candidate, ...(candidate.companions ?? [])].map((spec) => ({ spec, perItem: candidate.perItem })))) {
    const alias = spec.cliAlias;
    if (!alias || aliases.has(alias)) continue;
    const suffix = spec.idSuffix ? `:${spec.idSuffix}` : "";
    aliases.set(alias, (rest, blockOf) => {
      if (!perItem) return `${spec.idPrefix}:${blockOf(rest)}${suffix}`;
      const [block, item] = rest.split(":");
      return `${spec.idPrefix}:${blockOf(block)}${item === undefined ? "" : `:${item}`}${suffix}`;
    });
  }
  for (const phase of ["entrance", "exit"] as const) {
    aliases.set(effectEventSpecs[phase].block.cliAlias, (rest, blockOf) => effectEventId("block", phase, blockOf(rest)));
    aliases.set(effectEventSpecs[phase].group.cliAlias, (rest) => effectEventId("group", phase, rest));
  }
  aliases.set(actionEventSpec.cliAlias, (rest, blockOf) => {
    const [block, effect] = rest.split(":");
    return actionEventId(blockOf(block), effect);
  });
  return aliases;
}

/** The names `weft edit` knows events by, as the names before the colon (`entrance`, `click`, `quiz-correct`, ...). */
export function eventAliasNames(): string[] {
  return [...eventAliases().keys()];
}

/** The id of the event the short name `alias` and what follows it name (`entrance:<Block>`: alias "entrance", rest the block) - none if the name is not one
 * of the events' (the caller then takes the whole as an id). */
export function eventIdOfAlias(alias: string, rest: string, blockOf: (ref: string) => string): string | undefined {
  return eventAliases().get(alias)?.(rest, blockOf);
}

/** The id of the node of an event of a kind of block that is its own: `key` names it among the events of the kind. */
export function ownEventId(kind: string, key: string, blockId: string, itemId?: string): string {
  const spec = descriptorOf(kind)?.events?.find((candidate) => candidate.key === key) ?? descriptorOf(kind)?.events?.flatMap((candidate) => candidate.companions ?? []).find((candidate) => candidate.key === key);
  if (!spec) throw new Error(`The kind "${kind}" has no event "${key}".`);
  return `${spec.idPrefix}:${blockId}${itemId === undefined ? "" : `:${itemId}`}${spec.idSuffix ? `:${spec.idSuffix}` : ""}`;
}

/** Whether an event of its own stands in for the Aufbau of the block (a logic block has none; a list whose items appear one by one has the items'). */
export function replacesEntrance(block: Block, where: Where): boolean {
  return ((descriptorOf(block)?.events ?? []) as OwnEventSpec<Block>[]).some((spec) => !!spec.replacesEntrance?.(block, where));
}

/** What the timeline calls the events of its own that a trigger can make happen (the editor offers them as targets). */
export function triggerableOwnEventTypes(): TimelineEventType[] {
  const types = describedKinds().flatMap((kind) =>
    (descriptorOf(kind)?.events ?? []).filter((spec) => spec.triggerable).flatMap((spec) => spec.timelineTypes ?? (typeof spec.timelineType === "string" ? [spec.timelineType] : [])),
  );
  return [...new Set(types)];
}

/** How the editor shows an event of a type that a kind of block gives its page (its standard title, what the panel says, its icon): from the descriptors, the
 * events of tasks included, and the events of the page (pageEvents.ts: Aufbau, Abbau, Aktionseffekte, the condition of a variable). None for what the editor draws itself ("Start der Folie", "Nächste Folie"). */
export function eventLookOf(type: TimelineEventType): EventTypeLook | undefined {
  if (!eventLooks) {
    eventLooks = new Map();
    const specs: OwnEventSpec<Block>[] = describedKinds().flatMap((kind) => (descriptorOf(kind)?.events ?? []) as OwnEventSpec<Block>[]);
    specs.push(...taskEventSpecs({ labels: {} as never, cliNames: {} as never }));
    for (const spec of specs) for (const each of [spec, ...(spec.companions ?? [])]) for (const [looked, look] of Object.entries(each.looks)) eventLooks.set(looked as TimelineEventType, look);
  }
  return eventLooks.get(type) ?? pageEventLooks[type];
}
/** Whether nothing of a kind is seen or read when a slide is played (it has no Aufbau or Abbau, is not in the reading order or the cover's picture). */
export function isInvisibleKind(kind: string): boolean {
  return !!descriptorOf(kind)?.invisible;
}

/** Whether a kind cannot be in a layout (it holds a state, or needs an answer). */
export function isPageOnlyKind(kind: string): boolean {
  return PAGE_ONLY_KINDS_BY_HAND.has(kind) || !!descriptorOf(kind)?.placement.pageOnly;
}

/** Whether a kind exists only in a layout (a placeholder is the slot the slides of the layout fill). */
export function isLayoutOnlyKind(kind: string): boolean {
  return !!descriptorOf(kind)?.placement.layoutOnly;
}

/** The lists of a block that describes itself, by name. */
export function listFieldsOf(block: Block): [string, ListField][] {
  return fieldsOf(block).filter((entry): entry is [string, ListField] => entry[1].type === "list");
}

/** The name of the field of an item of a list that holds its words (the one translatable text), if it has one. */
export function itemTextName(list: ListField): string | undefined {
  return Object.entries(list.item).find((entry): entry is [string, TextField | HtmlField] => (entry[1].type === "text" || entry[1].type === "html") && !!entry[1].translatable)?.[0];
}

/** The key of a BlockTranslation the words of the items of a list are kept under. */
export function itemsKeyOf(list: ListField): "items" | "options" {
  return list.translationKey ?? "items";
}

/** Whether the words of the items of any list of the block are HTML (formatted), not plain texts. */
export function itemsAreHtml(block: Block): boolean {
  return listFieldsOf(block).some(([, spec]) => itemTextIsHtml(spec));
}

/** Whether the words of an item of the list are HTML (formatted), not a plain text. */
export function itemTextIsHtml(list: ListField): boolean {
  const name = itemTextName(list);
  return !!name && list.item[name].type === "html";
}

type Items = { id: string }[];

/** The ids of the assets (files of the module) a block that describes itself uses: in its own fields and in the items of its lists. */
export function assetIdsOfFields(block: Block): string[] {
  const record = block as unknown as Record<string, unknown>;
  const ids: unknown[] = [];
  for (const [name, spec] of fieldsOf(block)) {
    if (spec.type === "asset") {
      if (!spec.usedWhen || record[spec.usedWhen.field] === spec.usedWhen.is) {
        ids.push(record[name]);
        // (A file of a language's own.)
        if (spec.translatable) for (const translation of Object.values((record.translations as Record<string, Record<string, unknown>> | undefined) ?? {})) ids.push(translation[name]);
      }
    }
    else if (spec.type === "list") {
      for (const item of (record[name] as Record<string, unknown>[] | undefined) ?? []) {
        for (const [itemName, itemSpec] of Object.entries(spec.item)) {
          if (itemSpec.type === "asset" && (!itemSpec.usedWhen || item[itemSpec.usedWhen.field] === itemSpec.usedWhen.is)) ids.push(item[itemName]);
        }
      }
    }
  }
  return ids.filter((id): id is string => typeof id === "string" && id !== "");
}

type Flag = "shown" | "variables";

const escapeText = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One text of a block in every language: as the block has it and as each translation has it. `html`: they are HTML (a formatted text: where there is no
 * formatting its plain words, escaped) - else plain texts. */
export interface Wording {
  own: string;
  translated: string[];
  html: boolean;
}

function wordingsWith(block: Block, flag: Flag): Wording[] {
  const record = block as unknown as Record<string, unknown>;
  const translations = Object.values((record.translations as Record<string, Record<string, unknown>> | undefined) ?? {});
  const wordings: Wording[] = [];
  for (const [name, spec] of fieldsOf(block)) {
    if (spec.type === "text" && spec[flag]) {
      const key = spec.translationKey || name;
      if (spec.formatted) {
        // (The formatted words where there are some, else the plain ones, escaped - in each language.)
        wordings.push({
          own: (record[spec.formatted] as string | undefined) ?? escapeText((record[name] as string | undefined) ?? ""),
          translated: translations.flatMap((t) => (typeof t.html === "string" ? [t.html] : typeof t[key] === "string" ? [escapeText(t[key] as string)] : [])),
          html: true,
        });
      } else {
        wordings.push({ own: (record[name] as string | undefined) ?? "", translated: translations.flatMap((t) => (typeof t[key] === "string" ? [t[key] as string] : [])), html: false });
      }
    } else if (spec.type === "html" && spec[flag]) {
      const key = spec.translationKey ?? "html";
      wordings.push({
        own: (record[name] as string | undefined) ?? "",
        translated: translations.flatMap((t) => (typeof t[key] === "string" ? [t[key] as string] : [])),
        html: true,
      });
    } else if (spec.type === "list") {
      const textName = itemTextName(spec);
      if (!textName || !(spec.item[textName] as TextField | HtmlField)[flag]) continue;
      const html = itemTextIsHtml(spec);
      for (const item of (record[name] as (Items[number] & Record<string, unknown>)[] | undefined) ?? []) {
        wordings.push({
          own: (item[textName] as string | undefined) ?? "",
          translated: translations.flatMap((t) => {
            const words = (t[itemsKeyOf(spec)] as Record<string, string> | undefined)?.[item.id];
            return typeof words === "string" ? [words] : [];
          }),
          html,
        });
      }
    }
  }
  return wordings;
}

/**
 * The texts of a block that the learner sees (the fields marked `shown`, and those of the items of its lists), each as the block's own wording and
 * every other language's - for a block without a descriptor none.
 */
export function shownWordings(block: Block): Wording[] {
  return wordingsWith(block, "shown");
}

/** The texts of a block in which the player puts in the values of variables for placeholders (the fields marked `variables`): as `shownWordings`. */
export function variableWordings(block: Block): Wording[] {
  return wordingsWith(block, "variables");
}

/**
 * The texts of a block that `weft text export` lists: its translatable text fields that say what they are (`cli`), in the order of the descriptor. `html`:
 * the value is HTML (a formatted text, or its plain words escaped), else a plain text.
 */
export function exportedTexts(block: Block): { name: string; key: string; part: string; role: string; value: string; html: boolean; formatted?: string; blanks?: boolean }[] {
  const record = block as unknown as Record<string, unknown>;
  return fieldsOf(block).flatMap(([name, spec]) => {
    // (A formatted text that is only HTML: its translation is `html` too.)
    if (spec.type === "html") {
      if (!spec.translatable || !spec.cli) return [];
      return [{ name, key: spec.translationKey ?? "html", part: spec.cli.part, role: spec.cli.role, value: (record[name] as string | undefined) ?? "", html: true, formatted: undefined, blanks: spec.blanks }];
    }
    if (spec.type !== "text" || !spec.translatable || !spec.cli) return [];
    const plain = (record[name] as string | undefined) ?? "";
    const value = spec.formatted ? ((record[spec.formatted] as string | undefined) ?? escapeText(plain)) : plain;
    return [{ name, key: spec.translationKey ?? name, part: spec.cli.part, role: spec.cli.role, value, html: !!spec.formatted, formatted: spec.formatted }];
  });
}

/** The texts of the items of a block's lists that `weft text export` lists: one for every item that has a caption-like text, with the number of the item. */
export function exportedItemTexts(block: Block): { list: string; itemId: string; part: string; role: string; value: string; html: boolean }[] {
  const record = block as unknown as Record<string, unknown>;
  return listFieldsOf(block).flatMap(([name, spec]) => {
    const textName = itemTextName(spec);
    if (!textName || !spec.cliRole) return [];
    const items = (record[name] as (Items[number] & Record<string, unknown>)[] | undefined) ?? [];
    return items.map((item, index) => ({ list: name, itemId: item.id, part: spec.cliPart ?? "item", role: spec.cliRole!(index + 1, item), value: (item[textName] as string | undefined) ?? "", html: itemTextIsHtml(spec) }));
  });
}
