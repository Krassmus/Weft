// A small PowerPoint presentation made by hand, the way PowerPoint writes one (theme, master, two layouts, slides that inherit from them), for the tests of
// the import. It has no more than the parts the importer reads - PowerPoint itself would want a few more.
import { strToU8, zipSync } from "fflate";
import { deflateSync } from "node:zlib";

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
const xml = (body: string) => strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`);
const rels = (list: [string, string, string, boolean?][]) =>
  xml(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, target, external]) => `<Relationship Id="${id}" Type="${REL}${type}" Target="${target}"${external ? ' TargetMode="External"' : ""}/>`).join("")}</Relationships>`);

/** A PNG of one colour with a darker frame. */
export function png(width: number, height: number, [r, g, b]: [number, number, number]): Uint8Array {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const edge = x < 6 || y < 6 || x >= width - 6 || y >= height - 6;
      raw.set(edge ? [r / 2, g / 2, b / 2] : [r, g, b], y * (width * 3 + 1) + 1 + x * 3);
    }
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xffffffff;
    for (const byte of body) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

const xfrm = (x: number, y: number, w: number, h: number, attrs = "") => `<a:xfrm${attrs}><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const nv = (id: number, name: string, ph = "") => `<p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr>`;
const para = (text: string, pPr = "", rPr = "") => `<a:p>${pPr}<a:r><a:rPr lang="de-DE"${rPr}/><a:t>${text}</a:t></a:r></a:p>`;
const body = (paragraphs: string, bodyPr = "<a:bodyPr/>") => `<p:txBody>${bodyPr}<a:lstStyle/>${paragraphs}</p:txBody>`;
export const shape = (id: number, spPr: string, text = "", extra: { ph?: string; style?: string } = {}) =>
  `<p:sp>${nv(id, "Shape " + id, extra.ph)}<p:spPr>${spPr}</p:spPr>${extra.style ?? ""}${text}</p:sp>`;
const geom = (prst: string, adj = "") => `<a:prstGeom prst="${prst}"><a:avLst>${adj}</a:avLst></a:prstGeom>`;
const solid = (hex: string) => `<a:solidFill><a:srgbClr val="${hex}"/></a:solidFill>`;
const scheme = (name: string) => `<a:solidFill><a:schemeClr val="${name}"/></a:solidFill>`;
const style = `<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>`;

const tree = (content: string) => `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${content}</p:spTree></p:cSld>`;
const slide = (content: string, rest = "", attrs = "") => xml(`<p:sld ${NS}${attrs}>${tree(content)}${rest}</p:sld>`);

const theme = xml(`<a:theme ${NS} name="Test"><a:themeElements><a:clrScheme name="T">
<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="0E2841"/></a:dk2><a:lt2><a:srgbClr val="E8E8E8"/></a:lt2>
<a:accent1><a:srgbClr val="156082"/></a:accent1><a:accent2><a:srgbClr val="E97132"/></a:accent2><a:accent3><a:srgbClr val="196B24"/></a:accent3><a:accent4><a:srgbClr val="0F9ED5"/></a:accent4><a:accent5><a:srgbClr val="A02B93"/></a:accent5><a:accent6><a:srgbClr val="4EA72E"/></a:accent6>
<a:hlink><a:srgbClr val="467886"/></a:hlink><a:folHlink><a:srgbClr val="96607D"/></a:folHlink></a:clrScheme>
<a:fontScheme name="T"><a:majorFont><a:latin typeface="Aptos Display"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>
<a:fmtScheme name="T"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"/><a:ln w="19050"/></a:lnStyleLst></a:fmtScheme></a:themeElements></a:theme>`);

const level = (size: number, extra = "", attrs = "") => `<a:lvl1pPr${attrs}>${extra}<a:defRPr sz="${size}">${scheme("tx1")}<a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr>`;

const master = xml(`<p:sldMaster ${NS}>${tree(
  shape(2, `${xfrm(838200, 365125, 10515600, 1325563)}${geom("rect")}`, body(para("Titel", "", ""), '<a:bodyPr anchor="ctr"/>'), { ph: '<p:ph type="title"/>' }) +
    shape(3, `${xfrm(838200, 1825625, 10515600, 4351338)}${geom("rect")}`, body(para("Text")), { ph: '<p:ph type="body" idx="1"/>' }) +
    // A coloured bar at the bottom: furniture of every slide.
    shape(4, `${xfrm(0, 6583680, 12192000, 274320)}${geom("rect")}${scheme("accent1")}`),
)}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
<p:txStyles><p:titleStyle><a:lvl1pPr><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:defRPr sz="4400">${scheme("tx1")}<a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>
<p:bodyStyle>${level(2800, '<a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:spcBef><a:spcPts val="1000"/></a:spcBef><a:buFont typeface="Arial"/><a:buChar char="•"/>', ' marL="228600" indent="-228600"')}</p:bodyStyle>
<p:otherStyle>${level(1800)}</p:otherStyle></p:txStyles></p:sldMaster>`);

const layout = (name: string, content: string) => xml(`<p:sldLayout ${NS}>${tree(content).replace("<p:cSld>", `<p:cSld name="${name}">`)}</p:sldLayout>`);

const titleLayout = layout(
  "Title Slide",
  shape(2, xfrm(1524000, 1122363, 9144000, 2387600), `<p:txBody><a:bodyPr anchor="b"/><a:lstStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="6000"/></a:lvl1pPr></a:lstStyle><a:p/></p:txBody>`, { ph: '<p:ph type="ctrTitle"/>' }) +
    shape(3, xfrm(1524000, 3602038, 9144000, 1655762), `<p:txBody><a:bodyPr/><a:lstStyle><a:lvl1pPr marL="0" indent="0" algn="ctr"><a:buNone/><a:defRPr sz="2400"/></a:lvl1pPr></a:lstStyle><a:p/></p:txBody>`, { ph: '<p:ph type="subTitle" idx="1"/>' }),
);
const contentLayout = layout("Title and Content", shape(2, "", body("<a:p/>"), { ph: '<p:ph type="title"/>' }) + shape(3, "", body("<a:p/>"), { ph: '<p:ph idx="1"/>' }));

const titleSlide = slide(
  shape(2, "", body(para("Die Photosynthese")), { ph: '<p:ph type="ctrTitle"/>' }) +
    shape(3, "", body(`<a:p><a:r><a:rPr lang="de-DE"/><a:t>Wie Pflanzen aus Licht </a:t></a:r><a:r><a:rPr lang="de-DE" b="1">${solid("196B24")}</a:rPr><a:t>Zucker</a:t></a:r><a:r><a:rPr lang="de-DE"/><a:t> machen</a:t></a:r></a:p>`), { ph: '<p:ph type="subTitle" idx="1"/>' }),
  '<p:transition><p:fade/></p:transition>',
);

const picture = (id: number, relId: string, spPr: string, crop = "", nvPr = "", descr = "") =>
  `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}" descr="${descr}"/><p:cNvPicPr/><p:nvPr>${nvPr}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${relId}"/>${crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${spPr}</p:spPr></p:pic>`;

const contentSlide = slide(
  shape(2, "", body(para("Was die Pflanze braucht")), { ph: '<p:ph type="title"/>' }) +
    shape(3, xfrm(838200, 1825625, 5181600, 3000000), body(para("Licht") + para("Wasser") + para("Kohlenstoffdioxid")), { ph: '<p:ph idx="1"/>' }) +
    // 400×300 pixels shown at 4:3, a tenth cut off on the left.
    picture(4, "rId2", `${xfrm(6858000, 1825625, 3600000, 3000000)}${geom("rect")}`, '<a:srcRect l="10000"/>', "", "Ein Blatt") +
    shape(5, `${xfrm(838200, 5200000, 3000000, 900000)}${geom("roundRect")}`, body(para("Merke dir das!", '<a:pPr algn="ctr"/>'), '<a:bodyPr anchor="ctr"/>'), { style }) +
    `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="6" name="Arrow"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm(4000000, 5650000, 2000000, 0)}${geom("straightConnector1")}<a:ln w="38100">${scheme("accent2")}<a:tailEnd type="triangle"/></a:ln></p:spPr></p:cxnSp>` +
    shape(7, `${xfrm(6300000, 5150000, 1000000, 1000000)}${geom("star5")}${solid("FFC000")}`) +
    shape(8, `${xfrm(7600000, 5200000, 1600000, 900000)}${geom("rightArrow")}${scheme("accent6")}`) +
    shape(9, `${xfrm(9500000, 5200000, 1000000, 900000)}<a:custGeom><a:pathLst><a:path w="100" h="100"><a:moveTo><a:pt x="0" y="100"/></a:moveTo><a:lnTo><a:pt x="50" y="0"/></a:lnTo><a:arcTo wR="50" hR="50" stAng="16200000" swAng="5400000"/><a:lnTo><a:pt x="100" y="100"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>${solid("A02B93")}`),
  '<p:timing><p:tnLst><p:par><p:cTn id="1" presetClass="entr"/></p:par></p:tnLst></p:timing>',
);

const cell = (text: string, extra = "") => `<a:tc${extra}><a:txBody><a:bodyPr/><a:lstStyle/>${para(text)}</a:txBody><a:tcPr/></a:tc>`;
const table =
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="3" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="838200" y="1825625"/><a:ext cx="8000000" cy="1112520"/></p:xfrm>` +
  `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"><a:tableStyleId>{5C22544A}</a:tableStyleId></a:tblPr><a:tblGrid><a:gridCol w="4000000"/><a:gridCol w="4000000"/></a:tblGrid>` +
  `<a:tr h="370840">${cell("Stoff")}${cell("Rolle")}</a:tr><a:tr h="370840">${cell("Wasser")}${cell("Ausgangsstoff")}</a:tr><a:tr h="370840">${cell("Zusammen", ' gridSpan="2"')}${cell("", ' hMerge="1"')}</a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;

const chart =
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="4" name="Chart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="838200" y="3400000"/><a:ext cx="4000000" cy="2500000"/></p:xfrm>` +
  `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"/></a:graphic></p:graphicFrame>`;

// A group, placed in coordinates of its own and shown half as large.
const group =
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="5" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="6096000" y="3400000"/><a:ext cx="2000000" cy="1000000"/><a:chOff x="0" y="0"/><a:chExt cx="4000000" cy="2000000"/></a:xfrm></p:grpSpPr>` +
  shape(6, `${xfrm(0, 0, 2000000, 2000000)}${geom("ellipse")}${solid("0F9ED5")}`) +
  shape(7, `${xfrm(2000000, 0, 2000000, 2000000)}${geom("diamond")}${solid("E97132")}`) +
  `</p:grpSp>`;

const video = picture(
  8,
  "rId3",
  `${xfrm(8500000, 3400000, 3200000, 1800000)}${geom("rect")}`,
  "",
  '<a:videoFile r:link="rId4"/>',
);

const tableSlide = slide(shape(2, "", body(para("Überblick")), { ph: '<p:ph type="title"/>' }) + table + chart + group + video);
const hiddenSlide = slide(shape(2, "", body(para("Nur für mich")), { ph: '<p:ph type="title"/>' }), "", ' show="0"');

const notes = xml(`<p:notes ${NS}>${tree(shape(2, "", body(para("Erst fragen, was die Klasse schon weiß.") + para("Dann weiter.")), { ph: '<p:ph type="body" idx="1"/>' }))}</p:notes>`);

export function samplePptx(): Uint8Array {
  return zipSync({
    "[Content_Types].xml": xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    "docProps/core.xml": xml('<cp:coreProperties xmlns:cp="x" xmlns:dc="y"><dc:title>PowerPoint-Präsentation</dc:title></cp:coreProperties>'),
    "ppt/presentation.xml": xml(`<p:presentation ${NS}><p:sldMasterIdLst/><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/><p:sldId id="258" r:id="rId4"/><p:sldId id="259" r:id="rId5"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:defaultTextStyle>${level(1800)}</p:defaultTextStyle></p:presentation>`),
    "ppt/_rels/presentation.xml.rels": rels([
      ["rId1", "slideMaster", "slideMasters/slideMaster1.xml"],
      ["rId2", "slide", "slides/slide1.xml"],
      ["rId3", "slide", "slides/slide2.xml"],
      ["rId4", "slide", "slides/slide3.xml"],
      ["rId5", "slide", "slides/slide4.xml"],
    ]),
    "ppt/theme/theme1.xml": theme,
    "ppt/slideMasters/slideMaster1.xml": master,
    "ppt/slideMasters/_rels/slideMaster1.xml.rels": rels([["rId1", "theme", "../theme/theme1.xml"]]),
    "ppt/slideLayouts/slideLayout1.xml": titleLayout,
    "ppt/slideLayouts/slideLayout2.xml": contentLayout,
    "ppt/slideLayouts/_rels/slideLayout1.xml.rels": rels([["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]]),
    "ppt/slideLayouts/_rels/slideLayout2.xml.rels": rels([["rId1", "slideMaster", "../slideMasters/slideMaster1.xml"]]),
    "ppt/slides/slide1.xml": titleSlide,
    "ppt/slides/_rels/slide1.xml.rels": rels([
      ["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"],
      ["rId2", "notesSlide", "../notesSlides/notesSlide1.xml"],
    ]),
    "ppt/notesSlides/notesSlide1.xml": notes,
    "ppt/slides/slide2.xml": contentSlide,
    "ppt/slides/_rels/slide2.xml.rels": rels([
      ["rId1", "slideLayout", "../slideLayouts/slideLayout2.xml"],
      ["rId2", "image", "../media/image1.png"],
    ]),
    "ppt/slides/slide3.xml": tableSlide,
    "ppt/slides/_rels/slide3.xml.rels": rels([
      ["rId1", "slideLayout", "../slideLayouts/slideLayout2.xml"],
      ["rId3", "image", "../media/image2.png"],
      ["rId4", "video", "../media/media1.mp4"],
    ]),
    "ppt/slides/slide4.xml": hiddenSlide,
    "ppt/slides/_rels/slide4.xml.rels": rels([["rId1", "slideLayout", "../slideLayouts/slideLayout2.xml"]]),
    "ppt/media/image1.png": png(400, 300, [76, 175, 80]),
    "ppt/media/image2.png": png(320, 180, [60, 60, 60]),
    "ppt/media/media1.mp4": strToU8("not really a video"),
  });
}
