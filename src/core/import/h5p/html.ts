/**
 * The rich text of H5P (what its editor wrote, as HTML) as the HTML of a Weft text. The file may come from anywhere, so nothing of it is passed on as it
 * is: it is read into a small tree, and what comes out is written new, with the handful of elements and attributes named here - no scripts, no event
 * handlers, no addresses other than web, mail and telephone. No browser is needed (the command line tool uses it too).
 */

export type HtmlNode = { text: string } | { tag: string; attrs: Record<string, string>; children: HtmlNode[] };

const NAMED =
  "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";
const ENTITIES: Record<string, string> = {
  ...Object.fromEntries(NAMED.split(" ").map((name, i) => [name, String.fromCharCode(160 + i)])),
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", euro: "€", ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„",
  hellip: "…", bull: "•", trade: "™", larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", le: "≤", ge: "≥", ne: "≠", infin: "∞", radic: "√", sum: "∑",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", lambda: "λ", mu: "μ", pi: "π", sigma: "σ", theta: "θ", omega: "ω",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, name: string) => {
    if (name[0] !== "#") return ENTITIES[name] ?? whole;
    const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

export const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const VOID = new Set(["br", "img", "hr", "input", "meta", "link", "source", "wbr"]);
/** Elements whose content is not text of the page. */
const HIDDEN = new Set(["script", "style", "iframe", "object", "embed", "noscript", "template", "svg", "math", "title"]);

export function parseHtml(html: string): HtmlNode[] {
  const root: { tag: string; attrs: Record<string, string>; children: HtmlNode[] } = { tag: "", attrs: {}, children: [] };
  const stack = [root];
  const token = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</g;
  for (let match = token.exec(html); match; match = token.exec(html)) {
    const [whole, closing, rawName, rest] = match;
    const top = stack[stack.length - 1];
    if (whole.startsWith("<!--")) continue;
    if (!rawName) {
      top.children.push({ text: decodeEntities(whole) });
      continue;
    }
    const tag = rawName.toLowerCase();
    if (closing) {
      const at = stack.map((node) => node.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const attr of rest.matchAll(/([^\s"'=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g)) attrs[attr[1].toLowerCase()] = decodeEntities(attr[2] ?? attr[3] ?? attr[4] ?? "");
    const node = { tag, attrs, children: [] as HtmlNode[] };
    top.children.push(node);
    if (!VOID.has(tag) && !rest.trimEnd().endsWith("/")) stack.push(node);
  }
  return root.children;
}

const BASIC_COLORS: Record<string, string> = {
  black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", orange: "#ffa500", purple: "#800080",
  gray: "#808080", grey: "#808080", silver: "#c0c0c0", maroon: "#800000", navy: "#000080", teal: "#008080", olive: "#808000", lime: "#00ff00", aqua: "#00ffff", fuchsia: "#ff00ff",
};

/** A CSS colour as "#rrggbb"; null: not one that can be told (or see-through). */
export function hexColor(value: string | undefined): string | null {
  const color = (value ?? "").trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(color)) return color;
  if (/^#[0-9a-f]{3}$/.test(color)) return "#" + [...color.slice(1)].map((c) => c + c).join("");
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/.exec(color);
  if (rgb) return rgb[4] !== undefined && Number(rgb[4]) === 0 ? null : "#" + rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("");
  return BASIC_COLORS[color] ?? null;
}

function styleOf(attrs: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    (attrs.style ?? "")
      .split(";")
      .map((part) => part.split(":"))
      .filter((part) => part.length === 2)
      .map(([name, value]) => [name.trim().toLowerCase(), value.trim()]),
  );
}

/** How much larger or smaller a `font-size` makes the text (1: as it was). */
function sizeFactor(value: string | undefined): number {
  const match = /^([\d.]+)(em|rem|%|px|pt)$/.exec(value ?? "");
  if (!match) return 1;
  const n = Number(match[1]);
  const factor = match[2] === "%" ? n / 100 : match[2] === "px" ? n / 16 : match[2] === "pt" ? n / 12 : n;
  return factor > 0.3 && factor < 8 ? factor : 1;
}

const safeAddress = (url: string | undefined) => (url && /^(https?:\/\/|mailto:|tel:)/i.test(url.trim()) ? url.trim() : null);

const round = (n: number) => Math.round(n * 1000) / 1000;

export interface HtmlLook {
  /** The size of the text in cqw; absent: the size of the element it goes into. */
  size?: number;
  color?: string;
  align?: "center" | "right";
  bold?: boolean;
}

const HEADINGS: Record<string, number> = { h1: 2, h2: 1.6, h3: 1.35, h4: 1.15, h5: 1, h6: 1 };
const BLOCKS = new Set(["p", "div", "blockquote", "pre", "figure", "figcaption", "section", "article", "header", "footer", ...Object.keys(HEADINGS)]);

/** The words of one line: formatting inside it, without anything that makes a new line of its own. */
export function inlineHtml(nodes: HtmlNode[]): string {
  return nodes
    .map((node) => {
      if ("text" in node) return escapeHtml(node.text.replace(/[\r\n\t ]+/g, " "));
      const { tag, attrs, children } = node;
      if (HIDDEN.has(tag) || tag === "img") return "";
      if (tag === "br") return "<br>";
      let content = inlineHtml(children);
      if (!content) return "";
      const style = styleOf(attrs);
      const color = hexColor(style.color);
      if (color) content = `<font color="${color}">${content}</font>`;
      const css: string[] = [];
      const background = hexColor(style["background-color"]);
      if (background) css.push(`background-color:${background}`);
      const factor = sizeFactor(style["font-size"]);
      if (factor !== 1) css.push(`font-size:${round(factor)}em`);
      if (css.length > 0) content = `<span style="${css.join(";")}">${content}</span>`;
      if (tag === "strong" || tag === "b" || style["font-weight"] === "bold") content = `<b>${content}</b>`;
      if (tag === "em" || tag === "i" || style["font-style"] === "italic") content = `<i>${content}</i>`;
      if (tag === "u" || /underline/.test(style["text-decoration"] ?? "")) content = `<u>${content}</u>`;
      if (tag === "s" || tag === "strike" || tag === "del" || /line-through/.test(style["text-decoration"] ?? "")) content = `<s>${content}</s>`;
      if (tag === "sub" || tag === "sup") content = `<${tag}>${content}</${tag}>`;
      if (tag === "code" || tag === "kbd") content = `<font face="Courier Prime">${content}</font>`;
      const href = tag === "a" ? safeAddress(attrs.href) : null;
      if (href) content = `<a href="${escapeHtml(href)}" target="_blank" rel="noopener">${content}</a>`;
      return content;
    })
    .join("");
}

const isBlock = (node: HtmlNode) => "tag" in node && (BLOCKS.has(node.tag) || node.tag === "ul" || node.tag === "ol" || node.tag === "table" || node.tag === "hr");

function paragraph(content: string, look: HtmlLook, align: string | undefined, scale: number): string {
  const size = look.size !== undefined ? round(look.size * scale) : undefined;
  let body = content;
  if (look.color) body = `<font color="${look.color}">${body}</font>`;
  if (look.bold || scale > 1) body = `<b>${body}</b>`;
  if (size !== undefined) body = `<span style="font-size:${size}cqw">${body}</span>`;
  else if (scale > 1) body = `<span style="font-size:${scale}em">${body}</span>`;
  const side = align === "center" || align === "right" ? align : look.align;
  return `<p style="margin:0 0 0.4em 0;line-height:1.3${side ? `;text-align:${side}` : ""}">${body}</p>`;
}

function blockParts(nodes: HtmlNode[], look: HtmlLook, align: string | undefined): string[] {
  const out: string[] = [];
  let run: HtmlNode[] = [];
  const flush = () => {
    const content = inlineHtml(run).trim();
    if (content) out.push(paragraph(content, look, align, 1));
    run = [];
  };
  for (const node of nodes) {
    // (An inline element that holds blocks - a link around a paragraph - is read as what it holds.)
    if (!isBlock(node) && !("tag" in node && node.children.some(isBlock))) {
      run.push(node);
      continue;
    }
    flush();
    if ("text" in node) continue;
    const { tag, attrs, children } = node;
    if (HIDDEN.has(tag)) continue;
    const own = styleOf(attrs)["text-align"] ?? align;
    const size = look.size !== undefined ? `font-size:${look.size}cqw;` : "";
    if (tag === "ul" || tag === "ol") {
      const items = children.filter((c) => "tag" in c && c.tag === "li") as Extract<HtmlNode, { tag: string }>[];
      const lines = items.map((li) => {
        const nested = li.children.filter((c) => "tag" in c && (c.tag === "ul" || c.tag === "ol"));
        const words = inlineHtml(li.children.filter((c) => !nested.includes(c))).trim();
        return `<li style="margin:0 0 0.3em 0">${look.color ? `<font color="${look.color}">${words}</font>` : words}${nested.length > 0 ? blocks(nested, look, own) : ""}</li>`;
      });
      out.push(`<${tag} style="${size}margin:0 0 0.4em 0;padding-left:1.4em;line-height:1.3">${lines.join("")}</${tag}>`);
    } else if (tag === "table") {
      out.push(table(node, look));
    } else if (tag === "hr") {
      out.push('<p style="margin:0 0 0.4em 0;border-top:0.1cqw solid #999999"></p>');
    } else if (children.some(isBlock)) {
      out.push(blocks(children, look, own));
    } else {
      const content = inlineHtml(children).trim();
      out.push(paragraph(content || "<br>", look, own, HEADINGS[tag] ?? 1));
    }
  }
  flush();
  return out;
}

const blocks = (nodes: HtmlNode[], look: HtmlLook, align: string | undefined) => blockParts(nodes, look, align).join("");

function table(node: Extract<HtmlNode, { tag: string }>, look: HtmlLook): string {
  const rows: Extract<HtmlNode, { tag: string }>[] = [];
  const find = (nodes: HtmlNode[]) => {
    for (const child of nodes) {
      if (!("tag" in child)) continue;
      if (child.tag === "tr") rows.push(child);
      else find(child.children);
    }
  };
  find(node.children);
  const span = (value: string | undefined, name: string) => (/^\d{1,2}$/.test(value ?? "") && value !== "1" ? ` ${name}="${value}"` : "");
  const body = rows
    .map((row) => {
      const cells = row.children.filter((c) => "tag" in c && (c.tag === "td" || c.tag === "th")) as Extract<HtmlNode, { tag: string }>[];
      return `<tr>${cells
        .map((cell) => {
          const words = cell.children.some(isBlock) ? blocks(cell.children, { ...look, size: undefined }, undefined) : inlineHtml(cell.children).trim();
          return `<${cell.tag}${span(cell.attrs.colspan, "colspan")}${span(cell.attrs.rowspan, "rowspan")} style="border:0.1cqw solid #999999;padding:0.25em 0.5em;vertical-align:top;text-align:left">${words}</${cell.tag}>`;
        })
        .join("")}</tr>`;
    })
    .join("");
  const size = look.size !== undefined ? `font-size:${look.size}cqw;` : "";
  const color = look.color ? `color:${look.color};` : "";
  return `<table style="${size}${color}border-collapse:collapse;width:100%;margin:0 0 0.4em 0;line-height:1.3"><tbody>${body}</tbody></table>`;
}

/** Whether anything of it can be seen: a text of empty lines only (the editor leaves those behind) is no text. */
const visible = (source: string) => plain(source) !== "" || /<(table|hr)[\s/>]/i.test(source);

/** A rich text as paragraphs, lists and tables - one piece each, so that a long text can be spread over several pages. */
export function richParts(source: string, look: HtmlLook = {}): string[] {
  if (!visible(source)) return [];
  // (What stands inside one <div> is looked into: its paragraphs are pieces of their own.)
  let nodes = parseHtml(source);
  while (nodes.filter((n) => !("text" in n && !n.text.trim())).length === 1) {
    const only = nodes.find((n) => !("text" in n && !n.text.trim()))!;
    if (!("tag" in only) || only.tag !== "div" || !only.children.some(isBlock)) break;
    nodes = only.children;
  }
  return blockParts(nodes, look, undefined);
}

/** A rich text as paragraphs, lists and tables. */
export function richHtml(source: string, look: HtmlLook = {}): string {
  return visible(source) ? blocks(parseHtml(source), look, undefined) : "";
}

/** A rich text as one line (an answer of a quiz): the formatting stays, paragraphs become line breaks. */
export function lineHtml(source: string): string {
  const walk = (nodes: HtmlNode[]): string =>
    nodes
      .map((node) => (isBlock(node) && "tag" in node ? walk(node.children).trim() + "<br>" : inlineHtml([node])))
      .join("");
  return walk(parseHtml(source)).replace(/(<br>|\s)+$/, "").trim();
}

/** The words alone, a line for every paragraph; `bullet` is written in front of the entries of a list. */
export function plain(source: string, bullet = ""): string {
  const walk = (nodes: HtmlNode[]): string =>
    nodes
      .map((node) => {
        if ("text" in node) return node.text.replace(/[\r\n\t ]+/g, " ");
        if (HIDDEN.has(node.tag)) return "";
        if (node.tag === "br") return "\n";
        const content = walk(node.children);
        if (node.tag === "li" && bullet) return `${bullet}${content.trim()}\n`;
        return BLOCKS.has(node.tag) || node.tag === "li" || node.tag === "tr" ? `${content}\n` : node.tag === "td" || node.tag === "th" ? `${content} ` : content;
      })
      .join("");
  return walk(parseHtml(source))
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

/** About how high (in cqw) a rich text is when `width` cqw wide and `size` cqw large. */
export function textHeight(source: string, width: number, size: number): number {
  const lines = plain(source).split("\n");
  const perLine = Math.max(1, Math.floor(width / (size * 0.52)));
  const count = lines.reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);
  return count * size * 1.3 + lines.length * size * 0.4 + 0.9;
}
