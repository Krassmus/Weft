import { createId } from "../../id";
import type { ImageSliderItem, MatchItem, QuizOption, SortItem } from "../../types";
import { safeLinkUrl } from "../../document/linkUrl";
import { box, round } from "./builder";
import type { Box, Builder, Draft } from "./builder";
import { escapeHtml, hexColor, lineHtml, plain, richHtml, richParts } from "./html";
import { gridOfHtmlTable, headersOfHtmlTable, tableOfGrid } from "../../document/table";
import { list, nodeOf, num, obj, str, typeName } from "./package";
import type { H5pNode, Params } from "./package";

/**
 * The content types of H5P as pieces for pages. An atom says how much room it wants and puts its blocks into the room it gets; a content type that is
 * several things (a set of questions, a column, cards) is several atoms. Where the atoms go is the business of flow.ts (one after the other, onto as many
 * pages as it takes) - or of the slide or video they come from, which says itself where.
 */
export interface Atom {
  /** Something the learner does: it gets a page of its own, with all the room left. */
  task?: boolean;
  /** A heading, written above it when it begins a page. */
  title?: string;
  /** It begins a new page. */
  fresh?: boolean;
  /** The room it wants (percent of the slide's height) when it is `width` percent wide. */
  height(width: number): number;
  place(page: Draft, at: Box): void;
  /** It makes pages of its own (a video or a presentation inside something else); `height` and `place` are not used then. */
  pages?: () => void;
}

/** The title of a content, unless it is the one the editor of H5P made up. */
export function realTitle(node: H5pNode): string {
  const title = plain(node.metadata?.title ?? "").trim();
  return !title || /^untitled\b/i.test(title) || title === typeName(node.library) ? "" : title;
}

/** A heading, unless the text below it begins with the very same words (H5P often names a task after its question). */
function heading(title: string | undefined, text: string): string | undefined {
  const bare = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return title && !bare(plain(text)).startsWith(bare(title)) ? title : undefined;
}

/** The same order for the same words, but not the one of the file - which for some types says which answer is the right one. */
export function shuffled<T>(items: T[], seed: string): T[] {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619) >>> 0;
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = (state >>> 8) % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  // (An order that came out as it was would give the answer away just as much.)
  if (out.length > 1 && out.every((item, i) => item === items[i])) out.push(out.shift()!);
  return out;
}

/** `*Berlin*`, `*Berlin/Bonn:a tip*` (H5P) as `[[Berlin|Bonn]]` (Weft). */
export function blanks(source: string, alternatives = true): { text: string; answers: string[]; tips: boolean } {
  const answers: string[] = [];
  let tips = false;
  const text = source.replace(/\*((?:[^*<]|<[^>]*>)+?)\*/g, (whole, inner: string) => {
    const [words, ...rest] = inner.replace(/<[^>]*>/g, "").split(":");
    if (rest.length > 0) tips = true;
    const clean = words.split(/\\[+-]/)[0].replace(/[[\]|]/g, "");
    const all = (alternatives ? clean.split("/") : [clean]).map((a) => a.trim()).filter(Boolean);
    if (all.length === 0) return whole;
    answers.push(all[0]);
    return `[[${all.join("|")}]]`;
  });
  return { text, answers, tips };
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

// ---- simple things --------------------------------------------------------------------------------------------------------------------------

/** A text; a long one comes as several atoms that can go onto several pages. */
/** A table of a rich text (as richParts writes it) as a table block, still without its place; null where there is none to be made. */
export function tableBlockOf(html: string, size: number) {
  const grid = gridOfHtmlTable(html);
  if (!grid) return null;
  const { columns, rows, cells } = tableOfGrid(grid);
  return { kind: "table" as const, columns, rows, cells, tableStyle: "grid" as const, ...headersOfHtmlTable(html), fontSize: size };
}

/** The table of a rich text that is nothing else; null for any other text. */
export function onlyTable(source: string, size: number) {
  const parts = richParts(source, { size });
  return parts.length === 1 && parts[0].startsWith("<table") ? tableBlockOf(parts[0], size) : null;
}

function tableAtom(b: Builder, table: NonNullable<ReturnType<typeof tableBlockOf>>, size: number, title?: string): Atom {
  const total = table.columns.reduce((sum, column) => sum + column.width, 0);
  return {
    title,
    // About as high as its rows; a table that wants more than a page scrolls.
    height: (width) =>
      Math.min(
        70,
        table.rows.reduce((sum, row) => {
          const inRow = table.cells.filter((cell) => cell.row === row.id);
          const lines = inRow.map((cell) => {
            const share = (table.columns.find((column) => column.id === cell.column)?.width ?? 1) / total;
            return b.textHeight(`<p>${cell.html || "&nbsp;"}</p>`, Math.max(4, width * share - 1.2 * size), size);
          });
          return sum + Math.max(b.vertical(1.3 * size), ...lines) + b.vertical(0.8 * size);
        }, 1),
      ),
    place: (page, at) => void page.add({ ...table, position: at }),
  };
}

export function textAtoms(b: Builder, source: string, size: number, title = "", color?: string): Atom[] {
  const parts = richParts(source, { size, color });
  const atoms: Atom[] = [];
  let chunk: string[] = [];
  const room = 62;
  const push = () => {
    if (chunk.length === 0) return;
    const html = chunk.join("");
    atoms.push({
      title: atoms.length === 0 ? title : undefined,
      height: (width) => b.textHeight(html, width, size),
      place: (page, at) => void page.add({ kind: "text", position: at, html }),
    });
    chunk = [];
  };
  for (const part of parts) {
    // A table is a block of its own.
    const table = part.startsWith("<table") ? tableBlockOf(part, size) : null;
    if (table) {
      push();
      atoms.push(tableAtom(b, table, size, atoms.length === 0 ? title : undefined));
      continue;
    }
    if (chunk.length > 0 && b.textHeight([...chunk, part].join(""), 88, size) > room) push();
    chunk.push(part);
  }
  push();
  return atoms;
}

export function imageAtom(b: Builder, params: Params, title = ""): Atom[] {
  const asset = b.asset(params.file, "image");
  if (!asset) return [];
  const alt = plain(str(params.alt) || str(params.title));
  return [
    {
      title,
      height: (width) => Math.min(62, asset.width && asset.height ? b.vertical((width * asset.height) / asset.width) : 50),
      place: (page, at) => void b.image(page, at, asset, alt),
    },
  ];
}

/** The address a video of a platform is embedded with; null: a file somewhere. */
function embedAddress(url: string): string | null {
  const youtube = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/.exec(url);
  if (youtube) return `https://www.youtube-nocookie.com/embed/${youtube[1]}`;
  const vimeo = /vimeo\.com\/(?:video\/)?(\d+)/.exec(url);
  return vimeo ? `https://player.vimeo.com/video/${vimeo[1]}` : null;
}

export function videoSource(b: Builder, files: unknown): { assetId: string } | { url: string } | null {
  const all = list(files).map(obj);
  const isOutside = (f: Params) => /^(https?:)?\/\//i.test(str(f.path));
  const fetched = all.find((f) => b.downloads.has(str(f.path).replace(/^\/\//, "https://")));
  const outside = all.find(isOutside);
  const inside = fetched ?? all.find((f) => !isOutside(f) && str(f.path));
  if (inside) {
    const asset = b.asset(inside, "video");
    if (asset) return { assetId: asset.id };
  }
  if (!outside) return null;
  const url = str(outside.path).replace(/^\/\//, "https://");
  return { url: embedAddress(url) ?? url };
}

export function videoAtom(b: Builder, files: unknown, title = ""): Atom[] {
  const source = videoSource(b, files);
  if (!source) return [];
  const height = (width: number) => Math.min(66, b.vertical((width * 9) / 16));
  return [
    {
      title,
      height,
      place: (page, at) => {
        const width = Math.min(at.width, (at.height * 16) / 9 / b.aspect);
        const position = box(at.x + (at.width - width) / 2, at.y, width, at.height);
        if ("assetId" in source) page.add({ kind: "video", position, assetId: source.assetId, autoplay: false, loop: false, muted: false, controls: true, stopPoints: [] });
        else {
          b.issue("video-external", source.url);
          page.add({ kind: "iframe", position, url: source.url, sandbox: ["allow-scripts", "allow-same-origin", "allow-presentation"], allow: "fullscreen; encrypted-media; picture-in-picture", qrCode: false });
        }
      },
    },
  ];
}

export function audioAtom(b: Builder, files: unknown, title = ""): Atom[] {
  const asset = b.asset(list(files)[0], "audio");
  if (!asset) return [];
  return [
    {
      title,
      height: () => 9,
      place: (page, at) => void page.add({ kind: "audio", position: box(at.x, at.y, Math.min(at.width, 45), at.height), assetId: asset.id, autoplay: false, loop: false, appearance: "player", stopPoints: [] }),
    },
  ];
}

export function linkAtom(b: Builder, params: Params): Atom[] {
  const widget = obj(params.linkWidget);
  const address = str(widget.url) || str(params.url);
  const protocol = str(widget.protocol) === "other" || /^[a-z]+:/i.test(address) ? "" : str(widget.protocol);
  const url = safeLinkUrl(protocol + address);
  if (!address || !url) return [];
  const text = plain(str(params.title)) || url;
  return [{ height: () => b.vertical(4.5), place: (page, at) => void page.add({ kind: "link", position: box(at.x, at.y, Math.min(at.width, 45), at.height), url, text }) }];
}

/** What there is nothing for: a box that says so, with the words of the task so that it can be made anew. */
export function unsupportedAtom(b: Builder, node: H5pNode): Atom {
  const type = typeName(node.library);
  const words = ["taskDescription", "question", "text", "intro", "description"].map((key) => str(node.params[key])).find((value) => value.trim()) ?? "";
  const message = b.labels.unsupported.replace("{type}", type);
  const html = richHtml(`<p><em>${escapeHtml(message)}</em></p>`, { size: 1.7, color: "#6b7280" }) + richHtml(words, { size: 1.9 });
  return {
    title: realTitle(node),
    task: true,
    height: (width) => b.textHeight(html, width - 4, 1.9) + 4,
    place: (page, at) => {
      b.issue("unsupported", type);
      page.add({ kind: "text", position: at, html, box: { fill: "#9ca3af", fillOpacity: 0.12, borderColor: "#9ca3af", borderOpacity: 0.8, borderWidth: 0.15, radius: 1, padding: 1.5 } });
    },
  };
}

// ---- tasks ------------------------------------------------------------------------------------------------------------------------------------

/** The picture, video or sound that goes with a question. */
function mediaOf(b: Builder, params: Params): { image?: { id: string; width?: number; height?: number }; alt: string; other: Atom[] } {
  const media = nodeOf(obj(params.media).type) ?? nodeOf(params.media);
  if (!media) return { alt: "", other: [] };
  const type = typeName(media.library);
  if (type === "Image") return { image: b.asset(media.params.file, "image") ?? undefined, alt: plain(str(media.params.alt)), other: [] };
  const other = type === "Video" ? videoAtom(b, media.params.sources) : type === "Audio" ? audioAtom(b, media.params.files) : [];
  return { alt: "", other };
}

/** A task with what goes with it: a picture beside it where there is room, a video or sound above it. */
function withMedia(b: Builder, media: ReturnType<typeof mediaOf>, task: Atom): Atom {
  const above = media.other[0];
  if (!media.image && !above) return task;
  const beside = (width: number) => media.image !== undefined && width >= 60;
  return {
    task: true,
    title: task.title,
    height: (width) => (beside(width) ? task.height(width * 0.6) : task.height(width) + (above ? above.height(width * 0.6) : 30) + 2),
    place: (page, at) => {
      if (beside(at.width)) {
        task.place(page, box(at.x, at.y, at.width * 0.6, at.height));
        b.image(page, box(at.x + at.width * 0.63, at.y, at.width * 0.37, Math.min(at.height, 55)), media.image!, media.alt, "top");
        return;
      }
      const top = Math.min(at.height * 0.42, above ? above.height(at.width * 0.6) : 30);
      if (above) above.place(page, box(at.x, at.y, at.width, top));
      else b.image(page, box(at.x, at.y, at.width, top), media.image!, media.alt);
      task.place(page, box(at.x, at.y + top + 2, at.width, at.height - top - 2));
    },
  };
}

interface Question {
  question: string;
  options: { html: string; correct: boolean }[];
  single: boolean;
  explanation?: string;
  name?: string;
  title?: string;
  /** A question nothing is right or wrong of. */
  open?: boolean;
}

export function quizAtom(b: Builder, question: Question): Atom {
  const html = richHtml(question.question);
  return {
    task: true,
    title: heading(question.title, question.question),
    height: (width) =>
      b.textHeight(question.question, width, 2.1) +
      b.vertical(sum(question.options.map((o) => Math.max(1, Math.ceil(plain(o.html).length / Math.max(10, (width - 6) / 0.9))) * 2.3 + 1.9)) + 6) +
      (question.explanation ? b.textHeight(escapeHtml(question.explanation), width, 1.7) : 0),
    place: (page, at) => {
      const options: QuizOption[] = question.options.map((o) => ({ id: createId(), html: lineHtml(o.html) }));
      const correct = options.filter((_, i) => question.options[i].correct).map((o) => o.id);
      if (!question.open) b.maxPoints += 1;
      page.add({
        kind: "quiz",
        position: at,
        name: question.name || plain(question.question).split("\n")[0]?.slice(0, 60) || undefined,
        questionHtml: html,
        options,
        correctOptionIds: question.open ? [] : correct,
        ...(question.single ? { single: true } : {}),
        ...(question.open ? { open: true } : {}),
        ...(question.explanation ? { explanation: question.explanation } : {}),
        onCorrect: question.open ? [] : b.point(),
        onIncorrect: [],
      });
    },
  };
}

function multiChoice(b: Builder, node: H5pNode): Atom[] {
  const params = node.params;
  const behaviour = obj(params.behaviour);
  let options = list(params.answers)
    .map(obj)
    .map((answer) => ({ html: str(answer.text), correct: answer.correct === true, feedback: obj(answer.tipsAndFeedback) }))
    .filter((option) => plain(option.html));
  if (options.length < 2) return [unsupportedAtom(b, node)];
  if (behaviour.randomAnswers !== false) options = shuffled(options, str(params.question) + options.map((o) => o.html).join(""));
  const right = options.filter((o) => o.correct);
  const explanation = right.map((o) => plain(str(o.feedback.chosenFeedback))).filter(Boolean).join("\n");
  if (options.some((o) => (!o.correct && plain(str(o.feedback.chosenFeedback))) || plain(str(o.feedback.notChosenFeedback)))) b.issue("feedback");
  if (options.some((o) => plain(str(o.feedback.tip)))) b.issue("tips");
  const single = str(behaviour.type) === "single" || (str(behaviour.type) !== "multi" && right.length === 1);
  // (With no answer that is right, nothing can be judged: an open question.)
  const task = quizAtom(b, { question: str(params.question), options, single: single && right.length > 0, open: right.length === 0, explanation, name: realTitle(node), title: realTitle(node) });
  return [withMedia(b, mediaOf(b, params), task)];
}

function trueFalse(b: Builder, node: H5pNode): Atom[] {
  const params = node.params;
  const words = obj(params.l10n);
  const isTrue = str(params.correct) !== "false";
  const behaviour = obj(params.behaviour);
  const explanation = plain(str(behaviour.feedbackOnCorrect));
  if (plain(str(behaviour.feedbackOnWrong))) b.issue("feedback");
  const task = quizAtom(b, {
    question: str(params.question),
    options: [
      { html: escapeHtml(plain(str(words.trueText)) || b.labels.yes), correct: isTrue },
      { html: escapeHtml(plain(str(words.falseText)) || b.labels.no), correct: !isTrue },
    ],
    single: true,
    explanation,
    name: realTitle(node),
    title: realTitle(node),
  });
  return [withMedia(b, mediaOf(b, params), task)];
}

/** Statements of which the first is the right one (single choice sets, summaries). */
function firstIsRight(b: Builder, question: string, answers: unknown[], title: string): Atom | null {
  const options = answers.map(str).filter((a) => plain(a)).map((html, i) => ({ html, correct: i === 0 }));
  if (options.length < 2) return null;
  return quizAtom(b, { question, options: shuffled(options, question + options.map((o) => o.html).join("")), single: true, title });
}

function singleChoiceSet(b: Builder, node: H5pNode): Atom[] {
  return list(node.params.choices)
    .map(obj)
    .map((choice) => firstIsRight(b, str(choice.question), list(choice.answers), realTitle(node)))
    .filter((atom): atom is Atom => atom !== null);
}

function summary(b: Builder, node: H5pNode): Atom[] {
  if (list(node.params.summaries).some((s) => plain(str(obj(obj(s).tip).tip) || str(obj(s).tip)))) b.issue("tips");
  return list(node.params.summaries)
    .map(obj)
    .map((group) => firstIsRight(b, str(node.params.intro), list(group.summary), realTitle(node)))
    .filter((atom): atom is Atom => atom !== null);
}

interface Gaps {
  intro: string;
  html: string;
  count: number;
  caseSensitive: boolean;
  tolerance: number;
  name: string;
}

function clozeAtom(b: Builder, gaps: Gaps): Atom {
  const html = richHtml(gaps.html, { size: 2.2 });
  const introHeight = (width: number) => (plain(gaps.intro) ? b.textHeight(gaps.intro, width, 2.2) : 0);
  return {
    task: true,
    title: heading(gaps.name, gaps.intro),
    height: (width) => introHeight(width) + b.textHeight(gaps.html, width, 2.2) * 1.25 + b.vertical(7),
    place: (page, at) => {
      const top = Math.min(introHeight(at.width), at.height * 0.45);
      if (top > 0) b.text(page, box(at.x, at.y, at.width, top), gaps.intro, { size: 2.2 });
      b.maxPoints += gaps.count;
      page.add({
        kind: "cloze",
        position: box(at.x, at.y + top, at.width, at.height - top),
        name: gaps.name || plain(gaps.intro).split("\n")[0]?.slice(0, 60) || undefined,
        html,
        ...(gaps.caseSensitive ? { caseSensitive: true } : {}),
        ...(gaps.tolerance ? { tolerance: gaps.tolerance } : {}),
        onEachCorrect: b.point(),
        onCorrect: [],
        onIncorrect: [],
      });
    },
  };
}

function fillInTheBlanks(b: Builder, node: H5pNode): Atom[] {
  const params = node.params;
  const behaviour = obj(params.behaviour);
  const converted = list(params.questions).map((q) => blanks(str(q)));
  const count = converted.reduce((n, c) => n + c.answers.length, 0);
  if (count === 0) return [unsupportedAtom(b, node)];
  if (converted.some((c) => c.tips)) b.issue("tips");
  const task = clozeAtom(b, {
    intro: str(params.text),
    html: converted.map((c) => (/^\s*<(p|div|ul|ol|table|h\d)/i.test(c.text) ? c.text : `<p>${c.text}</p>`)).join(""),
    count,
    caseSensitive: behaviour.caseSensitive !== false,
    tolerance: behaviour.acceptSpellingErrors === true ? 1 : 0,
    name: realTitle(node),
  });
  return [withMedia(b, mediaOf(b, params), task)];
}

function dragText(b: Builder, node: H5pNode): Atom[] {
  const params = node.params;
  const converted = blanks(str(params.textField), false);
  if (converted.answers.length === 0) return [unsupportedAtom(b, node)];
  if (converted.tips) b.issue("tips");
  b.issue("drag-words");
  const bank = [...converted.answers, ...blanks(str(params.distractors), false).answers];
  const words = shuffled(bank, bank.join("|")).map(escapeHtml).join(" · ");
  const task = clozeAtom(b, {
    intro: `${str(params.taskDescription)}<p><strong>${escapeHtml(b.labels.words)}:</strong> ${words}</p>`,
    html: converted.text
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => `<p>${line}</p>`)
      .join(""),
    count: converted.answers.length,
    caseSensitive: false,
    tolerance: 0,
    name: realTitle(node),
  });
  return [withMedia(b, mediaOf(b, params), task)];
}

const median = (values: number[]) => [...values].sort((a, c) => a - c)[Math.floor(values.length / 2)] ?? 10;

/** Drag and drop: the things that can be dragged and the places they belong to, on an area of their own (often with a picture behind). */
function dragQuestion(b: Builder, node: H5pNode): Atom[] {
  const question = obj(node.params.question);
  const settings = obj(question.settings);
  const size = obj(settings.size);
  const wide = num(size.width, 620) || 620;
  const high = num(size.height, 310) || 310;
  const task = obj(question.task);
  const elements = list(task.elements).map(obj);
  const zones = list(task.dropZones).map(obj);
  if (zones.length === 0) return [unsupportedAtom(b, node)];
  // (Sizes are in em of a text of 16px on an area `size.width` wide; places are in percent of the area.)
  const acrossOf = (em: unknown) => (num(em, 5) * 16 * 100) / wide;
  const downOf = (em: unknown) => (num(em, 2) * 16 * 100) / high;
  const draggable = (element: Params, index: number) => list(element.dropZones).length > 0 || zones.some((z) => list(z.correctElements).map(String).includes(String(index)));
  const title = realTitle(node);
  if (!elements.some(draggable)) return [unsupportedAtom(b, node)];

  return [
    {
      task: true,
      title,
      height: (width) => b.vertical((width * high) / wide),
      place: (page, at) => {
        // The area of the task, as large as it fits into the room, in its own shape.
        let width = at.width;
        let height = b.vertical((width * high) / wide);
        if (height > at.height) {
          width *= at.height / height;
          height = at.height;
        }
        const area = box(at.x + (at.width - width) / 2, at.y, width, height);
        const within = (x: number, y: number, w: number, h: number) => box(area.x + (x * area.width) / 100, area.y + (y * area.height) / 100, (w * area.width) / 100, (h * area.height) / 100);
        const background = b.asset(settings.background, "image");
        if (background) page.add({ kind: "image", position: area, assetId: background.id, alt: "" });

        const cardOf = (inner: unknown): Omit<MatchItem, "x" | "y" | "id"> => {
          const content = nodeOf(inner);
          if (content && typeName(content.library) === "Image") {
            const asset = b.asset(content.params.file, "image");
            if (asset) return { kind: "image", assetId: asset.id, text: plain(str(content.params.alt)) };
          }
          return { kind: "text", text: plain(str(content?.params.text)).replace(/\n/g, " ") };
        };
        const sources: MatchItem[] = [];
        const pairs: Record<string, string> = {};
        // A place without a name that lies right on a picture is that picture: things are dragged onto it.
        const rect = (e: Params) => ({ x: num(e.x), y: num(e.y), width: acrossOf(e.width), height: downOf(e.height) });
        const shared = (one: Box, other: Box) => {
          const across = Math.min(one.x + one.width, other.x + other.width) - Math.max(one.x, other.x);
          const down = Math.min(one.y + one.height, other.y + other.height) - Math.max(one.y, other.y);
          return across > 0 && down > 0 ? (across * down) / Math.max(one.width * one.height, other.width * other.height) : 0;
        };
        const taken = new Set<number>();
        const targets: MatchItem[] = zones.map((zone) => {
          const label = plain(str(zone.label)).replace(/\n/g, " ");
          const place = { id: createId(), x: round(num(zone.x)), y: round(num(zone.y)) };
          const under = zone.showLabel === true ? -1 : elements.findIndex((e, i) => !taken.has(i) && !draggable(e, i) && typeName(nodeOf(e.type)?.library ?? "") === "Image" && shared(rect(zone), rect(e)) > 0.6);
          const picture = under >= 0 ? nodeOf(elements[under].type)! : null;
          const asset = picture ? b.asset(picture.params.file, "image") : null;
          if (asset) {
            taken.add(under);
            return { ...place, kind: "image", assetId: asset.id, text: label || plain(str(picture!.params.alt)) };
          }
          return { ...place, kind: "text", text: zone.showLabel === true || !background ? label : "" };
        });
        const sourceElements: Params[] = [];
        elements.forEach((element, index) => {
          if (taken.has(index)) return;
          const inner = nodeOf(element.type);
          if (!draggable(element, index)) {
            // Something that only stands there.
            const at = within(num(element.x), num(element.y), acrossOf(element.width), downOf(element.height));
            if (inner && typeName(inner.library) === "Image") {
              const asset = b.asset(inner.params.file, "image");
              if (asset) b.image(page, at, asset, plain(str(inner.params.alt)));
            } else if (inner) b.text(page, at, str(inner.params.text), { size: Math.max(1.1, (area.width * 16) / wide) });
            return;
          }
          const right = zones.map((zone, z) => (list(zone.correctElements).map(String).includes(String(index)) ? z : -1)).filter((z) => z >= 0);
          // (An element of which there are as many as wanted stands once for every place it belongs to.)
          const copies = element.multiple === true && right.length > 1 ? right : [right[0] ?? -1];
          if (right.length > 1 && element.multiple !== true) b.issue("drag-targets");
          copies.forEach((zone, copy) => {
            const item: MatchItem = { ...cardOf(element.type), id: createId(), x: round(num(element.x)), y: round(Math.min(95, num(element.y) + copy * downOf(element.height))) };
            sources.push(item);
            sourceElements.push(element);
            if (zone >= 0) pairs[item.id] = targets[zone].id;
          });
        });
        const cardSize = (all: Params[]) => ({
          width: round(Math.min(80, Math.max(6, median(all.map((e) => acrossOf(e.width)))))),
          height: round(Math.min(80, Math.max(6, median(all.map((e) => downOf(e.height)))))),
        });
        b.maxPoints += Object.keys(pairs).length;
        page.add({
          kind: "matching",
          position: area,
          name: title || undefined,
          sources,
          targets,
          pairs,
          sourceSize: cardSize(sourceElements),
          targetSize: cardSize(zones),
          onEachCorrect: b.point(),
          onEachWrong: [],
          onCorrect: [],
          onIncorrect: [],
        });
      },
    },
  ];
}

function sortAtom(b: Builder, node: H5pNode, intro: string, items: SortItem[]): Atom[] {
  if (items.length < 2) return [unsupportedAtom(b, node)];
  const pictures = items.some((item) => item.kind === "image");
  const introHeight = (width: number) => (plain(intro) ? b.textHeight(intro, width, 2.2) : 0);
  return [
    {
      task: true,
      title: realTitle(node),
      height: (width) => introHeight(width) + (pictures ? 45 : items.length * 9 + 12),
      place: (page, at) => {
        const top = Math.min(introHeight(at.width), at.height * 0.4);
        if (top > 0) b.text(page, box(at.x, at.y, at.width, top), intro, { size: 2.2 });
        b.maxPoints += 1;
        page.add({
          kind: "sort",
          position: box(at.x, at.y + top, at.width, at.height - top),
          name: realTitle(node) || undefined,
          items,
          orientation: pictures ? "horizontal" : "vertical",
          itemSize: pictures ? { width: round(Math.max(12, Math.min(30, 90 / items.length))), height: 55 } : { width: 70, height: round(Math.max(8, Math.min(16, 80 / items.length))) },
          onEachError: [],
          onSubmit: [],
          onCorrect: b.point(),
          onIncorrect: [],
        });
      },
    },
  ];
}

/** A word to be typed in answer to a question (flash cards, crossword). */
function solutionAtom(b: Builder, question: string, solution: string, image: { id: string; width?: number; height?: number } | null, alt: string, caseSensitive: boolean, title: string): Atom {
  const questionHeight = (width: number) => (plain(question) ? b.textHeight(question, width, 2.4) : 0);
  const imageHeight = image ? 34 : 0;
  return {
    task: true,
    title,
    height: (width) => imageHeight + questionHeight(width) + 22,
    place: (page, at) => {
      let y = at.y;
      if (image) {
        b.image(page, box(at.x, y, at.width, imageHeight), image, alt);
        y += imageHeight + 1;
      }
      const top = questionHeight(at.width);
      if (top > 0) b.text(page, box(at.x, y, at.width, top), question, { size: 2.4 });
      y += top + 1;
      b.maxPoints += 1;
      page.add({ kind: "solution", position: box(at.x, y, Math.min(at.width, 50), 20), name: plain(question).slice(0, 60) || undefined, solution, ...(caseSensitive ? { caseSensitive: true } : {}), placeholder: b.labels.answer, onCorrect: b.point(), onIncorrect: [] });
    },
  };
}

/** A card with a front and a back: the back appears with Weiter. */
function cardAtom(b: Builder, card: Params, title: string): Atom {
  const front = str(card.text);
  const back = str(card.answer);
  const image = b.asset(card.image, "image");
  const audio = card.audio ? b.asset(list(card.audio)[0], "audio") : null;
  return {
    task: true,
    title,
    height: () => 70,
    place: (page, at) => {
      let y = at.y;
      if (image) {
        const height = Math.min(36, at.height * 0.5);
        b.image(page, box(at.x, y, at.width, height), image, plain(str(card.imageAltText)));
        y += height + 2;
      }
      const frontHeight = b.textHeight(front, at.width, 2.8);
      b.text(page, box(at.x, y, at.width, frontHeight), front, { size: 2.8, align: "center" });
      y += frontHeight + 3;
      if (audio) page.add({ kind: "audio", position: box(at.x + at.width / 2 - 20, y - 2, 40, 8), assetId: audio.id, autoplay: false, loop: false, appearance: "player", stopPoints: [] });
      if (audio) y += 8;
      const answer = b.text(page, box(at.x, y, at.width, b.textHeight(back, at.width, 2.4)), back, { size: 2.4, align: "center", color: "#1d4ed8" });
      if (answer) page.onWeiter(answer);
    },
  };
}

/** A picture with points on it that open a window with more. */
function imageHotspots(b: Builder, node: H5pNode): Atom[] {
  const params = node.params;
  const image = b.asset(params.image, "image");
  if (!image) return [unsupportedAtom(b, node)];
  const color = hexColor(str(params.color)) ?? "#981d99";
  const ratio = image.width && image.height && image.width > 1 ? image.height / image.width : 9 / 16;
  return [
    {
      task: true,
      title: realTitle(node),
      height: (width) => b.vertical(width * ratio),
      place: (page, at) => {
        let width = at.width;
        let height = b.vertical(width * ratio);
        if (height > at.height) {
          width *= at.height / height;
          height = at.height;
        }
        const area = box(at.x + (at.width - width) / 2, at.y, width, height);
        page.add({ kind: "image", position: area, assetId: image.id, alt: plain(str(params.imageAlt)) });
        list(params.hotspots)
          .map(obj)
          .forEach((hotspot, index) => {
            const position = obj(hotspot.position);
            const parts = list(hotspot.content).map(nodeOf).filter((n): n is H5pNode => n !== null);
            const words = parts.map((p) => plain(str(p.params.text))).filter(Boolean);
            const picture = parts.find((p) => typeName(p.library) === "Image" && p.params.file);
            const pictureAsset = picture ? b.asset(picture.params.file, "image") : null;
            for (const part of parts) {
              const type = typeName(part.library);
              if ((type === "Video" && part.params.sources) || (type === "Audio" && part.params.files)) b.issue("unsupported", `ImageHotspots: ${type}`);
            }
            const header = plain(str(hotspot.header));
            const body = words.join("\n");
            const side = 4;
            page.add({
              kind: "revealer",
              position: box(area.x + (num(position.x) * area.width) / 100, area.y + (num(position.y) * area.height) / 100, side, b.vertical(side)),
              icon: "info",
              color,
              title: header || body.split("\n")[0]?.slice(0, 60) || `${index + 1}`,
              body: header || body.split("\n").length > 1 || body.length > 60 ? body : "",
              imageAssetId: pictureAsset?.id ?? null,
              imageAlt: picture ? plain(str(picture.params.alt)) : "",
              button: null,
              windowStyle: "light",
            });
          });
      },
    },
  ];
}

function pictures(b: Builder, node: H5pNode, items: { params: Params; caption: string }[], kind: "gallery" | "imageslider"): Atom[] {
  const found: ImageSliderItem[] = [];
  for (const item of items) {
    const asset = b.asset(item.params.file, "image");
    if (asset) found.push({ id: createId(), assetId: asset.id, caption: item.caption || plain(str(item.params.alt)) });
  }
  if (found.length < (kind === "imageslider" ? 2 : 1)) return [unsupportedAtom(b, node)];
  return [
    {
      title: realTitle(node),
      height: () => 66,
      place: (page, at) => void page.add({ kind, position: at, items: found }),
    },
  ];
}

/** A memory game whose pairs are two different pictures is a matching; one of equal pairs has nothing to ask but its pictures. */
function memoryGame(b: Builder, node: H5pNode): Atom[] {
  const cards = list(node.params.cards).map(obj);
  const pairs = cards.map((card) => ({ card, one: b.asset(card.image, "image"), other: b.asset(card.match, "image") }));
  if (pairs.length < 2 || pairs.some((p) => !p.one || !p.other)) {
    const found = pairs.filter((p) => p.one).map((p) => ({ params: { file: p.card.image }, caption: plain(str(p.card.imageAlt) || str(p.card.description)) }));
    b.issue("unsupported", "MemoryGame");
    return found.length > 0 ? pictures(b, node, found, "gallery") : [unsupportedAtom(b, node)];
  }
  const columns = pairs.length > 5 ? 2 : 1;
  const rows = Math.ceil(pairs.length / columns);
  const size = { width: round(columns === 1 ? 30 : 21), height: round(96 / rows - 3) };
  const place = (i: number, left: number) => ({ x: left + (i % columns) * (size.width + 3), y: round(Math.floor(i / columns) * (size.height + 3)) });
  return [
    {
      task: true,
      title: realTitle(node),
      height: () => 80,
      place: (page, at) => {
        const sources: MatchItem[] = pairs.map((p, i) => ({ id: createId(), kind: "image", assetId: p.one!.id, text: plain(str(p.card.imageAlt)), ...place(i, 0) }));
        const targets: MatchItem[] = pairs.map((p, i) => ({ id: createId(), kind: "image", assetId: p.other!.id, text: plain(str(p.card.matchAlt)), ...place(i, 52) }));
        b.maxPoints += pairs.length;
        page.add({
          kind: "matching",
          position: at,
          name: realTitle(node) || undefined,
          sources,
          targets,
          pairs: Object.fromEntries(sources.map((source, i) => [source.id, targets[i].id])),
          sourceSize: size,
          targetSize: size,
          shuffle: true,
          onEachCorrect: b.point(),
          onEachWrong: [],
          onCorrect: [],
          onIncorrect: [],
        });
      },
    },
  ];
}

const imageParams = (value: unknown): Params => nodeOf(value)?.params ?? obj(value);

// ---- the content types ----------------------------------------------------------------------------------------------------------------------------

/** The atoms of one content; `size` is the size of running text in cqw. */
export function atoms(b: Builder, node: H5pNode, size = 2.2): Atom[] {
  const params = node.params;
  const title = realTitle(node);
  switch (typeName(node.library)) {
    case "AdvancedText":
    case "Text":
    case "Table":
    case "ContinuousText":
      return textAtoms(b, str(params.text), size);
    case "Image":
      return imageAtom(b, params);
    case "Video":
      return videoAtom(b, params.sources, title);
    case "Audio":
      return audioAtom(b, params.files, title);
    case "Link":
      return linkAtom(b, params);
    case "IFrameEmbed": {
      const url = str(params.source);
      if (!/^https?:\/\//i.test(url)) return [unsupportedAtom(b, node)];
      return [{ title, height: () => 66, place: (page, at) => void page.add({ kind: "iframe", position: at, url, sandbox: ["allow-scripts", "allow-same-origin"], qrCode: false }) }];
    }
    case "MultiChoice":
      return multiChoice(b, node);
    case "TrueFalse":
      return trueFalse(b, node);
    case "SingleChoiceSet":
      return singleChoiceSet(b, node);
    case "Summary":
      return summary(b, node);
    case "Blanks":
      return fillInTheBlanks(b, node);
    case "DragText":
      return dragText(b, node);
    case "DragQuestion":
      return dragQuestion(b, node);
    case "SortParagraphs": {
      const items: SortItem[] = list(params.paragraphs).map((p) => ({ id: createId(), kind: "text", text: plain(str(p) || str(obj(p).text)) }));
      return sortAtom(b, node, str(params.taskDescription), items.filter((i) => i.text));
    }
    case "ImageSequencing": {
      const items: SortItem[] = [];
      for (const entry of list(params.sequenceImages).map(obj)) {
        const asset = b.asset(entry.image, "image");
        if (asset) items.push({ id: createId(), kind: "image", assetId: asset.id, text: plain(str(entry.imageDescription)) });
      }
      return sortAtom(b, node, str(params.taskDescription), items);
    }
    case "Flashcards":
      return list(params.cards)
        .map(obj)
        .map((card) => {
          if (plain(str(card.tip))) b.issue("tips");
          return solutionAtom(b, str(card.text) || str(params.description), plain(str(card.answer)).split("/")[0], b.asset(card.image, "image"), plain(str(card.imageAltText)), params.caseSensitive === true, title);
        });
    case "Crossword":
      return list(params.words)
        .map(obj)
        .filter((word) => str(word.answer) && str(word.clue))
        .map((word) => solutionAtom(b, str(word.clue), plain(str(word.answer)), null, "", false, title));
    case "Dialogcards":
      return list(params.dialogs)
        .map(obj)
        .map((card) => {
          if (plain(str(obj(card.tips).front)) || plain(str(obj(card.tips).back))) b.issue("tips");
          return cardAtom(b, card, title || plain(str(params.title)));
        });
    case "Accordion":
      return list(params.panels)
        .map(obj)
        .flatMap((panel) => {
          const content = nodeOf(panel.content);
          const heading = `<h3>${escapeHtml(plain(str(panel.title)))}</h3>`;
          return textAtoms(b, heading + str(content?.params.text), size);
        });
    case "Timeline": {
      const timeline = obj(params.timeline);
      const head = `<h2>${escapeHtml(plain(str(timeline.headline)))}</h2>${str(timeline.text)}`;
      const dates = list(timeline.date)
        .map(obj)
        .map((date) => {
          const when = [str(date.startDate), str(date.endDate)]
            .filter(Boolean)
            .map((d) => d.split(",").reverse().join("."))
            .join(" – ");
          return `<h3>${escapeHtml([when, plain(str(date.headline))].filter(Boolean).join(": "))}</h3>${str(date.text)}`;
        });
      // (The headline stays with what it is the headline of.)
      return [head + (dates[0] ?? ""), ...dates.slice(1)].filter((part) => plain(part)).flatMap((part) => textAtoms(b, part, size));
    }
    case "GuessTheAnswer": {
      const media = mediaOf(b, params);
      return [cardAtom(b, { text: str(params.taskDescription), answer: str(params.solutionText), image: nodeOf(params.media)?.params.file }, title), ...media.other];
    }
    case "ImageHotspots":
      return imageHotspots(b, node);
    case "ImageSlider":
      return pictures(b, node, list(params.imageSlides).map((slide) => ({ params: imageParams(nodeOf(slide)?.params.image), caption: "" })), "gallery");
    case "ImageJuxtaposition": {
      const before = obj(params.imageBefore);
      const after = obj(params.imageAfter);
      return pictures(
        b,
        node,
        [
          { params: imageParams(before.imageBefore), caption: plain(str(before.labelBefore)) },
          { params: imageParams(after.imageAfter), caption: plain(str(after.labelAfter)) },
        ],
        "imageslider",
      );
    }
    case "Agamotto":
      if (list(params.items).some((item) => plain(str(obj(item).description)))) b.issue("feedback", "Agamotto");
      return pictures(b, node, list(params.items).map(obj).map((item) => ({ params: imageParams(item.image), caption: plain(str(item.labelText)) })), "imageslider");
    case "Collage":
      return pictures(b, node, list(obj(params.collage).clips).map(obj).map((clip) => ({ params: { file: clip.image, alt: clip.alt }, caption: "" })), "gallery");
    case "MemoryGame":
      return memoryGame(b, node);
    case "MultiMediaChoice": {
      const images = list(params.options).map(obj).map((option) => ({ option, node: nodeOf(option.media) }));
      const assets = images.map((i) => b.asset(i.node?.params.file, "image"));
      if (assets.some((a) => !a) || assets.length < 2) return [unsupportedAtom(b, node)];
      const letters = assets.map((_, i) => String.fromCharCode(65 + i));
      const right = images.filter((i) => i.option.correct === true).length;
      const quiz = quizAtom(b, { question: str(params.question), options: letters.map((letter, i) => ({ html: letter, correct: images[i].option.correct === true })), single: right === 1, title });
      return [
        {
          task: true,
          title,
          height: () => 75,
          place: (page, at) => {
            const width = at.width / assets.length;
            assets.forEach((asset, i) => {
              b.image(page, box(at.x + i * width + 0.5, at.y, width - 1, 26), asset!, plain(str(images[i].node?.params.alt)));
              b.text(page, box(at.x + i * width, at.y + 26, width, 5), letters[i], { size: 1.8, align: "center", bold: true });
            });
            quiz.place(page, box(at.x, at.y + 32, at.width, at.height - 32));
          },
        },
      ];
    }
    case "Questionnaire":
      return list(params.questionnaireElements)
        .map(obj)
        .flatMap((element) => {
          const inner = nodeOf(element.library);
          if (!inner) return [];
          if (typeName(inner.library) !== "SimpleMultiChoice") return [unsupportedAtom(b, inner)];
          const options = list(inner.params.alternatives)
            .map((a) => ({ html: str(obj(a).text), correct: false }))
            .filter((option) => plain(option.html));
          return [quizAtom(b, { question: str(inner.params.question), options, single: str(inner.params.inputType) === "radio", open: true, title })];
        });
    case "Column":
    case "RowColumn":
      return list(params.content)
        .map((entry) => nodeOf(obj(entry).content))
        .flatMap((inner) => (inner ? atoms(b, inner, size) : []));
    case "Row":
      // (Columns side by side come one after the other: a slide has no room to spare for them.)
      return list(params.columns)
        .map((column) => nodeOf(obj(column).content))
        .flatMap((inner) => (inner ? atoms(b, inner, size) : []));
    case "QuestionSet":
      return list(params.questions)
        .map(nodeOf)
        .flatMap((inner) => (inner ? atoms(b, inner, size) : []));
    case "CoursePresentation":
    case "InteractiveVideo":
      return [{ task: true, height: () => 100, place: () => {}, pages: () => b.nested(node) }];
    default:
      return [unsupportedAtom(b, node)];
  }
}
