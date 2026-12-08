/**
 * A small reader of XML, enough for the parts of an Office document (well-formed, written by a program). It is used instead of a DOM parser so that the
 * import runs the same in the app and on the command line (which has no browser). Element names lose their namespace prefix (`p:sp` is `sp`) - no two parts
 * of what is read here would clash - attribute names keep theirs (a slide's `id` and `r:id` are two things).
 */
export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** The text directly in this element. */
  text: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decode(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (all, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[name] ?? all;
  });
}

const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
const ATTRIBUTE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

const localName = (name: string) => name.slice(name.indexOf(":") + 1);

/** The root element of `source` (an empty element with no name if there is none). */
export function parseXml(source: string): XmlNode {
  const top: XmlNode = { name: "", attrs: {}, children: [], text: "" };
  const open: XmlNode[] = [top];
  TOKEN.lastIndex = 0;
  for (let match = TOKEN.exec(source); match; match = TOKEN.exec(source)) {
    const [, cdata, closing, tag, attributes, selfClosing, text] = match;
    const parent = open[open.length - 1];
    if (tag !== undefined) {
      const node: XmlNode = { name: localName(tag), attrs: {}, children: [], text: "" };
      for (const a of (attributes ?? "").matchAll(ATTRIBUTE)) node.attrs[a[1]] = decode(a[2] ?? a[3] ?? "");
      parent.children.push(node);
      if (!selfClosing) open.push(node);
    } else if (closing !== undefined) {
      if (open.length > 1) open.pop();
    } else if (cdata !== undefined) {
      parent.text += cdata;
    } else if (text !== undefined) {
      parent.text += decode(text);
    }
  }
  return top.children[0] ?? top;
}

export function child(node: XmlNode | null | undefined, name: string): XmlNode | undefined {
  return node?.children.find((c) => c.name === name);
}

export function childrenNamed(node: XmlNode | null | undefined, name: string): XmlNode[] {
  return node?.children.filter((c) => c.name === name) ?? [];
}

/** The element at a path of child names, e.g. `at(sp, "nvSpPr/nvPr/ph")`. */
export function at(node: XmlNode | null | undefined, path: string): XmlNode | undefined {
  let current = node ?? undefined;
  for (const part of path.split("/")) {
    current = child(current, part);
    if (!current) return undefined;
  }
  return current;
}

/** Every element of that name below `node`, at any depth. */
export function descendants(node: XmlNode | null | undefined, name: string, found: XmlNode[] = []): XmlNode[] {
  for (const c of node?.children ?? []) {
    if (c.name === name) found.push(c);
    descendants(c, name, found);
  }
  return found;
}

export function numberAttr(node: XmlNode | null | undefined, name: string): number | undefined {
  const value = node?.attrs[name];
  if (value === undefined || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

/** An Office boolean attribute ("1", "true", "0", "false"). */
export function flagAttr(node: XmlNode | null | undefined, name: string): boolean | undefined {
  const value = node?.attrs[name];
  if (value === undefined) return undefined;
  return value === "1" || value === "true" || value === "on";
}
