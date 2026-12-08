import { describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { importPptx, PptxError } from "../src/core/import/pptx/convert";
import { orderedValues } from "../src/core/document/ordering";
import { sequenceOf } from "../src/core/document/sequence";
import type { Block, ListBlock, Page, TextBlock } from "../src/core/types";
import { readFill } from "../src/core/import/pptx/colors";
import { presetOutline } from "../src/core/import/pptx/geometry";
import { parseXml } from "../src/core/import/pptx/xml";
import { samplePptx } from "./fixtures/pptx";

const result = importPptx(samplePptx(), { fileName: "/irgendwo/Photosynthese.pptx", labels: { chart: "Diagramm" } });
const { content, assets, report } = result;
const pages = sequenceOf(content).map((entry) => content.pages[(entry as { pageId: string }).pageId]);
const blocks = (page: Page) => orderedValues(page.blocks) as Block[];
const textOf = (block: Block) => (block.kind === "text" ? block.html : block.kind === "list" ? block.items.map((i) => i.html).join(" ") : "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ");
const find = (page: Page, words: string) => blocks(page).find((b) => textOf(b).includes(words))!;

describe("PowerPoint import", () => {
  it("makes a page of every slide that is shown, titled after the file", () => {
    expect(content.title).toBe("Photosynthese");
    expect(content.aspectRatio).toBe("16:9");
    expect(pages).toHaveLength(3);
    expect(report.slides).toBe(3);
    expect(report.issues.find((i) => i.code === "hidden-slide")?.slides).toEqual([4]);
  });

  it("gives placeholders their place and style from layout and master", () => {
    const title = find(pages[0], "Die Photosynthese") as TextBlock;
    // The layout's box (x 12.5 %, 75 % wide), 60pt centred, at the bottom of its box.
    expect(title.position.x).toBeCloseTo(12.8, 0);
    expect(title.position.width).toBeCloseTo(75, 0);
    expect(title.html).toContain("text-align:center");
    expect(title.position.y).toBeGreaterThan(25);
    // The box ends at 51 %; a little spare room may reach below.
    expect(title.position.y + title.position.height).toBeGreaterThan(50.5);
    expect(title.position.y + title.position.height).toBeLessThan(53);
    const subtitle = find(pages[0], "Zucker") as TextBlock;
    expect(subtitle.html).toContain('<font color="#196b24"><b>Zucker</b></font>');
  });

  it("keeps the notes, without hidden characters", () => {
    expect(pages[0].notes).toBe("Erst fragen, was die Klasse schon weiß.\nDann weiter.");
  });

  it("makes a list of a bulleted text", () => {
    const list = find(pages[1], "Kohlenstoffdioxid") as ListBlock;
    expect(list.kind).toBe("list");
    expect(list.marker).toBe("dot");
    expect(list.items).toHaveLength(3);
    expect(list.spacing).toBeGreaterThan(0);
  });

  it("keeps a cropped picture whole and shows the part with a mask", () => {
    const image = blocks(pages[1]).find((b) => b.kind === "image" && b.alt === "Ein Blatt");
    expect(image?.kind).toBe("image");
    if (image?.kind !== "image") return;
    expect(image.mask?.points[0].x).toBeCloseTo(10, 1);
    // 3600000 EMU are visible, nine tenths of the block.
    expect(image.position.width).toBeCloseTo((3600000 / 0.9 / 12192000) * 100, 1);
  });

  it("draws shapes: Weft's own where it has them, an outline picture where not", () => {
    const kinds = blocks(pages[1]).map((b) => (b.kind === "shape" ? b.shapeKind : b.kind));
    expect(kinds).toContain("rectangle");
    expect(kinds).toContain("star");
    expect(kinds).toContain("arrow");
    const svgs = assets.filter((a) => a.mimeType === "image/svg+xml").map((a) => new TextDecoder().decode(a.bytes));
    expect(svgs).toHaveLength(2);
    expect(svgs.some((s) => s.includes("#4ea72e"))).toBe(true);
    expect(svgs.some((s) => /<path d="M0 [\d.]+L/.test(s))).toBe(true);
    const arrow = blocks(pages[1]).find((b) => b.kind === "arrow");
    expect(arrow).toMatchObject({ color: "#e97132", endHead: true, startHead: false });
  });

  it("takes fill, outline and text colour of a styled shape from the theme, and groups it with its text", () => {
    const box = blocks(pages[1]).find((b) => b.kind === "shape" && b.cornerRadii.topLeft > 0);
    expect(box).toMatchObject({ fill: { type: "solid", color: "#156082" }, stroke: { enabled: true } });
    const words = find(pages[1], "Merke dir das!") as TextBlock;
    expect(words.html).toContain('color="#ffffff"');
    expect(pages[1].groups.some((g) => g.blockIds.includes(box!.id) && g.blockIds.includes(words.id))).toBe(true);
  });

  it("builds a table from boxes and texts, merged cells as one", () => {
    expect(find(pages[2], "Ausgangsstoff")).toBeTruthy();
    const merged = find(pages[2], "Zusammen");
    expect(merged.position.width).toBeGreaterThan(60);
    const header = blocks(pages[2]).filter((b) => b.kind === "shape" && b.fill.color === "#156082");
    expect(header).toHaveLength(2);
  });

  it("places the members of a group, takes videos along and marks charts", () => {
    const ellipse = blocks(pages[2]).find((b) => b.kind === "shape" && b.shapeKind === "ellipse")!;
    expect(ellipse.position.x).toBeCloseTo(50, 1);
    expect(ellipse.position.width).toBeCloseTo((1000000 / 12192000) * 100, 1);
    expect(blocks(pages[2]).some((b) => b.kind === "video")).toBe(true);
    expect(assets.some((a) => a.fileName === "media1.mp4" && a.mimeType === "video/mp4")).toBe(true);
    expect(find(pages[2], "Diagramm")).toBeTruthy();
    expect(report.issues.map((i) => i.code).sort()).toEqual(["animation", "chart", "hidden-slide", "transition"]);
  });

  it("puts what slides share into layouts of the module", () => {
    const layouts = Object.values(content.layouts);
    expect(layouts.map((l) => l.name).sort()).toEqual(["Title Slide", "Title and Content"]);
    for (const layout of layouts) expect(Object.values(layout.blocks)).toHaveLength(1);
    expect(pages[1].layoutId).toBe(pages[2].layoutId);
  });

  it("lists the typefaces it replaced and every asset of the module", () => {
    expect(report.fonts).toContainEqual({ from: "Calibri", to: "Lato" });
    expect(content.assets.map((a) => a.id).sort()).toEqual(assets.map((a) => a.id).sort());
  });

  it("counts the angle of a gradient the way Weft's shapes do: 90° runs from top to bottom", () => {
    const scheme = { theme: {}, map: {} };
    const fill = readFill(parseXml('<p><gradFill><gsLst><gs pos="0"><srgbClr val="000000"/></gs><gs pos="100000"><srgbClr val="ffffff"/></gs></gsLst><lin ang="5400000"/></gradFill></p>'), scheme);
    expect(fill).toMatchObject({ type: "gradient", angle: 90 });
  });

  it("keeps the tip of a callout inside the picture", () => {
    const [path] = presetOutline("wedgeRectCallout", 200, 100, {})!;
    expect(path.beyond![1]).toBeGreaterThan(100);
  });

  it("refuses what is not a presentation", () => {
    expect(() => importPptx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0]))).toThrow(PptxError);
    expect(() => importPptx(zipSync({ "weft.json": strToU8("{}") }))).toThrow(PptxError);
    expect(() => importPptx(strToU8("hallo"))).toThrow(PptxError);
  });
});
