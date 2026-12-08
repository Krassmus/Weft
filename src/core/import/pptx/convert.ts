import { unzipSync } from "fflate";
import { createId } from "../../id";
import type {
  ArrowBlock,
  AssetMeta,
  Block,
  BlockPosition,
  ImageBlock,
  ImageMaskPoint,
  Layout,
  ListBlock,
  NewBlock,
  Page,
  SequenceEntry,
  SequenceNodeRef,
  ShapeBlock,
  ShapeFill,
  ShapeShadow,
  ShapeStroke,
  StaticBlock,
  WeftModule,
} from "../../types";
import { orderedRecord, orderedRecordBy } from "../../document/ordering";
import { tableOfGrid } from "../../document/table";
import type { Grid } from "../../document/table";
import { tableInk } from "../../blocks/table/render.js";
import { escapeHtml } from "../h5p/html";
import { sequenceKey } from "../../document/sequence";
import { defaultEntranceEffect, defaultExitEffect } from "../../document/blockEffects";
import { createDefaultPageTimeline, syncPageTimelineEvents } from "../../document/pageTimeline";
import { ensureBuiltinVariables } from "../../document/variables";
import { defaultShapeCornerRadii, defaultShapeGradient, defaultShapeShadow, defaultShapeStroke } from "../../document/shapeDefaults";
import { DEFAULT_LICENSE_ID } from "../../license/licenses";
import { CURATED_FONT_FAMILIES } from "../../fonts/curatedFonts";
import { colorElement, readColor, readFill, readThemeColors } from "./colors";
import type { Color, ColorScheme, Fill } from "./colors";
import { adjustments, customOutline, groupTransform, identity, presetOutline, readXfrm, rotatePoint, roundedCorners } from "./geometry";
import type { Box, OutlinePath, Transform } from "./geometry";
import { moveRepeatedIntoLayouts } from "./repeated";
import { AUDIO_TYPES, IMAGE_TYPES, VIDEO_TYPES, dataUrl, extensionOf, imageSize } from "../media";
import type { ImportedAsset } from "../media";
import { PICTURE_BULLET, estimateText, fontFor, hasWords, lineHeightOf, listStyleLevel, mergeParagraphStyles, numberLabel, paragraphSize, paragraphsHtml, plainText, readParagraphs, round, runHtml, sizeOf, spacingBefore } from "./text";
import type { HtmlOptions, Paragraph, ParagraphStyle, TextContext } from "./text";
import { at, child, childrenNamed, descendants, numberAttr, parseXml } from "./xml";
import type { XmlNode } from "./xml";

/**
 * A PowerPoint presentation (.pptx) as a learning module. Every slide becomes a page, with its texts, pictures, shapes, lines, tables, videos and notes
 * where they were; what a slide has from its layout and master (the background, a logo) goes into a layout of the module. What Weft has nothing for
 * (charts, animations) is left out or marked with an empty box, and the report says so. Nothing here needs a browser: the app and the command line tool
 * use the same function.
 */

export type ImportIssueCode =
  | "hidden-slide"
  | "chart"
  | "smartart"
  | "object"
  | "picture-format"
  | "media-missing"
  | "geometry"
  | "animation"
  | "transition";

export interface ImportReport {
  /** How many pages the module has. */
  slides: number;
  /** What did not come over as it was; `slides` are the numbers in the presentation. */
  issues: { code: ImportIssueCode; count: number; slides: number[] }[];
  /** How many elements that were the same on many slides are in a layout of the module now (see repeated.ts). */
  repeated: number;
  /** Typefaces that were replaced. */
  fonts: { from: string; to: string }[];
}

export type { ImportedAsset };

export interface ImportResult {
  content: WeftModule;
  assets: ImportedAsset[];
  report: ImportReport;
}

/** The words the importer writes into the module itself (the boxes that stand for what could not come over, ...), in the user's language. */
export interface ImportLabels {
  title: string;
  layout: string;
  chart: string;
  smartart: string;
  object: string;
  picture: string;
  media: string;
}

const ENGLISH: ImportLabels = {
  title: "Presentation",
  layout: "Default",
  chart: "Chart",
  smartart: "SmartArt graphic",
  object: "Embedded object",
  picture: "Picture",
  media: "Video or sound",
};

export interface ImportOptions {
  /** The name of the file: the title of the module if the presentation has none of its own. */
  fileName?: string;
  labels?: Partial<ImportLabels>;
}

/** Why a file cannot be imported: "old-format" is a .ppt (or a presentation protected by a password), "not-pptx" anything else. */
export class PptxError extends Error {
  constructor(readonly code: "old-format" | "not-pptx") {
    super(code === "old-format" ? "An old .ppt file or one protected by a password" : "Not a PowerPoint presentation");
    this.name = "PptxError";
  }
}

// ---- the package ------------------------------------------------------------------------------------------------------------------------------

interface Relation {
  type: string;
  /** The path in the archive, or - for an external one - the address as it is. */
  target: string;
  external: boolean;
}

interface Part {
  path: string;
  root: XmlNode;
  rels: Map<string, Relation>;
}

function resolvePath(from: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const step of target.split("/")) {
    if (step === "..") parts.pop();
    else if (step !== ".") parts.push(step);
  }
  return parts.join("/");
}

class Archive {
  private parts = new Map<string, Part | undefined>();
  constructor(readonly files: Record<string, Uint8Array>) {}

  private xml(path: string): XmlNode | undefined {
    const bytes = this.files[path];
    return bytes ? parseXml(new TextDecoder().decode(bytes)) : undefined;
  }

  part(path: string | undefined): Part | undefined {
    if (!path) return undefined;
    if (!this.parts.has(path)) {
      const root = this.xml(path);
      const slash = path.lastIndexOf("/");
      const relsPath = `${path.slice(0, slash + 1)}_rels/${path.slice(slash + 1)}.rels`;
      const rels = new Map<string, Relation>();
      for (const r of this.xml(relsPath)?.children ?? []) {
        const external = r.attrs.TargetMode === "External";
        rels.set(r.attrs.Id, { type: (r.attrs.Type ?? "").split("/").pop() ?? "", external, target: external ? r.attrs.Target : resolvePath(path, r.attrs.Target ?? "") });
      }
      this.parts.set(path, root ? { path, root, rels } : undefined);
    }
    return this.parts.get(path);
  }

  related(part: Part | undefined, type: string): Part | undefined {
    for (const rel of part?.rels.values() ?? []) if (rel.type === type && !rel.external) return this.part(rel.target);
    return undefined;
  }
}

// ---- what is being made ------------------------------------------------------------------------------------------------------------------------

type Draft<B extends Block = Block> = B extends Block ? Omit<B, "order" | "id" | "entranceEffect" | "exitEffect"> : never;

/** The blocks of a page (or of a layout) as they are gathered, bottom first. */
class Canvas {
  readonly blocks: NewBlock[] = [];
  readonly groups: string[][] = [];

  add(draft: Draft): string {
    const id = createId();
    this.blocks.push({ ...draft, id, entranceEffect: defaultEntranceEffect(), exitEffect: defaultExitEffect() } as unknown as NewBlock);
    return id;
  }

  /** Everything `make` adds belongs together. */
  grouped(make: () => void): void {
    const from = this.blocks.length;
    const groups = this.groups.length;
    make();
    const ids = this.blocks.slice(from).map((b) => b.id);
    if (ids.length > 1) {
      this.groups.length = groups;
      this.groups.push(ids);
    }
  }
}

/** One slide master with its theme, and one layout of it, as far as a slide needs them. */
interface Design {
  master: Part;
  layout: Part | undefined;
  scheme: ColorScheme;
  majorFont: string;
  minorFont: string;
  fillStyles: XmlNode | undefined;
  lineStyles: XmlNode | undefined;
}

interface Scope {
  canvas: Canvas;
  /** The part whose pictures and links the shapes refer to. */
  part: Part;
  design: Design;
  scheme: ColorScheme;
  /** Number of the slide in the presentation (for the report). */
  slide: number;
  /** The shapes of a layout or master: their placeholders are not shown. */
  furniture: boolean;
}

interface Line {
  color: Color;
  /** EMU. */
  width: number;
  style: ShapeStroke["style"];
  startHead: boolean;
  endHead: boolean;
}

const EMU_PER_POINT = 12700;
/** The line height of Weft's lists (blocks/list/render.css). */
const LIST_LINE = 1.35;
/** The room Weft's text and list blocks have around their text, in cqw (0.25em of 1.7cqw). */
const TEXT_PADDING = 0.425;
const LINE_PRESETS = new Set(["line", "straightConnector1", "bentConnector2", "bentConnector3", "bentConnector4", "curvedConnector2", "curvedConnector3", "curvedConnector4", "lineInv"]);
const DEFAULT_TITLES = /^(powerpoint[ -]?(presentation|präsentation)?|présentation powerpoint|presentación de powerpoint|presentazione standard di powerpoint|slide \d+|folie \d+)?$/i;

class Importer {
  private slideW = 12192000;
  private slideH = 6858000;
  private aspect = 16 / 9;
  private presentationStyle: XmlNode | undefined;
  private labels: ImportLabels;
  readonly assets: ImportedAsset[] = [];
  private assetByKey = new Map<string, string>();
  private fileNames = new Set<string>();
  private issues = new Map<ImportIssueCode, { count: number; slides: Set<number> }>();
  private fonts = new Map<string, string>();

  constructor(
    private archive: Archive,
    private options: ImportOptions,
  ) {
    this.labels = { ...ENGLISH, ...options.labels };
  }

  private issue(code: ImportIssueCode, slide: number): void {
    const entry = this.issues.get(code) ?? { count: 0, slides: new Set<number>() };
    entry.count += 1;
    entry.slides.add(slide);
    this.issues.set(code, entry);
  }

  // ---- units ------------------------------------------------------------------------------------------------------------------------------

  /** A length in EMU as cqw (percent of the slide's width). */
  private cqw(emu: number): number {
    return round((emu / this.slideW) * 100);
  }

  private position(box: Box): BlockPosition {
    const position: BlockPosition = {
      x: round(((box.cx - box.w / 2) / this.slideW) * 100),
      y: round(((box.cy - box.h / 2) / this.slideH) * 100),
      width: round((box.w / this.slideW) * 100),
      height: round((box.h / this.slideH) * 100),
    };
    const rotation = round(((box.rot % 360) + 360) % 360, 2);
    if (rotation) position.rotation = rotation;
    return position;
  }

  private fullSlide(): Box {
    return { cx: this.slideW / 2, cy: this.slideH / 2, w: this.slideW, h: this.slideH, rot: 0, flipH: false, flipV: false };
  }

  // ---- files ------------------------------------------------------------------------------------------------------------------------------

  private addAsset(key: string, name: string, mimeType: string, bytes: () => Uint8Array): string {
    const known = this.assetByKey.get(key);
    if (known) return known;
    const id = createId();
    const dot = name.lastIndexOf(".");
    let fileName = name;
    for (let i = 2; this.fileNames.has(fileName.toLowerCase()); i++) fileName = `${name.slice(0, dot)}-${i}${name.slice(dot)}`;
    this.fileNames.add(fileName.toLowerCase());
    this.assets.push({ id, fileName, mimeType, bytes: bytes() });
    this.assetByKey.set(key, id);
    return id;
  }

  private mediaAsset(path: string, mimeType: string): string {
    return this.addAsset(path, path.split("/").pop() ?? "media", mimeType, () => this.archive.files[path]);
  }

  private svgAsset(svg: string, name: string): string {
    return this.addAsset(svg, `${name}.svg`, "image/svg+xml", () => new TextEncoder().encode(svg));
  }

  // ---- styles -----------------------------------------------------------------------------------------------------------------------------

  /** `part`: the one the text stands in - what it refers to (a link, a bullet picture) is that part's. */
  private textContext(scope: Scope, part: Part = scope.part): TextContext {
    return {
      scheme: scope.scheme,
      majorFont: scope.design.majorFont,
      minorFont: scope.design.minorFont,
      linkTarget: (relId) => {
        const rel = part.rels.get(relId);
        return rel?.external ? rel.target : undefined;
      },
      pictureTarget: (relId) => {
        const rel = part.rels.get(relId);
        return rel && !rel.external && IMAGE_TYPES[extensionOf(rel.target)] && this.archive.files[rel.target] ? rel.target : undefined;
      },
    };
  }

  private htmlOptions(fontScale: number, lineReduction: number): HtmlOptions {
    return {
      cqwPerPoint: ((EMU_PER_POINT * 100) / this.slideW) * fontScale,
      cqwPerEmu: 100 / this.slideW,
      lineReduction,
      fontChoice: (name) => {
        const choice = fontFor(name, CURATED_FONT_FAMILIES);
        if (name && choice.family.toLowerCase() !== name.toLowerCase()) this.fonts.set(name, choice.family);
        return choice;
      },
      // (A text carries its bullet picture within itself; a large one would weigh every point down.)
      bulletPicture: (path) => {
        const bytes = this.archive.files[path];
        return bytes && bytes.length <= 20000 ? dataUrl(IMAGE_TYPES[extensionOf(path)], bytes) : null;
      },
    };
  }

  /** The fill of a shape: what it says itself (or its placeholder), else what its style hands it. */
  private fillOf(properties: (XmlNode | undefined)[], style: XmlNode | undefined, scope: Scope): Fill {
    for (const spPr of properties) {
      const fill = readFill(spPr, scope.scheme);
      if (fill) return fill;
    }
    const ref = child(style, "fillRef");
    const index = numberAttr(ref, "idx") ?? 0;
    if (index === 0) return { type: "none" };
    const color = readColor(ref, scope.scheme);
    const themed = index < 1000 ? scope.design.fillStyles?.children[index - 1] : undefined;
    const fill = themed ? readFill({ name: "", attrs: {}, text: "", children: [themed] }, scope.scheme, color) : null;
    return fill ?? (color ? { type: "solid", color } : { type: "none" });
  }

  private lineOf(properties: (XmlNode | undefined)[], style: XmlNode | undefined, scope: Scope): Line | null {
    const lines = properties.map((spPr) => child(spPr, "ln")).filter((ln): ln is XmlNode => !!ln);
    const ref = child(style, "lnRef");
    const index = numberAttr(ref, "idx") ?? 0;
    let color: Color | null = null;
    let said = false;
    for (const ln of lines) {
      const fill = readFill(ln, scope.scheme);
      if (!fill) continue;
      said = true;
      color = fill.type === "solid" ? fill.color : fill.type === "gradient" ? fill.stops[0].color : null;
      break;
    }
    if (!said && index > 0) color = readColor(ref, scope.scheme);
    if (!color) return null;
    const themed = index > 0 ? scope.design.lineStyles?.children[index - 1] : undefined;
    const first = <T>(get: (ln: XmlNode) => T | undefined): T | undefined => {
      for (const ln of themed ? [...lines, themed] : lines) {
        const value = get(ln);
        if (value !== undefined) return value;
      }
      return undefined;
    };
    const dash = first((ln) => child(ln, "prstDash")?.attrs.val) ?? "solid";
    const head = (name: string) => {
      const type = first((ln) => child(ln, name)?.attrs.type);
      return !!type && type !== "none";
    };
    return {
      color,
      width: first((ln) => numberAttr(ln, "w")) ?? 9525,
      style: dash === "solid" ? "solid" : /dot/i.test(dash) && !/dash/i.test(dash) ? "dotted" : "dashed",
      startHead: head("headEnd"),
      endHead: head("tailEnd"),
    };
  }

  private shadowOf(properties: (XmlNode | undefined)[], scope: Scope): ShapeShadow | null {
    for (const spPr of properties) {
      const effects = child(spPr, "effectLst");
      if (!effects) continue;
      const shadow = child(effects, "outerShdw");
      const color = readColor(shadow, scope.scheme);
      if (!shadow || !color) return null;
      const distance = numberAttr(shadow, "dist") ?? 0;
      const direction = (((numberAttr(shadow, "dir") ?? 0) / 60000) * Math.PI) / 180;
      return {
        enabled: true,
        color: color.hex,
        opacity: round(color.alpha),
        blur: this.cqw(numberAttr(shadow, "blurRad") ?? 0),
        offsetX: this.cqw(distance * Math.cos(direction)),
        offsetY: this.cqw(distance * Math.sin(direction)),
      };
    }
    return null;
  }

  private shapeFill(fill: Fill): ShapeFill {
    const gradient = defaultShapeGradient();
    if (fill.type === "gradient") {
      gradient.kind = fill.radial ? "radial" : "linear";
      gradient.angle = round(fill.angle, 1);
      gradient.stops = fill.stops.map((s) => ({ id: createId(), offset: round(s.offset, 1), color: s.color.hex, opacity: round(s.color.alpha) }));
      return { type: "gradient", color: fill.stops[0].color.hex, opacity: 1, gradient };
    }
    if (fill.type === "solid") return { type: "solid", color: fill.color.hex, opacity: round(fill.color.alpha), gradient };
    return { type: "none", color: "#ffffff", opacity: 1, gradient };
  }

  private shapeStroke(line: Line | null): ShapeStroke {
    if (!line) return defaultShapeStroke();
    return { enabled: true, color: line.color.hex, opacity: round(line.color.alpha), width: this.cqw(line.width), style: line.style };
  }

  private rectangle(box: Box, fill: Fill, line: Line | null = null, extra: Partial<ShapeBlock> = {}): Draft<ShapeBlock> {
    return {
      kind: "shape",
      position: this.position(box),
      shapeKind: "rectangle",
      cornerRadii: defaultShapeCornerRadii(),
      sides: 6,
      starPoints: 5,
      starInnerRadius: 45,
      fill: this.shapeFill(fill),
      stroke: this.shapeStroke(line),
      shadow: defaultShapeShadow(),
      ...extra,
    };
  }

  /** An empty dashed box that says what was here. */
  private standIn(scope: Scope, box: Box, label: string): void {
    const gray: Color = { hex: "#8b93a7", alpha: 1 };
    scope.canvas.grouped(() => {
      scope.canvas.add(this.rectangle(box, { type: "solid", color: { hex: "#8b93a7", alpha: 0.12 } }, { color: gray, width: 19050, style: "dashed", startHead: false, endHead: false }));
      const height = Math.min(box.h, this.slideH * 0.08);
      scope.canvas.add({
        kind: "text",
        position: this.position({ ...box, h: height, rot: 0 }),
        html: `<p style="font-size:1.6cqw;margin:0;text-align:center"><font color="#6b7280">${label.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</font></p>`,
      });
    });
  }

  // ---- text -------------------------------------------------------------------------------------------------------------------------------

  /**
   * A text (or, when every paragraph has a bullet of its own, a list) in `box`. `body` are the text box's properties, the nearest first: the room around
   * the text, where it stands in the box, how it was fitted.
   */
  private addText(scope: Scope, box: Box, paragraphs: Paragraph[], body: (XmlNode | undefined)[]): void {
    while (paragraphs.length > 0 && !hasWords(paragraphs[paragraphs.length - 1])) paragraphs = paragraphs.slice(0, -1);
    if (paragraphs.length === 0) return;
    const attribute = (name: string) => body.find((b) => b?.attrs[name] !== undefined)?.attrs[name];
    const inset = (name: string, fallback: number) => Number(attribute(name) ?? fallback);
    const fitted = body.map((b) => child(b, "normAutofit")).find((n) => !!n);
    const options = this.htmlOptions((numberAttr(fitted, "fontScale") ?? 100000) / 100000, (numberAttr(fitted, "lnSpcReduction") ?? 0) / 100000);

    const left = inset("lIns", 91440);
    const right = inset("rIns", 91440);
    const top = inset("tIns", 45720);
    const bottom = inset("bIns", 45720);
    let inner: Box = { ...box, cx: box.cx + (left - right) / 2, cy: box.cy + (top - bottom) / 2, w: Math.max(0, box.w - left - right), h: Math.max(0, box.h - top - bottom), flipH: false, flipV: false };
    const vertical = attribute("vert");
    if (vertical === "vert" || vertical === "vert270" || vertical === "eaVert") inner = { ...inner, w: inner.h, h: inner.w, rot: inner.rot + (vertical === "vert270" ? 270 : 90) };

    // Everything from here on in cqw: x and width as they are, y and height are made percent of the slide's height at the end.
    const toCqw = 100 / this.slideW;
    let width = inner.w * toCqw;
    let height = inner.h * toCqw;
    let x = (inner.cx - inner.w / 2) * toCqw;
    let y = (inner.cy - inner.h / 2) * toCqw;

    const align = paragraphs.find(hasWords)?.style.align;
    const widen = (extra: number) => {
      if (align === "ctr") x -= extra / 2;
      else if (align === "r") x -= extra;
      width += extra;
    };
    if (attribute("wrap") === "none") {
      const { widest } = estimateText(paragraphs, width, options);
      if (widest * 1.1 > width) widen(widest * 1.1 - width);
    }
    // The typefaces are not quite the same: a little spare room keeps a line that just fitted from wrapping.
    widen(0.5);

    const list = this.asList(paragraphs, options);
    const needed = list ? this.listHeight(paragraphs, width, options, list.spacing) : estimateText(paragraphs, width, options).height;
    const useList = !!list && needed <= Math.max(height, 1) * 1.08;
    const textHeight = useList ? needed : estimateText(paragraphs, width, options).height;

    // Weft's text starts at the top of its block: for text that stands in the middle or at the bottom, the block begins further down.
    const anchor = attribute("anchor");
    const free = height - textHeight;
    const shift = anchor === "ctr" ? free / 2 : anchor === "b" ? free : 0;
    const boxBottom = y + height;
    y += shift;
    height = Math.max(boxBottom - y, textHeight * 1.08);
    // (Higher lines also put the first one lower.)
    if (useList && list) y += list.above;

    if (inner.rot) {
      // The block turns about its own middle: where that moved away from the middle of the text box, it has to move the way the box is turned.
      const [cx, cy] = [inner.cx * toCqw, inner.cy * toCqw];
      const [turnedX, turnedY] = rotatePoint(x + width / 2, y + height / 2, cx, cy, inner.rot);
      x = turnedX - width / 2;
      y = turnedY - height / 2;
    }
    const position: BlockPosition = {
      x: round(x - TEXT_PADDING),
      y: round((y - TEXT_PADDING) * this.aspect),
      width: round(width + 2 * TEXT_PADDING),
      height: round((height + 2 * TEXT_PADDING) * this.aspect),
    };
    const rotation = round(((inner.rot % 360) + 360) % 360, 2);
    if (rotation) position.rotation = rotation;

    if (useList && list) {
      const { above: _, ...fields } = list;
      scope.canvas.add({ kind: "list", position, ...fields });
    } else {
      scope.canvas.add({ kind: "text", position, html: paragraphsHtml(paragraphs, options) });
    }
  }

  private asList(paragraphs: Paragraph[], options: HtmlOptions) {
    const items = paragraphs.filter(hasWords);
    if (items.length < 2) return null;
    const bullets = items.map((p) => (p.level === 0 ? p.style.bullet : undefined));
    const first = bullets[0];
    if (!first || first.kind === "none") return null;
    if (items.some((p) => p.style.align === "ctr" || p.style.align === "r")) return null;
    let marker: "dot" | "dash" | "number" | "image";
    let picture: Pick<ListBlock, "markerAssetId" | "markerSize"> = {};
    if (first.kind === "picture") {
      if (bullets.some((b) => b?.kind !== "picture" || b.path !== first.path)) return null;
      marker = "image";
      // (Weft measures the picture in the list's own size of type, 1.7cqw - not in that of the point.)
      const height = PICTURE_BULLET * (items[0].style.bulletSize ?? 1) * paragraphSize(items[0], options);
      picture = { markerAssetId: this.mediaAsset(first.path, IMAGE_TYPES[extensionOf(first.path)]), markerSize: round(height / 1.7, 2) };
    } else if (first.kind === "number") {
      if (first.start !== 1 || !first.type.startsWith("arabic") || bullets.some((b) => b?.kind !== "number" || b.type !== first.type)) return null;
      marker = "number";
    } else {
      if (!/^[•·●▪■\-–—]$/.test(first.char) || bullets.some((b) => b?.kind !== "char" || b.char !== first.char)) return null;
      marker = /^[-–—]$/.test(first.char) ? "dash" : "dot";
    }
    const base = 1.7;
    const html = items.map((p) => {
      const size = paragraphSize(p, options);
      const inner = p.runs.map((run) => runHtml(run, size, options)).join("");
      return { id: createId(), html: size === base ? inner : `<span style="font-size:${size}cqw">${inner}</span>` };
    });
    const color = marker === "image" ? null : (items[0].style.bulletColor?.hex ?? items[0].runs.find((r) => r.text)?.style.color?.hex ?? null);
    // A list of Weft has one line height (1.35): what the presentation's lines are higher or lower goes into the space between the points.
    const extra = (p: Paragraph) => (lineHeightOf(p, paragraphSize(p, options), options) - LIST_LINE) * paragraphSize(p, options);
    const gap = Math.max(0, ...items.slice(1).map((p) => spacingBefore(p, paragraphSize(p, options), options) + extra(p)));
    return { items: html, marker, markerColor: color, spacing: round(gap), above: Math.max(0, extra(items[0]) / 2), ...picture };
  }

  private listHeight(paragraphs: Paragraph[], width: number, options: HtmlOptions, spacing: number): number {
    const items = paragraphs.filter(hasWords);
    let height = spacing * (items.length - 1);
    for (const item of items) {
      const size = paragraphSize(item, options);
      const single: Paragraph = { level: 0, style: { run: item.style.run, linePercent: LIST_LINE / 1.2 }, runs: item.runs };
      height += estimateText([single], width - size * 1.6, { ...options, lineReduction: 0 }).height;
    }
    return height;
  }

  // ---- placeholders -----------------------------------------------------------------------------------------------------------------------

  private static placeholderOf(shape: XmlNode): XmlNode | undefined {
    const nonVisual = shape.children.find((c) => c.name.startsWith("nv"));
    return at(nonVisual, "nvPr/ph");
  }

  /** The shape of a layout or master that stands for the same placeholder. */
  private findPlaceholder(part: Part | undefined, ph: XmlNode, onMaster: boolean): XmlNode | undefined {
    const shapes = descendants(at(part?.root, "cSld/spTree"), "sp");
    const type = ph.attrs.type ?? "obj";
    const general = (t: string) => (t === "ctrTitle" ? "title" : t === "obj" || t === "subTitle" ? "body" : t);
    if (!onMaster && ph.attrs.idx !== undefined) {
      const byIndex = shapes.find((s) => Importer.placeholderOf(s)?.attrs.idx === ph.attrs.idx);
      if (byIndex) return byIndex;
    }
    return shapes.find((s) => {
      const other = Importer.placeholderOf(s);
      if (!other) return false;
      const otherType = other.attrs.type ?? "obj";
      return onMaster ? general(otherType) === general(type) : otherType === type;
    });
  }

  /** What a paragraph of a level has before the shape's own text says anything. */
  private inheritedStyle(scope: Scope, ph: XmlNode | undefined, chain: XmlNode[], style: XmlNode | undefined, parts: Part[] = []): (level: number) => ParagraphStyle {
    const context = this.textContext(scope);
    const type = ph?.attrs.type ?? (ph ? "obj" : undefined);
    const group = !ph ? "otherStyle" : type === "title" || type === "ctrTitle" ? "titleStyle" : type === "dt" || type === "ftr" || type === "sldNum" ? "otherStyle" : "bodyStyle";
    const textColor = readColor({ name: "schemeClr", attrs: { val: "tx1" }, children: [], text: "" }, scope.scheme) ?? undefined;
    const fontRef = child(style, "fontRef");
    return (level) => {
      const base: ParagraphStyle = { run: { color: textColor, font: group === "titleStyle" ? scope.design.majorFont : scope.design.minorFont } };
      const layers = [base, listStyleLevel(this.presentationStyle, level, context)];
      // (A plain text box takes its looks from the presentation's defaults, not from the master's "other" style.)
      if (ph) layers.push(listStyleLevel(at(scope.design.master.root, `txStyles/${group}`), level, this.textContext(scope, scope.design.master)));
      for (let i = chain.length - 1; i > 0; i--) layers.push(listStyleLevel(at(chain[i], "txBody/lstStyle"), level, this.textContext(scope, parts[i])));
      if (!ph && fontRef) {
        const color = readColor(fontRef, scope.scheme);
        const font = fontRef.attrs.idx === "major" ? scope.design.majorFont : scope.design.minorFont;
        layers.push({ run: color ? { color, font } : { font } });
      }
      layers.push(listStyleLevel(at(chain[0], "txBody/lstStyle"), level, context));
      return mergeParagraphStyles(...layers);
    };
  }

  // ---- shapes -----------------------------------------------------------------------------------------------------------------------------

  walk(scope: Scope, nodes: XmlNode[], transform: Transform): void {
    for (const node of nodes) {
      if (node.name === "AlternateContent") {
        const branch = child(node, "Fallback") ?? child(node, "Choice");
        this.walk(scope, branch?.children ?? [], transform);
        continue;
      }
      const nonVisual = node.children.find((c) => c.name.startsWith("nv"));
      if (child(nonVisual, "cNvPr")?.attrs.hidden === "1") continue;
      if (node.name === "sp" || node.name === "cxnSp") this.shape(scope, node, transform);
      else if (node.name === "pic") this.picture(scope, node, transform);
      else if (node.name === "graphicFrame") this.frame(scope, node, transform);
      else if (node.name === "grpSp") {
        const inner = groupTransform(at(node, "grpSpPr/xfrm"), transform);
        scope.canvas.grouped(() => this.walk(scope, node.children, inner));
      }
    }
  }

  private shape(scope: Scope, node: XmlNode, transform: Transform): void {
    const ph = Importer.placeholderOf(node);
    if (ph && scope.furniture) return;
    const chain = [node];
    const parts = [scope.part];
    if (ph) {
      const onLayout = this.findPlaceholder(scope.design.layout, ph, false);
      if (onLayout) {
        chain.push(onLayout);
        parts.push(scope.design.layout!);
      }
      const onMaster = this.findPlaceholder(scope.design.master, (onLayout && Importer.placeholderOf(onLayout)) || ph, true);
      if (onMaster) {
        chain.push(onMaster);
        parts.push(scope.design.master);
      }
    }
    const style = child(node, "style");
    const properties = chain.map((c) => child(c, "spPr"));
    const paragraphs = readParagraphs(child(node, "txBody"), this.inheritedStyle(scope, ph, chain, style, parts), this.textContext(scope));
    const words = paragraphs.some(hasWords);
    if (ph && !words) return;

    const own = properties.map((p) => readXfrm(child(p, "xfrm"))).find((b) => !!b);
    if (!own) return;
    const box = transform(own);
    const geometry = properties.map((p) => child(p, "prstGeom") ?? child(p, "custGeom")).find((g) => !!g);
    const preset = geometry?.name === "prstGeom" ? (geometry.attrs.prst ?? "rect") : geometry ? "custom" : "rect";
    if (LINE_PRESETS.has(preset)) {
      this.line(scope, box, preset, adjustments(geometry), this.lineOf(properties, style, scope));
      return;
    }

    const fill = this.fillOf(properties, style, scope);
    const line = this.lineOf(properties, style, scope);
    const textXfrm = readXfrm(child(node, "txXfrm"));
    const textBox = textXfrm ? transform(textXfrm) : box;
    const body = chain.map((c) => at(c, "txBody/bodyPr"));
    const visible = fill.type !== "none" || !!line;
    const draw = () => {
      if (fill.type === "picture") this.image(scope, box, scope.part.rels.get(fill.relId), { geometry, line, shadow: this.shadowOf(properties, scope), alt: "" });
      else if (visible) this.outline(scope, box, geometry, preset, fill, line, this.shadowOf(properties, scope));
      if (words) this.addText(scope, textBox, paragraphs, body);
    };
    if (visible && words) scope.canvas.grouped(draw);
    else draw();
  }

  /** A filled and/or outlined shape: one of Weft's own where it has it, else its outline as a picture. */
  private outline(scope: Scope, box: Box, geometry: XmlNode | undefined, preset: string, fill: Fill, line: Line | null, shadow: ShapeShadow | null): void {
    const adj = adjustments(geometry);
    const shadowed = shadow ? { shadow } : {};
    const mirrored = box.flipH || box.flipV;
    const short = Math.min(box.w, box.h);

    if (preset === "rect" || preset === "flowChartProcess") {
      scope.canvas.add(this.rectangle(box, fill, line, shadowed));
      return;
    }
    const corners = roundedCorners(preset, adj, box.flipH, box.flipV);
    if (corners) {
      scope.canvas.add(this.rectangle(box, fill, line, { ...shadowed, cornerRadii: corners }));
      return;
    }
    if (preset === "ellipse" || preset === "flowChartConnector") {
      scope.canvas.add(this.rectangle(box, fill, line, { ...shadowed, shapeKind: "ellipse" }));
      return;
    }
    const sides: Record<string, number> = { diamond: 4, flowChartDecision: 4, pentagon: 5, heptagon: 7, decagon: 10, dodecagon: 12 };
    const star = /^star(\d+)$/.exec(preset)?.[1];
    const isosceles = preset === "triangle" && (adj.adj ?? 50000) === 50000;
    const regular = isosceles ? 3 : sides[preset];
    if ((regular || star) && !mirrored) {
      const points = star ? Math.min(20, Math.max(3, Number(star))) : regular!;
      const innerRadius = star ? Math.min(100, ((adj.adj ?? (points === 5 ? 19098 : points === 4 ? 12500 : 37500)) / 50000) * 100) : 45;
      scope.canvas.add(
        this.rectangle(this.fitCorners(box, points, star ? innerRadius : null), fill, line, {
          ...shadowed,
          shapeKind: star ? "star" : "polygon",
          sides: star ? 6 : points,
          starPoints: star ? points : 5,
          starInnerRadius: round(innerRadius, 1),
        }),
      );
      return;
    }

    const w = box.w / EMU_PER_POINT;
    const h = box.h / EMU_PER_POINT;
    const paths = geometry?.name === "custGeom" ? customOutline(geometry, w, h, box.w, box.h) : presetOutline(preset, w, h, adj);
    if (paths && w > 0 && h > 0 && short > 0) {
      this.outlinePicture(scope, box, paths, fill, line, shadow);
      return;
    }
    this.issue("geometry", scope.slide);
    scope.canvas.add(this.rectangle(box, fill, line, shadowed));
  }

  /** Weft draws a polygon or star on a circle in its box, which its corners do not fill: a larger box puts them where PowerPoint has them. */
  private fitCorners(box: Box, points: number, innerRadius: number | null): Box {
    const count = innerRadius === null ? points : points * 2;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < count; i++) {
      const angle = (2 * Math.PI * i) / count;
      const radius = innerRadius !== null && i % 2 === 1 ? innerRadius / 200 : 0.5;
      xs.push(0.5 + radius * Math.sin(angle));
      ys.push(0.5 - radius * Math.cos(angle));
    }
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const w = box.w / (maxX - minX);
    const h = box.h / (maxY - minY);
    return { ...box, w, h, cx: box.cx - box.w / 2 - minX * w + w / 2, cy: box.cy - box.h / 2 - minY * h + h / 2 };
  }

  private outlinePicture(scope: Scope, box: Box, paths: OutlinePath[], fill: Fill, line: Line | null, shadow: ShapeShadow | null): void {
    const w = round(box.w / EMU_PER_POINT, 2);
    const h = round(box.h / EMU_PER_POINT, 2);
    const stroke = line ? line.width / EMU_PER_POINT : 0;
    const pad = round(stroke / 2 + (stroke ? 0.5 : 0), 2);
    let paint = "none";
    let opacity = 1;
    let defs = "";
    if (fill.type === "solid") {
      paint = fill.color.hex;
      opacity = round(fill.color.alpha);
    } else if (fill.type === "gradient") {
      const stops = fill.stops.map((s) => `<stop offset="${round(s.offset, 1)}%" stop-color="${s.color.hex}" stop-opacity="${round(s.color.alpha)}"/>`).join("");
      defs = fill.radial
        ? `<defs><radialGradient id="f">${stops}</radialGradient></defs>`
        : `<defs><linearGradient id="f" gradientTransform="rotate(${round(fill.angle, 1)} 0.5 0.5)">${stops}</linearGradient></defs>`;
      paint = "url(#f)";
    }
    const strokeAttributes = line
      ? ` stroke="${line.color.hex}" stroke-opacity="${round(line.color.alpha)}" stroke-width="${round(stroke, 2)}"` +
        (line.style === "dashed" ? ` stroke-dasharray="${round(stroke * 4)} ${round(stroke * 3)}"` : line.style === "dotted" ? ` stroke-dasharray="${round(stroke)} ${round(stroke * 2)}"` : "")
      : "";
    const mirror = box.flipH || box.flipV ? ` transform="translate(${box.flipH ? w : 0} ${box.flipV ? h : 0}) scale(${box.flipH ? -1 : 1} ${box.flipV ? -1 : 1})"` : "";
    const reached = paths.flatMap((p) => (p.beyond ? [[box.flipH ? w - p.beyond[0] : p.beyond[0], box.flipV ? h - p.beyond[1] : p.beyond[1]]] : []));
    const minX = Math.min(0, ...reached.map((p) => p[0]));
    const minY = Math.min(0, ...reached.map((p) => p[1]));
    const width = round(Math.max(w, ...reached.map((p) => p[0])) - minX + 2 * pad, 2);
    const height = round(Math.max(h, ...reached.map((p) => p[1])) - minY + 2 * pad, 2);
    // Where the middle of the picture is, seen from the middle of the shape, turned as the shape is.
    const [cx, cy] = rotatePoint(
      box.cx + (minX - pad + width / 2 - w / 2) * EMU_PER_POINT,
      box.cy + (minY - pad + height / 2 - h / 2) * EMU_PER_POINT,
      box.cx,
      box.cy,
      box.rot,
    );
    const drawn = paths
      .map((p) => `<path d="${p.d}" fill="${p.fill ? paint : "none"}"${p.fill && opacity < 1 ? ` fill-opacity="${opacity}"` : ""}${p.stroke ? strokeAttributes : ""}/>`)
      .join("");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${round(minX - pad, 2)} ${round(minY - pad, 2)} ${width} ${height}">${defs}<g${mirror}>${drawn}</g></svg>`;
    const block: Draft<ImageBlock> = {
      kind: "image",
      position: this.position({ ...box, cx, cy, w: width * EMU_PER_POINT, h: height * EMU_PER_POINT }),
      assetId: this.svgAsset(svg, "shape"),
      alt: "",
    };
    if (shadow) block.effect = { kind: "shadow", color: shadow.color, opacity: shadow.opacity, offsetX: shadow.offsetX, offsetY: shadow.offsetY, blur: shadow.blur };
    scope.canvas.add(block);
  }

  private line(scope: Scope, box: Box, preset: string, adj: Record<string, number>, line: Line | null): void {
    if (!line) return;
    const bend = (adj.adj1 ?? 50000) / 100000;
    // The way of the line in its box (0..1), then mirrored and turned as the shape is.
    let way: [number, number][] = [
      [0, 0],
      [1, 1],
    ];
    let corners = false;
    if (preset === "bentConnector2") {
      way = [[0, 0], [1, 0], [1, 1]];
      corners = true;
    } else if (preset.startsWith("bentConnector")) {
      way = [[0, 0], [bend, 0], [bend, 1], [1, 1]];
      corners = true;
    } else if (preset.startsWith("curvedConnector")) {
      way = [[0, 0], [0.25, 0.08], [0.75, 0.92], [1, 1]];
    } else if (preset === "lineInv") {
      way = [[0, 1], [1, 0]];
    }
    let points = way.map(([u, v]) => {
      const x = box.cx + ((box.flipH ? 1 - u : u) - 0.5) * box.w;
      const y = box.cy + ((box.flipV ? 1 - v : v) - 0.5) * box.h;
      return rotatePoint(x, y, box.cx, box.cy, box.rot);
    });
    // Weft's arrows are curves through their points, running at each in the direction from the point before to the one after. Two points on either side
    // of a corner (instead of the corner itself) keep the runs of an elbow straight and round only the corner.
    if (corners) {
      const length = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
      const towards = (from: [number, number], to: [number, number], distance: number): [number, number] => {
        const share = distance / (length(from, to) || 1);
        return [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
      };
      points = points.flatMap((p, i) => {
        if (i === 0 || i === points.length - 1) return [p];
        const radius = Math.min(length(p, points[i - 1]), length(p, points[i + 1])) / 6;
        if (radius <= 0) return [];
        // (The outer of the two sits close to the inner one: the further apart, the more the curve swings out before it turns.)
        return [towards(p, points[i - 1], radius * 1.15), towards(p, points[i - 1], radius), towards(p, points[i + 1], radius), towards(p, points[i + 1], radius * 1.15)];
      });
    }
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const least = Math.max(line.width * 4, this.slideW * 0.012);
    const w = Math.max(least, Math.max(...xs) - Math.min(...xs));
    const h = Math.max(least, Math.max(...ys) - Math.min(...ys));
    const left = (Math.max(...xs) + Math.min(...xs)) / 2 - w / 2;
    const top = (Math.max(...ys) + Math.min(...ys)) / 2 - h / 2;
    const block: Draft<ArrowBlock> = {
      kind: "arrow",
      position: this.position({ cx: left + w / 2, cy: top + h / 2, w, h, rot: 0, flipH: false, flipV: false }),
      points: points.map(([x, y]) => ({ x: round(((x - left) / w) * 100, 2), y: round(((y - top) / h) * 100, 2) })),
      arrowStyle: "plain",
      color: line.color.hex,
      width: this.cqw(line.width),
      startHead: line.startHead,
      endHead: line.endHead,
    };
    scope.canvas.add(block);
  }

  // ---- pictures, videos, sounds -----------------------------------------------------------------------------------------------------------

  private picture(scope: Scope, node: XmlNode, transform: Transform): void {
    const ph = Importer.placeholderOf(node);
    if (ph && scope.furniture) return;
    const chain = [node];
    if (ph) {
      const onLayout = this.findPlaceholder(scope.design.layout, ph, false);
      if (onLayout) chain.push(onLayout);
    }
    const properties = chain.map((c) => child(c, "spPr"));
    const own = properties.map((p) => readXfrm(child(p, "xfrm"))).find((b) => !!b);
    if (!own) return;
    const box = transform(own);
    const nvPr = at(node, "nvPicPr/nvPr");
    const alt = at(node, "nvPicPr/cNvPr")?.attrs.descr ?? "";

    const video = child(nvPr, "videoFile") ?? child(nvPr, "quickTimeFile");
    const audio = child(nvPr, "audioFile") ?? child(nvPr, "wavAudioFile") ?? child(nvPr, "audioCd");
    if (video || audio) {
      const embedded = descendants(nvPr, "media")[0]?.attrs["r:embed"];
      const relId = embedded ?? video?.attrs["r:link"] ?? audio?.attrs["r:link"] ?? audio?.attrs["r:embed"];
      const rel = relId ? scope.part.rels.get(relId) : undefined;
      const types = video ? VIDEO_TYPES : AUDIO_TYPES;
      const mimeType = rel && !rel.external ? types[extensionOf(rel.target)] : undefined;
      if (!rel || !mimeType || !this.archive.files[rel.target]) {
        this.issue("media-missing", scope.slide);
        this.standIn(scope, box, this.labels.media);
        return;
      }
      const assetId = this.mediaAsset(rel.target, mimeType);
      if (video) scope.canvas.add({ kind: "video", position: this.position(box), assetId, autoplay: false, loop: false, muted: false, controls: true, stopPoints: [] });
      else {
        // (Office shows a small loudspeaker; Weft's player needs room for its buttons.)
        const wide = { ...box, w: Math.max(box.w, this.slideW * 0.24), h: Math.max(box.h, this.slideH * 0.07) };
        scope.canvas.add({ kind: "audio", position: this.position(wide), assetId, autoplay: false, loop: false, appearance: "player", stopPoints: [] });
      }
      return;
    }

    const blipFill = child(node, "blipFill");
    const blip = child(blipFill, "blip");
    const vector = descendants(blip, "svgBlip")[0]?.attrs["r:embed"];
    const relId = vector ?? blip?.attrs["r:embed"] ?? blip?.attrs["r:link"];
    const geometry = properties.map((p) => child(p, "prstGeom") ?? child(p, "custGeom")).find((g) => !!g);
    this.image(scope, box, relId ? scope.part.rels.get(relId) : undefined, {
      geometry,
      line: this.lineOf(properties, child(node, "style"), scope),
      shadow: this.shadowOf(properties, scope),
      crop: child(blipFill, "srcRect"),
      alt,
    });
  }

  private image(
    scope: Scope,
    box: Box,
    rel: Relation | undefined,
    look: { geometry?: XmlNode; line?: Line | null; shadow?: ShapeShadow | null; crop?: XmlNode; alt: string },
  ): void {
    const mimeType = rel && !rel.external ? IMAGE_TYPES[extensionOf(rel.target)] : undefined;
    const bytes = rel && !rel.external ? this.archive.files[rel.target] : undefined;
    if (!rel || !mimeType || !bytes) {
      this.issue(rel && bytes ? "picture-format" : "media-missing", scope.slide);
      this.standIn(scope, box, this.labels.picture);
      return;
    }
    const side = (name: string) => Math.max(0, (numberAttr(look.crop, name) ?? 0) / 100000);
    let [l, t, r, b] = [side("l"), side("t"), side("r"), side("b")];
    if (l + r >= 0.98) l = r = 0;
    if (t + b >= 0.98) t = b = 0;
    const fullW = box.w / (1 - l - r);
    const fullH = box.h / (1 - t - b);

    // Weft shows a picture in its own proportions. One that is stretched or mirrored goes into an SVG that does just that.
    const size = imageSize(bytes);
    const stretched = !!size && box.w > 0 && box.h > 0 && Math.abs(fullW / fullH / (size.width / size.height) - 1) > 0.02;
    const wrapped = stretched || box.flipH || box.flipV;
    let assetId: string;
    let position: BlockPosition;
    let points: ImageMaskPoint[] | null = null;
    const name = rel.target.split("/").pop()?.replace(/\.[^.]+$/, "") ?? "picture";
    if (wrapped) {
      const w = round(box.w / EMU_PER_POINT, 2);
      const h = round(box.h / EMU_PER_POINT, 2);
      const mirror = box.flipH || box.flipV ? ` transform="translate(${box.flipH ? w : 0} ${box.flipV ? h : 0}) scale(${box.flipH ? -1 : 1} ${box.flipV ? -1 : 1})"` : "";
      const svg =
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g${mirror}>` +
        `<image href="${dataUrl(mimeType, bytes)}" x="${round(-l * (w / (1 - l - r)), 2)}" y="${round(-t * (h / (1 - t - b)), 2)}" width="${round(w / (1 - l - r), 2)}" height="${round(h / (1 - t - b), 2)}" preserveAspectRatio="none"/></g></svg>`;
      assetId = this.svgAsset(svg, name);
      position = this.position(box);
      [l, t, r, b] = [0, 0, 0, 0];
    } else {
      assetId = this.mediaAsset(rel.target, mimeType);
      // What was cut off stays in the file: the block is the whole picture, and a mask shows the part.
      const centre = rotatePoint(box.cx + ((r - l) * fullW) / 2, box.cy + ((b - t) * fullH) / 2, box.cx, box.cy, box.rot);
      position = this.position({ ...box, cx: centre[0], cy: centre[1], w: fullW, h: fullH });
    }

    const [x0, y0, x1, y1] = [l * 100, t * 100, (1 - r) * 100, (1 - b) * 100].map((v) => round(v, 2));
    const preset = look.geometry?.attrs.prst;
    // (A mirrored picture is mirrored in its SVG already; the corners go along.)
    const corners = preset ? roundedCorners(preset, adjustments(look.geometry), box.flipH, box.flipV) : null;
    if (preset === "ellipse") {
      points = Array.from({ length: 8 }, (_, i) => {
        const angle = (2 * Math.PI * i) / 8;
        return { x: round((x0 + x1) / 2 + ((x1 - x0) / 2) * Math.sin(angle), 2), y: round((y0 + y1) / 2 - ((y1 - y0) / 2) * Math.cos(angle), 2), smooth: true };
      });
    } else if (corners || l || t || r || b) {
      // (A mask's radius is percent of the block's width, a shape's percent of its shorter side.)
      const radius = (percent: number | undefined) => round((((percent ?? 0) / 100) * Math.min(box.w, box.h) * 100) / (wrapped ? box.w : fullW), 2);
      points = [
        { x: x0, y: y0, radius: radius(corners?.topLeft) },
        { x: x1, y: y0, radius: radius(corners?.topRight) },
        { x: x1, y: y1, radius: radius(corners?.bottomRight) },
        { x: x0, y: y1, radius: radius(corners?.bottomLeft) },
      ].map(({ radius: r, ...p }) => (r ? { ...p, radius: r } : p));
    }

    const block: Draft<ImageBlock> = { kind: "image", position, assetId, alt: look.alt };
    if (points) block.mask = { shape: preset === "ellipse" ? "ellipse" : corners ? "rounded" : "rectangle", points };
    if (look.line) block.effect = { kind: "border", color: look.line.color.hex, width: this.cqw(look.line.width), opacity: round(look.line.color.alpha) };
    else if (look.shadow) {
      const s = look.shadow;
      block.effect = { kind: "shadow", color: s.color, opacity: s.opacity, offsetX: s.offsetX, offsetY: s.offsetY, blur: s.blur };
    }
    scope.canvas.add(block);
  }

  // ---- tables, charts, SmartArt -----------------------------------------------------------------------------------------------------------

  private frame(scope: Scope, node: XmlNode, transform: Transform): void {
    const ph = Importer.placeholderOf(node);
    const frame =
      readXfrm(child(node, "xfrm")) ??
      (ph ? readXfrm(at(this.findPlaceholder(scope.design.layout, ph, false), "spPr/xfrm")) : null);
    if (!frame) return;
    const box = transform(frame);
    const data = at(node, "graphic/graphicData");
    const table = child(data, "tbl");
    if (table) {
      this.table(scope, table, box);
      return;
    }
    const uri = data?.attrs.uri ?? "";
    if (uri.endsWith("/diagram")) {
      const dataRel = scope.part.rels.get(child(data, "relIds")?.attrs["r:dm"] ?? "");
      const model = this.archive.part(dataRel?.target);
      const drawingId = descendants(model?.root, "dataModelExt")[0]?.attrs.relId;
      const drawing = this.archive.part(drawingId ? scope.part.rels.get(drawingId)?.target : undefined);
      const tree = child(drawing?.root, "spTree");
      if (drawing && tree) {
        // PowerPoint keeps a drawing of the graphic next to it, placed relative to the frame.
        const shift: Transform = (b) => transform({ ...b, cx: b.cx + frame.cx - frame.w / 2, cy: b.cy + frame.cy - frame.h / 2 });
        scope.canvas.grouped(() => this.walk({ ...scope, part: drawing }, tree.children, shift));
        return;
      }
      this.issue("smartart", scope.slide);
      this.standIn(scope, box, this.labels.smartart);
      return;
    }
    // An embedded object usually comes with a picture of itself.
    const preview = descendants(data, "pic")[0];
    if (uri.endsWith("/ole") && preview) {
      const relId = at(preview, "blipFill/blip")?.attrs["r:embed"];
      const rel = relId ? scope.part.rels.get(relId) : undefined;
      if (rel && IMAGE_TYPES[extensionOf(rel.target)]) {
        this.image(scope, box, rel, { alt: "" });
        return;
      }
    }
    const chart = /chart/i.test(uri);
    this.issue(chart ? "chart" : "object", scope.slide);
    this.standIn(scope, box, chart ? this.labels.chart : this.labels.object);
  }

  private table(scope: Scope, table: XmlNode, box: Box): void {
    const properties = child(table, "tblPr");
    const columns = childrenNamed(child(table, "tblGrid"), "gridCol").map((c) => numberAttr(c, "w") ?? 0);
    const rows = childrenNamed(table, "tr");
    if (columns.length === 0 || rows.length === 0) return;
    const total = columns.reduce((a, b) => a + b, 0) || box.w || 1;
    const widths = columns.map((w) => (w * box.w) / total);
    const styled = !!child(properties, "tableStyleId");
    const firstRow = properties?.attrs.firstRow === "1";
    const accent: Color = readColor({ name: "schemeClr", attrs: { val: "accent1" }, children: [], text: "" }, scope.scheme) ?? { hex: "#4472c4", alpha: 1 };
    const tint = (amount: number): Color => ({ hex: readColor({ name: "srgbClr", attrs: { val: accent.hex.slice(1) }, text: "", children: [{ name: "tint", attrs: { val: String(amount) }, children: [], text: "" }] }, scope.scheme)!.hex, alpha: 1 });
    const white: Color = { hex: "#ffffff", alpha: 1 };
    const context = this.textContext(scope);
    const options = this.htmlOptions(1, 0);

    const read = rows.map((row, r) =>
      childrenNamed(row, "tc").map((cell) => {
        const header = styled && r === 0 && firstRow;
        const inherited = (level: number): ParagraphStyle => {
          const base = this.inheritedStyle(scope, undefined, [{ name: "", attrs: {}, children: [], text: "" }], undefined)(level);
          return header ? mergeParagraphStyles(base, { run: { bold: true, color: white } }) : base;
        };
        let paragraphs = readParagraphs(child(cell, "txBody"), inherited, context);
        while (paragraphs.length > 0 && !hasWords(paragraphs[paragraphs.length - 1])) paragraphs = paragraphs.slice(0, -1);
        const covered = cell.attrs.hMerge === "1" || cell.attrs.vMerge === "1";
        return { node: cell, covered, paragraphs };
      }),
    );

    // The table has one size of type: what most of its letters have. (Words of another size say so themselves.)
    const letters = new Map<number, number>();
    for (const cell of read.flat()) {
      for (const run of cell.paragraphs.flatMap((p) => p.runs)) {
        if (!run.breakLine) letters.set(sizeOf(run.style, options), (letters.get(sizeOf(run.style, options)) ?? 0) + run.text.length);
      }
    }
    const size = [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? sizeOf({}, options);

    const alignOf = (paragraph: Paragraph) => (paragraph.style.align === "ctr" ? "center" : paragraph.style.align === "r" ? "right" : "left");
    const aligns = columns.map((_, c) => {
      const found = read.flatMap((cells) => (cells[c] && !cells[c].covered ? cells[c].paragraphs.filter(hasWords).map(alignOf) : []));
      return (["left", "center", "right"] as const).reduce((best, align) => (found.filter((a) => a === align).length > found.filter((a) => a === best).length ? align : best));
    });

    const fillOf = (cell: XmlNode, r: number): string | undefined => {
      let fill = readFill(child(cell, "tcPr"), scope.scheme);
      if (!fill && styled) {
        const banded = properties?.attrs.bandRow === "1";
        const odd = (r - (firstRow ? 1 : 0)) % 2 === 0;
        fill = { type: "solid", color: r === 0 && firstRow ? accent : tint(banded && odd ? 40000 : 20000) };
      }
      if (fill?.type === "solid") return fill.color.alpha >= 0.5 ? fill.color.hex : undefined;
      return fill?.type === "gradient" ? fill.stops[0]?.color.hex : undefined;
    };

    const grid: Grid = read.map((cells, r) =>
      columns.map((_, c) => {
        const cell = cells[c];
        if (!cell) return { html: "" };
        if (cell.covered) return null;
        const fill = fillOf(cell.node, r);
        const ink = tableInk(fill);
        const header = r === 0 && firstRow;
        let number = 0;
        let html = "";
        let inline = false;
        for (const paragraph of cell.paragraphs) {
          const bullet = hasWords(paragraph) ? paragraph.style.bullet : undefined;
          const mark = bullet?.kind === "number" ? `${numberLabel(bullet.type, bullet.start + number++)} ` : bullet?.kind === "char" ? `${bullet.char} ` : bullet?.kind === "picture" ? "• " : "";
          const words = paragraph.runs
            .map((run) => {
              // (What the table does by itself is not written into the words: the colour that stands out on the cell, a header's bold.)
              const style = { ...run.style };
              if (ink && style.color && style.color.alpha >= 0.999 && style.color.hex.toLowerCase() === ink) delete style.color;
              if (header) style.bold = false;
              return runHtml({ ...run, style }, size, options);
            })
            .join("");
          const align = alignOf(paragraph);
          if (align !== aligns[c] && hasWords(paragraph)) {
            html += `<div style="text-align:${align}">${escapeHtml(mark)}${words}</div>`;
            inline = false;
          } else {
            html += `${inline ? "<br>" : ""}${escapeHtml(mark)}${words}`;
            inline = true;
          }
        }
        const colSpan = numberAttr(cell.node, "gridSpan") ?? 1;
        const rowSpan = numberAttr(cell.node, "rowSpan") ?? 1;
        return { html, ...(colSpan > 1 ? { colSpan } : {}), ...(rowSpan > 1 ? { rowSpan } : {}), ...(fill ? { fill } : {}) };
      }),
    );

    // A row is as high as the file says, or as its fullest cell needs in Weft (its lines are a little further apart, and a cell has room around it).
    const heights = rows.map((row, r) => {
      let height = this.cqw(numberAttr(row, "h") ?? 0);
      read[r].forEach((cell, c) => {
        if (cell.covered || (numberAttr(cell.node, "rowSpan") ?? 1) > 1 || !cell.paragraphs.some(hasWords)) return;
        const width = this.cqw(widths.slice(c, c + (numberAttr(cell.node, "gridSpan") ?? 1)).reduce((a, b) => a + b, 0)) - 1.2 * size;
        height = Math.max(height, estimateText(cell.paragraphs.filter(hasWords), width, options).height * 1.1 + 0.8 * size);
      });
      return Math.max(height, 2.1 * size);
    });

    const data = tableOfGrid(grid, widths.map((w) => this.cqw(w)));
    scope.canvas.add({
      kind: "table",
      position: {
        x: round(((box.cx - box.w / 2) / this.slideW) * 100),
        y: round(((box.cy - box.h / 2) / this.slideH) * 100),
        width: round((box.w / this.slideW) * 100),
        height: round(heights.reduce((a, b) => a + b, 0) * this.aspect * 1.04),
      },
      columns: data.columns.map((column, c) => ({ ...column, align: aligns[c] ?? "left" })),
      rows: data.rows,
      cells: data.cells,
      tableStyle: "grid",
      headerRow: firstRow,
      headerColumn: properties?.attrs.firstCol === "1",
      fontSize: round(size, 2),
    });
  }

  // ---- slides ------------------------------------------------------------------------------------------------------------------------------

  private designOf(layoutPart: Part | undefined, master: Part): Design {
    const theme = this.archive.related(master, "theme");
    const elements = child(theme?.root, "themeElements");
    const face = (name: string) => at(elements, `fontScheme/${name}/latin`)?.attrs.typeface || "Calibri";
    return {
      master,
      layout: layoutPart,
      scheme: { theme: readThemeColors(elements), map: { ...(child(master.root, "clrMap")?.attrs ?? { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" }) } },
      majorFont: face("majorFont"),
      minorFont: face("minorFont"),
      fillStyles: at(elements, "fmtScheme/fillStyleLst"),
      lineStyles: at(elements, "fmtScheme/lnStyleLst"),
    };
  }

  private static override(part: Part | undefined): Record<string, string> | undefined {
    return at(part?.root, "clrMapOvr/overrideClrMapping")?.attrs;
  }

  /** The background of a slide: its own, else its layout's, else the master's. */
  private background(slide: Part, design: Design, scheme: ColorScheme): { fill: Fill; part: Part } | null {
    for (const part of [slide, design.layout, design.master]) {
      const bg = at(part?.root, "cSld/bg");
      if (!part || !bg) continue;
      const own = readFill(child(bg, "bgPr"), scheme);
      if (own) return { fill: own, part };
      const ref = child(bg, "bgRef");
      if (ref) {
        const color = readColor(ref, scheme);
        return color || colorElement(ref) ? { fill: color ? { type: "solid", color } : { type: "none" }, part } : null;
      }
    }
    return null;
  }

  /** What a slide has from its layout and master. */
  private furniture(scope: Scope, slide: Part, background: { fill: Fill; part: Part } | null): void {
    const { design } = scope;
    if (background) {
      const { fill, part } = background;
      if (fill.type === "picture") {
        const rel = part.rels.get(fill.relId);
        const full = this.fullSlide();
        this.image({ ...scope, part }, full, rel, { alt: "" });
      } else if (fill.type === "gradient" || (fill.type === "solid" && fill.color.hex !== "#ffffff")) {
        scope.canvas.add(this.rectangle(this.fullSlide(), fill));
      }
    }
    const shows = (part: Part | undefined) => part?.root.attrs.showMasterSp !== "0";
    if (!shows(slide)) return;
    if (shows(design.layout)) this.walk({ ...scope, part: design.master, furniture: true }, at(design.master.root, "cSld/spTree")?.children ?? [], identity);
    if (design.layout) this.walk({ ...scope, part: design.layout, furniture: true }, at(design.layout.root, "cSld/spTree")?.children ?? [], identity);
  }

  private notes(slide: Part): string {
    const notes = this.archive.related(slide, "notesSlide");
    const body = descendants(at(notes?.root, "cSld/spTree"), "sp").find((s) => Importer.placeholderOf(s)?.attrs.type === "body");
    if (!notes || !body) return "";
    const context: TextContext = { scheme: { theme: {}, map: {} }, majorFont: "", minorFont: "", linkTarget: () => undefined, pictureTarget: () => undefined };
    return readParagraphs(child(body, "txBody"), () => ({ run: {} }), context)
      .map(plainText)
      .join("\n")
      .trim();
  }

  run(): ImportResult {
    const presentation = this.archive.part("ppt/presentation.xml");
    if (!presentation) throw new PptxError("not-pptx");
    const sldSz = child(presentation.root, "sldSz");
    this.slideW = numberAttr(sldSz, "cx") || this.slideW;
    this.slideH = numberAttr(sldSz, "cy") || this.slideH;
    this.aspect = this.slideW / this.slideH;
    this.presentationStyle = child(presentation.root, "defaultTextStyle");

    const layouts: Layout[] = [];
    const layoutByKey = new Map<string, Layout>();
    const pages: Page[] = [];
    let dark = 0;

    childrenNamed(child(presentation.root, "sldIdLst"), "sldId").forEach((entry, index) => {
      const slide = this.archive.part(presentation.rels.get(entry.attrs["r:id"])?.target);
      if (!slide) return;
      const number = index + 1;
      if (slide.root.attrs.show === "0") {
        this.issue("hidden-slide", number);
        return;
      }
      const layoutPart = this.archive.related(slide, "slideLayout");
      const master = this.archive.related(layoutPart, "slideMaster") ?? this.archive.part("ppt/slideMasters/slideMaster1.xml");
      if (!master) throw new PptxError("not-pptx");
      const design = this.designOf(layoutPart, master);
      const mapping = Importer.override(slide) ?? Importer.override(layoutPart);
      const scheme: ColorScheme = mapping ? { theme: design.scheme.theme, map: { ...mapping } } : design.scheme;

      const background = this.background(slide, design, scheme);
      const back = background?.fill;
      const backColor =
        back?.type === "solid" ? back.color.hex : back?.type === "gradient" ? back.stops[0].color.hex : "#ffffff";
      const [red, green, blue] = [1, 3, 5].map((i) => parseInt(backColor.slice(i, i + 2), 16));
      if (0.299 * red + 0.587 * green + 0.114 * blue < 110) dark += 1;

      // Slides that look the same behind their own content share a layout of the module.
      const key = JSON.stringify([layoutPart?.path, background?.fill, background?.fill.type === "picture" ? background.part.path : "", slide.root.attrs.showMasterSp, mapping]);
      let layout = layoutByKey.get(key);
      if (!layout) {
        const canvas = new Canvas();
        this.furniture({ canvas, part: slide, design, scheme, slide: number, furniture: true }, slide, background);
        const name = child(layoutPart?.root, "cSld")?.attrs.name?.trim() || this.labels.layout;
        let unique = name;
        for (let i = 2; layouts.some((l) => l.name === unique); i++) unique = `${name} ${i}`;
        layout = { id: createId(), name: unique, blocks: orderedRecord(canvas.blocks) as unknown as Record<string, StaticBlock> };
        layouts.push(layout);
        layoutByKey.set(key, layout);
      }

      const canvas = new Canvas();
      this.walk({ canvas, part: slide, design, scheme, slide: number, furniture: false }, at(slide.root, "cSld/spTree")?.children ?? [], identity);
      const page: Page = {
        id: createId(),
        layoutId: layout.id,
        blocks: orderedRecord(canvas.blocks) as unknown as Record<string, Block>,
        groups: canvas.groups.map((blockIds) => ({ id: createId(), blockIds })),
        timeline: createDefaultPageTimeline(),
      };
      const notes = this.notes(slide);
      if (notes) page.notes = notes;
      pages.push(page);

      if (descendants(child(slide.root, "timing"), "cTn").some((n) => n.attrs.presetClass)) this.issue("animation", number);
      if (descendants(slide.root, "transition").length > 0) this.issue("transition", number);
    });

    if (pages.length === 0) {
      const layout: Layout = { id: createId(), name: this.labels.layout, blocks: {} };
      layouts.push(layout);
      pages.push({ id: createId(), layoutId: layout.id, blocks: {}, groups: [], timeline: createDefaultPageTimeline() });
    }

    const repeated = moveRepeatedIntoLayouts(layouts, pages, this.aspect);
    pages.forEach(syncPageTimelineEvents);

    const now = new Date().toISOString();
    const assets: AssetMeta[] = this.assets.map(({ id, fileName, mimeType }) => ({ id, fileName, mimeType }));
    const content: WeftModule = {
      id: createId(),
      title: this.title(),
      aspectRatio: Math.abs(this.aspect - 16 / 9) < 0.02 ? "16:9" : Math.abs(this.aspect - 4 / 3) < 0.02 ? "4:3" : this.aspect > 1.55 ? "16:9" : "4:3",
      createdAt: now,
      modifiedAt: now,
      variables: [],
      layouts: Object.fromEntries(layouts.map((l) => [l.id, l])),
      pages: Object.fromEntries(pages.map((p) => [p.id, p])),
      logicBlocks: {},
      sequence: orderedRecordBy<SequenceNodeRef>(
        pages.map((p) => ({ kind: "page", pageId: p.id })),
        sequenceKey,
      ) as Record<string, SequenceEntry>,
      assets,
      customFonts: [],
      colorPalette: [],
      languages: [],
      keyboardNavigationEnabled: true,
      license: { id: DEFAULT_LICENSE_ID },
    };
    if (dark * 2 > pages.length) content.brightness = "dark";
    ensureBuiltinVariables(content.variables);

    return {
      content,
      assets: this.assets,
      report: {
        slides: pages.length,
        repeated,
        issues: [...this.issues].map(([code, { count, slides }]) => ({ code, count, slides: [...slides].sort((a, b) => a - b) })),
        fonts: [...this.fonts].map(([from, to]) => ({ from, to })),
      },
    };
  }

  private title(): string {
    const own = child(this.archive.part("docProps/core.xml")?.root, "title")?.text.trim() ?? "";
    if (own && !DEFAULT_TITLES.test(own)) return own;
    const fromFile = this.options.fileName?.split(/[\\/]/).pop()?.replace(/\.(pptx|ppsx|potx|pptm)$/i, "").trim();
    return fromFile || this.labels.title;
  }
}

export function importPptx(bytes: Uint8Array, options: ImportOptions = {}): ImportResult {
  // The container of the old binary formats - which is also what a password-protected .pptx is.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) throw new PptxError("old-format");
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new PptxError("not-pptx");
  }
  return new Importer(new Archive(files), options).run();
}
