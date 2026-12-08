import { createId } from "../../id";
import type { Block, BlockEffect, Layout, NewBlock, Page, PageTrigger, StaticBlock, VariableEffect } from "../../types";
import { orderedRecord } from "../../document/ordering";
import { defaultEntranceEffect, defaultExitEffect } from "../../document/blockEffects";
import { blockEffectNodeId, computeAdvanceChainTail, createDefaultPageTimeline, setTriggerEdge } from "../../document/pageTimeline";
import { defaultShapeCornerRadii, defaultShapeGradient, defaultShapeShadow, defaultShapeStroke } from "../../document/shapeDefaults";
import { IMAGE_TYPES, VIDEO_TYPES, AUDIO_TYPES, extensionOf, imageSize } from "../media";
import type { ImportedAsset } from "../media";
import { richHtml, textHeight } from "./html";
import type { HtmlLook } from "./html";
import type { H5pCopyright, H5pFile, H5pNode, H5pPackage } from "./package";
import type { H5pLabels } from "./labels";

/** What is being made of an H5P file: its pages, the files that go with them, the points - and what could not come over. */

export type H5pIssueCode =
  | "unsupported"
  | "external-media"
  | "video-external"
  | "video-download"
  | "missing-media"
  | "feedback"
  | "tips"
  | "drag-words"
  | "drag-targets"
  | "own-page"
  | "subtitles"
  | "video-jumps"
  | "question-pool";

/** A place on the slide, in percent of its width and height. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

type DraftBlock<B extends Block = Block> = B extends Block ? Omit<B, "order" | "id" | "entranceEffect" | "exitEffect"> : never;

export const round = (n: number, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits;
export const box = (x: number, y: number, width: number, height: number): Box => ({ x: round(x), y: round(y), width: round(width), height: round(height) });

export class Draft {
  readonly id = createId();
  readonly blocks: NewBlock[] = [];
  readonly timeline = createDefaultPageTimeline();
  readonly notes: string[] = [];
  /** A colour ("#rrggbb") or an asset behind the page; absent: the plain layout. */
  background?: { color?: string; assetId?: string };
  /** A page that only its own buttons leave (a branching scenario). */
  noWeiter = false;
  /** Something to do is on it already. */
  hasTask = false;

  add(block: DraftBlock, effects: { entrance?: BlockEffect; exit?: BlockEffect } = {}): string {
    const id = createId();
    this.blocks.push({ ...block, id, entranceEffect: effects.entrance ?? defaultEntranceEffect(), exitEffect: effects.exit ?? defaultExitEffect() } as unknown as NewBlock);
    return id;
  }

  block(id: string): NewBlock | undefined {
    return this.blocks.find((b) => b.id === id);
  }

  /** The block appears at the learner's next Weiter, after everything else that waits for one. */
  onWeiter(id: string): void {
    const block = this.block(id);
    if (!block) return;
    block.entranceEffect = { type: "fade", durationMs: 400 };
    const page = this.page(null);
    const event = blockEffectNodeId(id, "entrance");
    const from = computeAdvanceChainTail(page, event);
    setTriggerEdge(this.timeline, event, from, 0, "advance");
    setTriggerEdge(this.timeline, "end", event, 0, "advance");
  }

  trigger(from: string, to: string): void {
    const trigger: PageTrigger = { from, to, delayMs: 0, weiter: false };
    let key = `t:${to}`;
    for (let n = 2; key in this.timeline.triggers; n++) key = `t:${to}:${n}`;
    this.timeline.triggers[key] = trigger;
  }

  page(layoutId: string | null): Page {
    const page: Page = {
      id: this.id,
      layoutId,
      blocks: orderedRecord(this.blocks) as unknown as Record<string, Block>,
      groups: [],
      timeline: this.timeline,
    };
    if (this.notes.length > 0) page.notes = this.notes.join("\n");
    return page;
  }
}

export class Builder {
  readonly assets: ImportedAsset[] = [];
  readonly pages: Draft[] = [];
  readonly issues = new Map<H5pIssueCode, { count: number; details: Set<string> }>();
  /** The media whose authors or licences are known, for the page of credits. */
  readonly credits = new Map<string, H5pCopyright>();
  /** The id of the variable that counts the points, once something gives any; how many there are to be had. */
  pointsVariable: string | null = null;
  maxPoints = 0;
  /** Makes the pages of a content that has its own (a presentation or a video inside something else); set by convert.ts. */
  nested: (node: H5pNode) => void = () => {};
  private assetByPath = new Map<string, { id: string; width?: number; height?: number }>();
  private fileNames = new Set<string>();

  constructor(
    readonly source: H5pPackage,
    readonly labels: H5pLabels,
    /** Width divided by height of the slides. */
    readonly aspect: number,
    /** Files that lie elsewhere and have been fetched, by their address (see remote.ts). */
    readonly downloads: ReadonlyMap<string, Uint8Array> = new Map(),
  ) {}

  issue(code: H5pIssueCode, detail?: string): void {
    const entry = this.issues.get(code) ?? { count: 0, details: new Set<string>() };
    entry.count += 1;
    if (detail) entry.details.add(detail);
    this.issues.set(code, entry);
  }

  newPage(): Draft {
    const page = new Draft();
    this.pages.push(page);
    return page;
  }

  /** The effects of a right answer: a point (or `points` of them) more. */
  point(points = 1): VariableEffect[] {
    this.pointsVariable ??= createId();
    return [{ variableId: this.pointsVariable, op: "add", value: points }];
  }

  // ---- files ------------------------------------------------------------------------------------------------------------------------------

  /** The file as an asset of the module; null (and noted) when it is not inside the H5P file or of a kind Weft cannot show. */
  asset(value: unknown, kind: "image" | "video" | "audio"): { id: string; width?: number; height?: number } | null {
    const file = (value ?? {}) as H5pFile;
    const path = typeof file.path === "string" ? file.path : "";
    if (!path) return null;
    const elsewhere = /^([a-z]+:)?\/\//i.test(path);
    const fetched = elsewhere ? this.downloads.get(path.replace(/^\/\//, "https://")) : undefined;
    if (elsewhere && !fetched) {
      this.issue("external-media", path);
      return null;
    }
    const known = this.assetByPath.get(path);
    if (known) return known;
    const bytes = fetched ?? this.source.file(path);
    const types = kind === "image" ? IMAGE_TYPES : kind === "video" ? VIDEO_TYPES : AUDIO_TYPES;
    // (An address may end in a question; one without an ending is taken for what the file says it is.)
    let clean = path.replace(/#.*$/, "");
    if (fetched) clean = clean.replace(/\?.*$/, "");
    if (fetched && !types[extensionOf(clean)]) clean += `.${(file.mime ?? "").split("/")[1] || "mp4"}`;
    const mimeType = types[extensionOf(clean)];
    if (!bytes || !mimeType) {
      this.issue("missing-media", clean);
      return null;
    }
    const id = createId();
    let fileName = clean.split("/").pop() || kind;
    const dot = fileName.lastIndexOf(".");
    for (let i = 2; this.fileNames.has(fileName.toLowerCase()); i++) fileName = `${fileName.slice(0, dot)}-${i}${fileName.slice(dot)}`;
    this.fileNames.add(fileName.toLowerCase());
    this.assets.push({ id, fileName, mimeType, bytes });
    const size = kind === "image" ? imageSize(bytes) : null;
    const entry = { id, width: size?.width ?? file.width, height: size?.height ?? file.height };
    this.assetByPath.set(path, entry);
    const copyright = file.copyright;
    if (copyright && (copyright.author || copyright.source)) this.credits.set(fileName, copyright);
    return entry;
  }

  // ---- things that are put on pages ---------------------------------------------------------------------------------------------------------

  /** cqw (percent of the slide's width) as percent of its height. */
  vertical(cqw: number): number {
    return cqw * this.aspect;
  }

  textHeight(html: string, width: number, size: number): number {
    return this.vertical(textHeight(html, width, size));
  }

  text(page: Draft, at: Box, source: string, look: HtmlLook): string | null {
    const html = richHtml(source, look);
    return html ? page.add({ kind: "text", position: at, html }) : null;
  }

  rectangle(page: Draft, at: Box, color: string, opacity = 1, radius = 0, effects: { entrance?: BlockEffect } = {}): string {
    return page.add(
      {
        kind: "shape",
        position: at,
        shapeKind: "rectangle",
        cornerRadii: { ...defaultShapeCornerRadii(), topLeft: radius, topRight: radius, bottomLeft: radius, bottomRight: radius },
        sides: 6,
        starPoints: 5,
        starInnerRadius: 45,
        fill: { type: "solid", color, opacity, gradient: defaultShapeGradient() },
        stroke: { ...defaultShapeStroke(), enabled: false },
        shadow: { ...defaultShapeShadow(), enabled: false },
      } as DraftBlock,
      effects,
    );
  }

  /** The picture as large as it fits into the box, without being pulled out of shape. */
  image(page: Draft, at: Box, asset: { id: string; width?: number; height?: number }, alt: string, translateY: "top" | "middle" = "middle"): string {
    let { x, y, width, height } = at;
    if (asset.width && asset.height) {
      const wanted = this.vertical((width * asset.height) / asset.width);
      if (wanted <= height) {
        if (translateY === "middle") y += (height - wanted) / 2;
        height = wanted;
      } else {
        const narrow = (width * height) / wanted;
        x += (width - narrow) / 2;
        width = narrow;
      }
    }
    return page.add({ kind: "image", position: box(x, y, width, height), assetId: asset.id, alt });
  }

  /** The layouts for what stands behind the pages: one for the plain ones, one for every colour or picture. */
  layouts(): { all: () => Layout[]; layoutOf: (page: Draft) => string } {
    const byKey = new Map<string, Layout>();
    const layoutOf = (page: Draft) => {
      const key = JSON.stringify(page.background ?? null);
      let layout = byKey.get(key);
      if (!layout) {
        const behind = new Draft();
        const full = box(0, 0, 100, 100);
        if (page.background?.color) this.rectangle(behind, full, page.background.color);
        if (page.background?.assetId) behind.add({ kind: "image", position: full, assetId: page.background.assetId, alt: "" });
        const name = byKey.size === 0 ? this.labels.layout : `${this.labels.layout} ${byKey.size + 1}`;
        layout = { id: createId(), name, blocks: orderedRecord(behind.blocks) as unknown as Record<string, StaticBlock> };
        byKey.set(key, layout);
      }
      return layout.id;
    };
    return { all: () => [...byKey.values()], layoutOf };
  }
}
