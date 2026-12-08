import { describe, expect, it } from "vitest";
import { zipSync, strToU8, strFromU8, unzipSync } from "fflate";
import { importPptx, PptxError } from "../src/core/import/pptx/convert";
import { orderedValues } from "../src/core/document/ordering";
import { sequenceOf } from "../src/core/document/sequence";
import type { Block, Layout, ListBlock, Page, TableBlock, TextBlock } from "../src/core/types";
import { tableLayout } from "../src/core/blocks/table/render.js";
import { readFill } from "../src/core/import/pptx/colors";
import { presetOutline, roundedCorners } from "../src/core/import/pptx/geometry";
import { moveRepeatedIntoLayouts } from "../src/core/import/pptx/repeated";
import { parseXml } from "../src/core/import/pptx/xml";
import { fontFor } from "../src/core/import/pptx/text";
import { buildFontFaceCss } from "../src/core/fonts/fontFaceCss";
import { CURATED_FONT_FAMILIES } from "../src/core/fonts/curatedFonts";
import { png, samplePptx } from "./fixtures/pptx";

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

  it("makes a table of a table: columns, highlights and merged cells", () => {
    const table = blocks(pages[2]).find((b) => b.kind === "table") as TableBlock;
    expect(table).toMatchObject({ headerRow: true, headerColumn: false, tableStyle: "grid" });
    expect(table.columns).toHaveLength(2);
    expect(table.position.width).toBeGreaterThan(60);
    const seen = tableLayout(table).flatMap((row) => row.cells.map((place) => ({ ...place, words: (place.cell?.html ?? "").replace(/<[^>]+>/g, "") })));
    expect(seen.find((p) => p.words === "Rolle")?.cell?.fill).toBe("#156082");
    // (The rows below are banded in lighter shades of it.)
    expect(seen.find((p) => p.words === "Ausgangsstoff")?.cell?.fill).toBe("#a1bfcd");
    expect(seen.find((p) => p.words === "Zusammen")?.colSpan).toBe(2);
    // (The white words of the header are what the table writes on that colour by itself.)
    expect(seen[0].cell?.html).not.toContain("#ffffff");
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

describe("what many slides have in common", () => {
  const shape = (x: number, y: number, extra: object = {}) => ({ kind: "shape", position: { x, y, width: 10, height: 10 }, ...extra });
  const layout = { id: "l", name: "Titelfolie", blocks: {} } as Layout;
  const page = (id: string, blocks: object[], groups: Page["groups"] = []) =>
    ({ id, layoutId: "l", groups, blocks: Object.fromEntries(blocks.map((b, i) => [`${id}-${i}`, { ...b, id: `${id}-${i}`, order: `a${i}` }])) }) as unknown as Page;

  it("moves it into a layout, where the slide then looks the same", () => {
    const logo = shape(0, 0);
    const footer = shape(0, 90);
    const pages = [page("a", [logo, footer, shape(30, 30)]), page("b", [logo, footer, shape(50, 50)]), page("c", [logo, footer]), page("d", [shape(70, 70)])];
    const layouts = [layout];
    expect(moveRepeatedIntoLayouts(layouts, pages, 16 / 9)).toBe(2);
    expect(pages.slice(0, 3).map((p) => Object.keys(p.blocks).length)).toEqual([1, 1, 0]);
    const made = layouts.find((l) => l.id === pages[0].layoutId)!;
    expect(made.name).toBe("Titelfolie 2");
    expect(Object.values(made.blocks)).toHaveLength(2);
    expect(pages[3].layoutId).toBe("l");
  });

  it("leaves what lies on top of something of the slide's own", () => {
    const bar = shape(0, 0);
    const picture = shape(5, 5, { sides: 9 });
    const pages = [page("a", [bar]), page("b", [bar]), page("c", [bar]), page("d", [picture, bar])];
    const layouts = [layout];
    moveRepeatedIntoLayouts(layouts, pages, 16 / 9);
    expect(Object.keys(pages[3].blocks)).toHaveLength(2);
    expect(pages[3].layoutId).toBe("l");
  });

  it("moves a group only as a whole, and nothing that only two slides have", () => {
    const frame = shape(0, 0);
    const group = [{ id: "g", blockIds: ["a-0", "a-1"] }];
    const pages = [page("a", [frame, shape(40, 40)], group), page("b", [frame]), page("c", [frame])];
    const layouts = [layout];
    moveRepeatedIntoLayouts(layouts, pages, 16 / 9);
    expect(Object.keys(pages[0].blocks)).toHaveLength(2);
    const two = [page("a", [frame]), page("b", [frame]), page("c", [shape(60, 60)])];
    expect(moveRepeatedIntoLayouts([{ ...layout }], two, 16 / 9)).toBe(0);
  });
});

describe("rounded rectangles", () => {
  it("rounds the corners the shape of PowerPoint rounds, mirrored with it", () => {
    expect(roundedCorners("round2DiagRect", {}, false, false)).toEqual({ topLeft: 16.667, topRight: 0, bottomRight: 16.667, bottomLeft: 0 });
    expect(roundedCorners("round2DiagRect", {}, true, false)).toEqual({ topLeft: 0, topRight: 16.667, bottomRight: 0, bottomLeft: 16.667 });
    expect(roundedCorners("round1Rect", { adj: 20000 }, false, true)).toEqual({ topLeft: 0, topRight: 0, bottomRight: 20, bottomLeft: 0 });
    expect(roundedCorners("rect", {}, false, false)).toBeNull();
  });
});

describe("bullets that are pictures", () => {
  // The master's body style gets a picture as its bullet - the id of that picture is one of the master's, not of the slide's.
  const withPictureBullets = (change: (slide: string) => string = (slide) => slide) => {
    const files = unzipSync(samplePptx());
    const edit = (path: string, how: (text: string) => string) => (files[path] = strToU8(how(strFromU8(files[path]))));
    edit("ppt/slideMasters/slideMaster1.xml", (text) => text.replace('<a:buChar char="•"/>', '<a:buBlip><a:blip r:embed="rId9"/></a:buBlip>'));
    edit("ppt/slideMasters/_rels/slideMaster1.xml.rels", (text) =>
      text.replace("</Relationships>", '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/bullet.png"/></Relationships>'),
    );
    edit("ppt/slides/slide2.xml", change);
    files["ppt/media/bullet.png"] = png(20, 16, [200, 20, 20]);
    const { content, assets } = importPptx(zipSync(files));
    const page = content.pages[(sequenceOf(content)[1] as { pageId: string }).pageId];
    return { page, assets, picture: files["ppt/media/bullet.png"] };
  };

  it("makes a list with the picture as its mark", () => {
    const { page, assets, picture } = withPictureBullets();
    const list = find(page, "Kohlenstoffdioxid") as ListBlock;
    expect(list).toMatchObject({ kind: "list", marker: "image", markerColor: null });
    expect(assets.find((a) => a.id === list.markerAssetId)?.bytes).toEqual(picture);
    // 0.75 of the text's size (28pt Calibri, a little smaller as Lato) on a slide 960pt wide, in the list's 1.7cqw.
    expect(list.markerSize).toBeCloseTo((0.75 * 28 * 0.94 * (100 / 960)) / 1.7, 1);
  });

  it("puts the picture into a text where a list cannot say it", () => {
    const { page } = withPictureBullets((slide) => slide.replace(/<a:p>(?=<a:r><a:rPr lang="de-DE"\/><a:t>Wasser)/, '<a:p><a:pPr lvl="1"/>'));
    const text = find(page, "Kohlenstoffdioxid") as TextBlock;
    expect(text.kind).toBe("text");
    expect(text.html).toContain('<img src="data:image/png;base64,');
  });
});

describe("the light cut of Open Sans", () => {
  it("is a typeface of its own, with the bold of Open Sans", async () => {
    expect(fontFor("Open Sans Light", CURATED_FONT_FAMILIES).family).toBe("Open Sans Light");
    expect(fontFor("Segoe UI Light", CURATED_FONT_FAMILIES).family).toBe("Open Sans Light");
    const module = { ...content, customFonts: [], pages: { a: { ...pages[0], blocks: { t: { ...(find(pages[0], "Zucker") as TextBlock), html: '<font face="Open Sans Light">x</font>' } } } } };
    const css = await buildFontFaceCss(module as never, async (file) => file, async () => "");
    expect(css).toMatch(/font-family:'Open Sans Light';font-style:normal;font-weight:300;/);
    expect(css).toContain(`font[face="Open Sans Light"] :is(b,strong)`);
  });
});
