import { readColor } from "./colors";
import type { Color, ColorScheme } from "./colors";
import { at, child, flagAttr, numberAttr } from "./xml";
import type { XmlNode } from "./xml";

/**
 * The text of a shape: its paragraphs with the styles they inherit (presentation → slide master → layout → shape → paragraph → run), and the HTML Weft
 * shows them as. Sizes come out in points here; the caller says how many cqw (percent of the slide's width) a point is.
 */

export interface RunStyle {
  /** Points. */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** Raised (positive) or lowered (negative). */
  baseline?: number;
  color?: Color;
  /** The typeface as the presentation names it. */
  font?: string;
  /** An address to open. */
  link?: string;
}

export type Bullet =
  | { kind: "none" }
  | { kind: "char"; char: string }
  | { kind: "number"; type: string; start: number }
  /** A picture of the presentation, by its path in the archive. */
  | { kind: "picture"; path: string };

export interface ParagraphStyle {
  align?: string;
  /** EMU: where the lines start, and how far the first one is moved from there (negative: the bullet hangs out). */
  marginLeft?: number;
  indent?: number;
  /** Line spacing as a share of the normal one, or as a fixed height in points. */
  linePercent?: number;
  linePoints?: number;
  beforePoints?: number;
  beforePercent?: number;
  afterPoints?: number;
  afterPercent?: number;
  bullet?: Bullet;
  bulletColor?: Color;
  /** The size of the bullet as a share of that of the text. */
  bulletSize?: number;
  run: RunStyle;
}

export interface Run {
  text: string;
  style: RunStyle;
  /** A line break within the paragraph. */
  breakLine?: boolean;
}

export interface Paragraph {
  level: number;
  style: ParagraphStyle;
  runs: Run[];
}

export interface TextContext {
  scheme: ColorScheme;
  /** The theme's typefaces for headings and for everything else. */
  majorFont: string;
  minorFont: string;
  /** The address a relationship id of the part stands for (a hyperlink). */
  linkTarget(relId: string): string | undefined;
  /** The picture a relationship id of the part stands for. */
  pictureTarget(relId: string): string | undefined;
}

function defined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export function readRunStyle(rPr: XmlNode | undefined, context: TextContext): RunStyle {
  if (!rPr) return {};
  const underline = rPr.attrs.u;
  const strike = rPr.attrs.strike;
  const latin = child(rPr, "latin")?.attrs.typeface;
  const relId = child(rPr, "hlinkClick")?.attrs["r:id"];
  const size = numberAttr(rPr, "sz");
  const baseline = numberAttr(rPr, "baseline");
  return defined<RunStyle>({
    size: size !== undefined ? size / 100 : undefined,
    bold: flagAttr(rPr, "b"),
    italic: flagAttr(rPr, "i"),
    underline: underline !== undefined ? underline !== "none" : undefined,
    strike: strike !== undefined ? strike !== "noStrike" : undefined,
    baseline: baseline !== undefined ? baseline / 1000 : undefined,
    color: readColor(child(rPr, "solidFill"), context.scheme) ?? readColor(at(rPr, "gradFill/gsLst/gs"), context.scheme) ?? undefined,
    font: latin ? (latin.startsWith("+mj") ? context.majorFont : latin.startsWith("+mn") ? context.minorFont : latin) : undefined,
    link: relId ? context.linkTarget(relId) : undefined,
  }) as RunStyle;
}

function spacing(node: XmlNode | undefined): { points?: number; percent?: number } {
  const points = numberAttr(child(node, "spcPts"), "val");
  if (points !== undefined) return { points: points / 100 };
  const percent = numberAttr(child(node, "spcPct"), "val");
  return percent !== undefined ? { percent: percent / 100000 } : {};
}

/** What a paragraph's properties (or one level of a list style) say. */
export function readParagraphStyle(pPr: XmlNode | undefined, context: TextContext): ParagraphStyle {
  if (!pPr) return { run: {} };
  const line = spacing(child(pPr, "lnSpc"));
  const before = spacing(child(pPr, "spcBef"));
  const after = spacing(child(pPr, "spcAft"));
  let bullet: Bullet | undefined;
  if (child(pPr, "buNone")) bullet = { kind: "none" };
  const char = child(pPr, "buChar")?.attrs.char;
  if (char) bullet = { kind: "char", char: symbolBullet(char, child(pPr, "buFont")?.attrs.typeface) };
  const auto = child(pPr, "buAutoNum");
  if (auto) bullet = { kind: "number", type: auto.attrs.type ?? "arabicPeriod", start: numberAttr(auto, "startAt") ?? 1 };
  const blip = at(pPr, "buBlip/blip");
  if (blip) {
    const path = context.pictureTarget(blip.attrs["r:embed"] ?? "");
    bullet = path ? { kind: "picture", path } : { kind: "char", char: "•" };
  }
  const share = numberAttr(child(pPr, "buSzPct"), "val");
  return {
    ...(defined<ParagraphStyle>({
      align: pPr.attrs.algn,
      marginLeft: numberAttr(pPr, "marL"),
      indent: numberAttr(pPr, "indent"),
      linePercent: line.percent,
      linePoints: line.points,
      beforePoints: before.points,
      beforePercent: before.percent,
      afterPoints: after.points,
      afterPercent: after.percent,
      bullet,
      bulletColor: readColor(child(pPr, "buClr"), context.scheme) ?? undefined,
      bulletSize: share !== undefined ? share / 100000 : undefined,
    } as ParagraphStyle) as Partial<ParagraphStyle>),
    run: readRunStyle(child(pPr, "defRPr"), context),
  };
}

/** The bullets of symbol typefaces (Wingdings ...) are letters that mean pictures: the nearest sign every typeface has. */
function symbolBullet(char: string, font: string | undefined): string {
  if (!font || !/wingdings|symbol|webdings/i.test(font)) return char;
  return ({ "§": "▪", Ø: "➢", ü: "✓", q: "❑", v: "❖", "·": "•" } as Record<string, string>)[char] ?? "•";
}

export function mergeParagraphStyles(...styles: ParagraphStyle[]): ParagraphStyle {
  return styles.reduce<ParagraphStyle>((merged, next) => {
    const result = { ...merged, ...next, run: { ...merged.run, ...next.run } };
    // (A spacing given in points replaces one given as a share, and the other way round.)
    if (next.linePoints !== undefined) delete result.linePercent;
    if (next.linePercent !== undefined) delete result.linePoints;
    if (next.beforePoints !== undefined) delete result.beforePercent;
    if (next.beforePercent !== undefined) delete result.beforePoints;
    if (next.afterPoints !== undefined) delete result.afterPercent;
    if (next.afterPercent !== undefined) delete result.afterPoints;
    return result;
  }, { run: {} });
}

/** The style of level `level` (0-8) of a list style (`a:lstStyle`, a master's `p:titleStyle`, the presentation's default). */
export function listStyleLevel(listStyle: XmlNode | undefined, level: number, context: TextContext): ParagraphStyle {
  return mergeParagraphStyles(readParagraphStyle(child(listStyle, "defPPr"), context), readParagraphStyle(child(listStyle, `lvl${level + 1}pPr`), context));
}

/**
 * The paragraphs of a text body. `inherited(level)` is what a paragraph of that level has before it says anything itself.
 */
export function readParagraphs(txBody: XmlNode | undefined, inherited: (level: number) => ParagraphStyle, context: TextContext): Paragraph[] {
  const paragraphs: Paragraph[] = [];
  for (const p of txBody?.children.filter((c) => c.name === "p") ?? []) {
    const pPr = child(p, "pPr");
    const level = Math.min(8, Math.max(0, numberAttr(pPr, "lvl") ?? 0));
    const style = mergeParagraphStyles(inherited(level), readParagraphStyle(pPr, context));
    const runs: Run[] = [];
    for (const part of p.children) {
      if (part.name === "r" || part.name === "fld") {
        const text = child(part, "t")?.text ?? "";
        if (text) runs.push({ text, style: { ...style.run, ...readRunStyle(child(part, "rPr"), context) } });
      } else if (part.name === "br") {
        runs.push({ text: "", breakLine: true, style: { ...style.run, ...readRunStyle(child(part, "rPr"), context) } });
      }
    }
    // (An empty paragraph keeps the height of its last-seen character.)
    if (runs.length === 0) style.run = { ...style.run, ...readRunStyle(child(p, "endParaRPr"), context) };
    paragraphs.push({ level, style, runs });
  }
  return paragraphs;
}

export const hasWords = (paragraph: Paragraph) => paragraph.runs.some((r) => r.text.trim() !== "");

export const plainText = (paragraph: Paragraph) => paragraph.runs.map((r) => (r.breakLine ? "\n" : r.text)).join("");

// ---- typefaces -------------------------------------------------------------------------------------------------------------------------------

/**
 * The typefaces of Office are not Weft's to give away: each is replaced by one that comes with Weft, and the size is adjusted by how much wider or narrower
 * that one runs - so that the text takes about the same room.
 */
const SUBSTITUTES: [RegExp, string, number][] = [
  [/^(aptos|segoe|noto sans).*light/i, "Open Sans Light", 0.97],
  [/^calibri/i, "Lato", 0.94],
  [/^(aptos|segoe|verdana|tahoma|open sans|noto sans)/i, "Open Sans", 0.97],
  [/^(arial|helvetica|liberation sans)/i, "Roboto", 1],
  [/^(times|cambria|liberation serif)/i, "Libre Baskerville", 0.85],
  [/^(georgia|garamond|book antiqua|palatino)/i, "Libre Baskerville", 0.9],
  [/^(courier|consolas|lucida console|monaco|menlo)/i, "Courier Prime", 1],
];

export interface FontChoice {
  family: string;
  /** What the size is multiplied by. */
  factor: number;
}

export function fontFor(name: string | undefined, available: readonly string[]): FontChoice {
  if (!name) return { family: "Open Sans", factor: 0.97 };
  const own = available.find((family) => family.toLowerCase() === name.toLowerCase());
  if (own) return { family: own, factor: 1 };
  const match = SUBSTITUTES.find(([pattern]) => pattern.test(name));
  return match ? { family: match[1], factor: match[2] } : { family: "Open Sans", factor: 0.95 };
}

// ---- HTML ------------------------------------------------------------------------------------------------------------------------------------

export interface HtmlOptions {
  /** How many cqw (percent of the slide's width) a point is, the shrinking of a text that was fitted into its box taken into account. */
  cqwPerPoint: number;
  /** Share by which the line spacing of a fitted text is reduced (0..1). */
  lineReduction: number;
  /** How many cqw an EMU is. */
  cqwPerEmu: number;
  fontChoice(name: string | undefined): FontChoice;
  /** A bullet picture as an address that can stand inside a text; null: too large for that, or not to be shown. */
  bulletPicture(path: string): string | null;
}

const DEFAULT_SIZE = 18;
/** What Office calls a single line, as a share of the size of the type. */
const LINE = 1.2;

export const round = (value: number, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits;

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttribute = (text: string) => escapeHtml(text).replace(/"/g, "&quot;");

export function sizeOf(style: RunStyle, options: HtmlOptions): number {
  return round((style.size ?? DEFAULT_SIZE) * options.cqwPerPoint * options.fontChoice(style.font).factor);
}

/** The size (cqw) of a paragraph: that of its largest run. */
export function paragraphSize(paragraph: Paragraph, options: HtmlOptions): number {
  const sizes = paragraph.runs.filter((r) => !r.breakLine).map((r) => sizeOf(r.style, options));
  return sizes.length > 0 ? Math.max(...sizes) : sizeOf(paragraph.style.run, options);
}

export function runHtml(run: Run, baseSize: number, options: HtmlOptions): string {
  if (run.breakLine) return "<br>";
  const style = run.style;
  let html = escapeHtml(run.text);
  if (style.bold) html = `<b>${html}</b>`;
  if (style.italic) html = `<i>${html}</i>`;
  if (style.underline && !style.link) html = `<u>${html}</u>`;
  if (style.strike) html = `<s>${html}</s>`;
  if (style.baseline) html = style.baseline > 0 ? `<sup>${html}</sup>` : `<sub>${html}</sub>`;
  if (style.color) {
    const { hex, alpha } = style.color;
    html =
      alpha >= 0.999
        ? `<font color="${hex}">${html}</font>`
        : `<span style="color:rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${round(alpha)})">${html}</span>`;
  }
  const size = sizeOf(style, options);
  if (size !== baseSize) html = `<span style="font-size:${size}cqw">${html}</span>`;
  const family = options.fontChoice(style.font).family;
  if (family !== "Open Sans") html = `<font face="${family}">${html}</font>`;
  if (style.link && /^(https?:|mailto:)/i.test(style.link)) html = `<a href="${escapeAttribute(style.link)}">${html}</a>`;
  return html;
}

export function lineHeightOf(paragraph: Paragraph, size: number, options: HtmlOptions): number {
  const { linePoints, linePercent } = paragraph.style;
  if (linePoints !== undefined) return round(Math.max(0.8, (linePoints * options.cqwPerPoint) / Math.max(0.01, size)), 2);
  return round(LINE * Math.max(0.6, (linePercent ?? 1) - options.lineReduction), 2);
}

export function spacingBefore(paragraph: Paragraph, size: number, options: HtmlOptions): number {
  const { beforePoints, beforePercent } = paragraph.style;
  return round(beforePoints !== undefined ? beforePoints * options.cqwPerPoint : (beforePercent ?? 0) * size * LINE);
}

export function spacingAfter(paragraph: Paragraph, size: number, options: HtmlOptions): number {
  const { afterPoints, afterPercent } = paragraph.style;
  return round(afterPoints !== undefined ? afterPoints * options.cqwPerPoint : (afterPercent ?? 0) * size * LINE);
}

const ROMAN: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];

/** The number a numbered paragraph shows ("3.", "c)", "iv."). */
export function numberLabel(type: string, value: number): string {
  let text = String(value);
  if (type.startsWith("alpha")) {
    let n = value;
    text = "";
    while (n > 0) {
      n -= 1;
      text = String.fromCharCode(97 + (n % 26)) + text;
      n = Math.floor(n / 26);
    }
  } else if (type.startsWith("roman")) {
    let n = value;
    text = "";
    for (const [amount, letters] of ROMAN) while (n >= amount) (text += letters), (n -= amount);
  }
  if (/^(alphaUc|romanUc)/.test(type)) text = text.toUpperCase();
  if (type.endsWith("ParenBoth")) return `(${text})`;
  if (type.endsWith("ParenR")) return `${text})`;
  return type.endsWith("Plain") ? text : `${text}.`;
}

/** How high a bullet picture is, as a share of the size of the text (at 100 %): about as high as a capital letter. */
export const PICTURE_BULLET = 0.75;

const ALIGN: Record<string, string> = { ctr: "center", r: "right", just: "justify", dist: "justify" };

/** The HTML of a text block: one <p> per paragraph, a bullet or number in front of those that have one. */
export function paragraphsHtml(paragraphs: Paragraph[], options: HtmlOptions): string {
  const counters: number[] = [];
  return paragraphs
    .map((paragraph) => {
      const size = paragraphSize(paragraph, options);
      const style = [`font-size:${size}cqw`, `line-height:${lineHeightOf(paragraph, size, options)}`, `margin:${spacingBefore(paragraph, size, options)}cqw 0 ${spacingAfter(paragraph, size, options)}cqw 0`];
      const align = ALIGN[paragraph.style.align ?? ""];
      if (align) style.push(`text-align:${align}`);

      const words = hasWords(paragraph);
      const bullet = words ? paragraph.style.bullet : undefined;
      let mark = "";
      let picture: string | null = null;
      if (bullet?.kind === "number") {
        counters.length = paragraph.level + 1;
        counters[paragraph.level] = counters[paragraph.level] === undefined ? bullet.start : counters[paragraph.level] + 1;
        mark = numberLabel(bullet.type, counters[paragraph.level]);
      } else {
        if (words) counters.length = paragraph.level;
        if (bullet?.kind === "char") mark = bullet.char;
        else if (bullet?.kind === "picture") {
          picture = options.bulletPicture(bullet.path);
          if (!picture) mark = "•";
        }
      }

      const margin = round((paragraph.style.marginLeft ?? 0) * options.cqwPerEmu);
      const indent = round((paragraph.style.indent ?? 0) * options.cqwPerEmu);
      let prefix = "";
      if (mark || picture) {
        const color = paragraph.style.bulletColor?.hex ?? paragraph.runs.find((r) => r.text)?.style.color?.hex;
        const colored = picture
          ? `<img src="${picture}" alt="" style="height:${round(PICTURE_BULLET * (paragraph.style.bulletSize ?? 1), 2)}em">`
          : color
            ? `<font color="${color}">${escapeHtml(mark)}</font>`
            : escapeHtml(mark);
        if (indent < 0) {
          style.push(`padding-left:${margin}cqw`, `text-indent:${indent}cqw`);
          prefix = `<span style="display:inline-block;box-sizing:border-box;min-width:${-indent}cqw;padding-right:0.25em;text-indent:0">${colored}</span>`;
        } else {
          if (margin) style.push(`padding-left:${margin}cqw`);
          prefix = `${colored}&nbsp;`;
        }
      } else if (margin && words) {
        style.push(`padding-left:${margin}cqw`);
        if (indent) style.push(`text-indent:${indent}cqw`);
      }
      const content = words ? paragraph.runs.map((run) => runHtml(run, size, options)).join("") : "<br>";
      return `<p style="${style.join(";")}">${prefix}${content}</p>`;
    })
    .join("");
}

// ---- how much room a text takes ----------------------------------------------------------------------------------------------------------------

/** About how wide a character is, as a share of the size of the type. */
function charWidth(char: string): number {
  if (/[ il.,:;'|!ftjr()[\]]/.test(char)) return 0.32;
  if (/[mwMW@%]/.test(char)) return 0.86;
  if (/[A-ZÄÖÜ]/.test(char)) return 0.66;
  return 0.54;
}

/** The width (cqw) of the longest line of a paragraph if nothing wraps, and how many lines it takes in `room` cqw. */
function measure(paragraph: Paragraph, size: number, room: number): { lines: number; widest: number } {
  let lines = 0;
  let widest = 0;
  for (const line of plainText(paragraph).split("\n")) {
    let used = 0;
    let total = 0;
    lines += 1;
    for (const word of line.split(/(\s+)/)) {
      const width = [...word].reduce((sum, c) => sum + charWidth(c), 0) * size;
      total += width;
      if (used > 0 && used + width > room && word.trim()) {
        lines += 1;
        used = width;
      } else used += width;
    }
    widest = Math.max(widest, total);
  }
  return { lines, widest };
}

/** About how high (cqw) the paragraphs are in a box `width` cqw wide, and how wide they would be without wrapping. */
export function estimateText(paragraphs: Paragraph[], width: number, options: HtmlOptions): { height: number; widest: number } {
  let height = 0;
  let widest = 0;
  paragraphs.forEach((paragraph, index) => {
    const size = paragraphSize(paragraph, options);
    const margin = (paragraph.style.marginLeft ?? 0) * options.cqwPerEmu;
    const measured = measure(paragraph, size, Math.max(size, width - margin));
    height += measured.lines * size * lineHeightOf(paragraph, size, options);
    if (index > 0) height += spacingBefore(paragraph, size, options);
    if (index < paragraphs.length - 1) height += spacingAfter(paragraph, size, options);
    widest = Math.max(widest, measured.widest + margin);
  });
  return { height, widest };
}
