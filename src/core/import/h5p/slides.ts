import { defaultShapeCornerRadii, defaultShapeGradient, defaultShapeShadow, defaultShapeStroke } from "../../document/shapeDefaults";
import { atoms, linkAtom, realTitle, videoAtom, onlyTable } from "./atoms";
import type { Atom } from "./atoms";
import { box, round } from "./builder";
import type { Box, Builder, Draft } from "./builder";
import { flow } from "./flow";
import { escapeHtml, hexColor, plain, richHtml } from "./html";
import { list, nodeOf, num, obj, str, typeName } from "./package";
import type { H5pNode, Params } from "./package";

/**
 * A course presentation: slides with elements at places in percent. Its slides are twice as wide as high, and an element's text is 12px of 640 - the
 * module gets the same shape, so that everything stands where it stood.
 */
export const SLIDE_ASPECT = 2;
const TEXT_SIZE = 1.875;
const TEXTS = new Set(["AdvancedText", "Text", "Table", "ContinuousText"]);

function backgroundOf(b: Builder, selector: Params, fill: string, image: string): Draft["background"] {
  const asset = b.asset(selector[image], "image");
  if (asset) return { assetId: asset.id };
  const color = hexColor(str(selector[fill]));
  return color && color !== "#ffffff" ? { color } : undefined;
}

function shape(page: Draft, at: Box, params: Params): void {
  const kind = str(params.type) || "rectangle";
  const line = obj(params.line);
  const look = obj(params.shape);
  // (Widths are pixels of a slide 640 wide.)
  const cqw = (px: unknown) => round((num(Number(px)) * 100) / 640);
  if (kind === "horizontal-line" || kind === "vertical-line") {
    const points =
      kind === "horizontal-line"
        ? [
            { x: 0, y: 50 },
            { x: 100, y: 50 },
          ]
        : [
            { x: 50, y: 0 },
            { x: 50, y: 100 },
          ];
    page.add({ kind: "arrow", position: at, points, arrowStyle: "plain", color: hexColor(str(line.borderColor)) ?? "#000000", width: cqw(line.borderWidth || 1), startHead: false, endHead: false });
    return;
  }
  const fill = hexColor(str(look.fillColor));
  const border = cqw(look.borderWidth);
  const radius = Math.min(50, num(Number(look.borderRadius)) * 2);
  page.add({
    kind: "shape",
    position: at,
    shapeKind: kind === "circle" ? "ellipse" : "rectangle",
    cornerRadii: { ...defaultShapeCornerRadii(), topLeft: radius, topRight: radius, bottomLeft: radius, bottomRight: radius },
    sides: 6,
    starPoints: 5,
    starInnerRadius: 45,
    fill: fill ? { type: "solid", color: fill, opacity: 1, gradient: defaultShapeGradient() } : { type: "none", color: "#ffffff", opacity: 1, gradient: defaultShapeGradient() },
    stroke: { ...defaultShapeStroke(), enabled: border > 0, color: hexColor(str(look.borderColor)) ?? "#000000", width: border || defaultShapeStroke().width },
    shadow: { ...defaultShapeShadow(), enabled: false },
  });
}

/** A point on the slide that opens a window, for an element that is shown as a button. */
function asButton(b: Builder, page: Draft, at: Box, title: string, body: string, imageAssetId: string | null): void {
  page.add({
    kind: "revealer",
    position: box(at.x, at.y, 4, b.vertical(4)),
    icon: "info",
    color: "#1a73d9",
    title: title || body.split("\n")[0]?.slice(0, 60) || "…",
    body: title === body ? "" : body,
    imageAssetId,
    imageAlt: "",
    button: null,
    windowStyle: "light",
  });
}

/** Puts an element into its place; what does not fit there is added to `after`, for pages that follow the slide. */
function element(b: Builder, page: Draft, node: H5pNode, entry: Params, at: Box, after: Atom[]): void {
  const type = typeName(node.library);
  const params = node.params;
  const button = entry.displayAsButton === true;
  const title = plain(str(entry.title)) || realTitle(node);
  if (TEXTS.has(type)) {
    if (button) return asButton(b, page, at, title, plain(str(params.text)), null);
    const table = onlyTable(str(params.text), TEXT_SIZE);
    if (table) return void page.add({ ...table, position: at });
    const html = richHtml(str(params.text), { size: TEXT_SIZE });
    if (!html) return;
    const opacity = num(entry.backgroundOpacity) / 100;
    page.add({
      kind: "text",
      position: at,
      html,
      ...(opacity > 0 ? { box: { fill: "#ffffff", fillOpacity: round(opacity), borderColor: null, borderOpacity: 1, borderWidth: 0, radius: 0, padding: 0.9 } } : {}),
    });
    return;
  }
  if (type === "Image") {
    const asset = b.asset(params.file, "image");
    if (!asset) return;
    if (button) return asButton(b, page, at, title, plain(str(params.alt)), asset.id);
    b.image(page, at, asset, plain(str(params.alt)), "top");
    return;
  }
  if (type === "Shape") return shape(page, at, params);
  if (type === "Nil") return;
  const own = type === "Video" ? videoAtom(b, params.sources) : type === "Link" ? linkAtom(b, params) : null;
  const list_ = own ?? atoms(b, node, TEXT_SIZE);
  const [first, ...rest] = list_;
  if (!first) return;
  // A task wants its room: it may reach further down than the element did - but if that is still far too little, it gets a page of its own.
  const wanted = first.height(at.width);
  const height = first.task ? Math.min(100 - at.y - 1, Math.max(at.height, wanted)) : at.height;
  if (first.pages) {
    after.push(...list_);
    return;
  }
  if (first.task && (button || page.hasTask || height < wanted * 0.65 || at.width < 35)) {
    b.issue("own-page", type);
    after.push(...list_);
    return;
  }
  first.place(page, box(at.x, at.y, at.width, height));
  if (first.task) page.hasTask = true;
  after.push(...rest);
}

export function coursePresentation(b: Builder, params: Params): void {
  const presentation = obj(params.presentation);
  const behind = backgroundOf(b, obj(presentation.globalBackgroundSelector), "fillGlobalBackground", "imageGlobalBackground");
  const slides = list(presentation.slides).map(obj);
  const pageOfSlide: Draft[] = [];
  const jumps: { page: Draft; at: Box; entry: Params; title: string }[] = [];

  slides.forEach((slide, index) => {
    const page = b.newPage();
    pageOfSlide[index] = page;
    page.background = backgroundOf(b, obj(slide.slideBackgroundSelector), "fillSlideBackground", "imageSlideBackground") ?? behind;
    for (const keyword of list(slide.keywords)) if (plain(str(obj(keyword).main))) page.notes.push(plain(str(obj(keyword).main)));
    const after: Atom[] = [];
    for (const entry of list(slide.elements).map(obj)) {
      const at = box(num(entry.x), num(entry.y), num(entry.width, 40), num(entry.height, 40));
      const comment = plain(str(entry.solution));
      if (comment) page.notes.push(comment);
      const node = nodeOf(entry.action);
      if (node) element(b, page, node, entry, at, after);
      const jump = str(entry.goToSlideType);
      if (jump === "next" || jump === "previous" || num(entry.goToSlide) >= 1) jumps.push({ page, at, entry, title: plain(str(entry.title)) || (node ? realTitle(node) : "") });
    }
    if (after.length > 0) {
      const empty = page.blocks.length === 0;
      const pages = flow(b, after, empty ? { first: page } : {});
      for (const extra of pages) extra.background ??= page.background;
    }
  });

  // (Buttons that lead to a slide need that slide to be there: they come last - invisible, over what was to be clicked.)
  for (const { page, at, entry, title } of jumps) {
    const type = str(entry.goToSlideType);
    const target = pageOfSlide[num(entry.goToSlide) - 1];
    if (type !== "next" && type !== "previous" && !target) continue;
    const text = title || b.labels.next;
    page.add({
      kind: "button",
      position: at,
      text,
      html: `<span style="color:transparent">${escapeHtml(text)}</span>`,
      appearance: { background: null, borderWidth: 0 },
      action: type === "next" ? "advance" : type === "previous" ? "prev" : "goto",
      ...(type !== "next" && type !== "previous" ? { targetPageId: target.id } : {}),
    });
  }
}
