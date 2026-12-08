import { child, childrenNamed, numberAttr } from "./xml";
import type { XmlNode } from "./xml";

/** A colour as it is used: "#rrggbb" and how opaque it is (0..1). */
export interface Color {
  hex: string;
  alpha: number;
}

/** The colours of a presentation's theme (dk1, lt1, accent1, ...) and how a slide master names them (bg1, tx1, ... - its colour map). */
export interface ColorScheme {
  theme: Record<string, string>;
  map: Record<string, string>;
}

const PRESET: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  yellow: "#ffff00",
  gray: "#808080",
  grey: "#808080",
  dkGray: "#a9a9a9",
  ltGray: "#d3d3d3",
  orange: "#ffa500",
};

type Rgb = [number, number, number];

const parseHex = (hex: string): Rgb => {
  const value = parseInt(hex.replace("#", "").padStart(6, "0").slice(0, 6), 16) || 0;
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

const toHex = (rgb: Rgb) => "#" + rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("");

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const max = Math.max(x, y, z);
  const min = Math.min(x, y, z);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === x ? (y - z) / d + (y < z ? 6 : 0) : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [h / 6, s, l];
}

function fromHsl([h, s, l]: [number, number, number]): Rgb {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return [channel(h + 1 / 3) * 255, channel(h) * 255, channel(h - 1 / 3) * 255];
}

const COLOR_ELEMENTS = new Set(["srgbClr", "schemeClr", "sysClr", "prstClr", "scrgbClr", "hslClr"]);

/** The colour element among the children of `node` (a solidFill, a gradient stop, a font reference ...). */
export function colorElement(node: XmlNode | null | undefined): XmlNode | undefined {
  return node?.children.find((c) => COLOR_ELEMENTS.has(c.name));
}

/**
 * The colour `node` says (itself a colour element, or one that holds one), with its changes of lightness and opacity. `placeholder` is what "phClr" stands
 * for (the colour a shape's style hands on). Null: no colour there.
 */
export function readColor(node: XmlNode | null | undefined, scheme: ColorScheme, placeholder?: Color | null): Color | null {
  const element = node && COLOR_ELEMENTS.has(node.name) ? node : colorElement(node);
  if (!element) return null;
  const val = element.attrs.val ?? "";
  let rgb: Rgb;
  let alpha = 1;
  switch (element.name) {
    case "srgbClr":
      rgb = parseHex(val);
      break;
    case "sysClr":
      rgb = parseHex(element.attrs.lastClr ?? (val === "window" ? "ffffff" : "000000"));
      break;
    case "prstClr":
      rgb = parseHex(PRESET[val] ?? "#000000");
      break;
    case "scrgbClr":
      rgb = [(Number(element.attrs.r) / 100000) * 255, (Number(element.attrs.g) / 100000) * 255, (Number(element.attrs.b) / 100000) * 255];
      break;
    case "hslClr":
      rgb = fromHsl([Number(element.attrs.hue) / 21600000, Number(element.attrs.sat) / 100000, Number(element.attrs.lum) / 100000]);
      break;
    default: {
      if (val === "phClr") {
        if (!placeholder) return null;
        rgb = parseHex(placeholder.hex);
        alpha = placeholder.alpha;
        break;
      }
      const name = scheme.map[val] ?? val;
      const own = scheme.theme[name];
      if (!own) return null;
      rgb = parseHex(own);
    }
  }
  for (const change of element.children) {
    const amount = (numberAttr(change, "val") ?? 100000) / 100000;
    if (change.name === "alpha") alpha *= amount;
    else if (change.name === "lumMod" || change.name === "lumOff") {
      const hsl = toHsl(rgb);
      hsl[2] = change.name === "lumMod" ? hsl[2] * amount : hsl[2] + amount;
      hsl[2] = Math.min(1, Math.max(0, hsl[2]));
      rgb = fromHsl(hsl);
    } else if (change.name === "tint") rgb = rgb.map((c) => c * amount + 255 * (1 - amount)) as Rgb;
    else if (change.name === "shade") rgb = rgb.map((c) => c * amount) as Rgb;
  }
  return { hex: toHex(rgb), alpha: Math.min(1, Math.max(0, alpha)) };
}

/** The theme's colours (`a:clrScheme`) by name. */
export function readThemeColors(themeElements: XmlNode | undefined): Record<string, string> {
  const colors: Record<string, string> = {};
  for (const entry of child(themeElements, "clrScheme")?.children ?? []) {
    const color = readColor(entry, { theme: {}, map: {} });
    if (color) colors[entry.name] = color.hex;
  }
  return colors;
}

export interface GradientStop {
  offset: number;
  color: Color;
}

/** What fills a shape or a background. */
export type Fill =
  | { type: "none" }
  | { type: "solid"; color: Color }
  | { type: "gradient"; radial: boolean; angle: number; stops: GradientStop[] }
  | { type: "picture"; relId: string };

/** The fill an element says among its children (a shape's properties, a background, a table cell). Null: it says nothing. */
export function readFill(node: XmlNode | null | undefined, scheme: ColorScheme, placeholder?: Color | null): Fill | null {
  for (const c of node?.children ?? []) {
    if (c.name === "noFill") return { type: "none" };
    if (c.name === "solidFill") {
      const color = readColor(c, scheme, placeholder);
      return color ? { type: "solid", color } : null;
    }
    if (c.name === "pattFill") {
      const color = readColor(child(c, "fgClr"), scheme, placeholder);
      return color ? { type: "solid", color } : null;
    }
    if (c.name === "gradFill") {
      const stops = childrenNamed(child(c, "gsLst"), "gs")
        .map((gs) => ({ offset: (numberAttr(gs, "pos") ?? 0) / 1000, color: readColor(gs, scheme, placeholder) }))
        .filter((s): s is GradientStop => !!s.color)
        .sort((a, b) => a.offset - b.offset);
      if (stops.length === 0) return null;
      if (stops.length === 1) return { type: "solid", color: stops[0].color };
      // Clockwise from "left to right", as Office and Weft's shapes both count.
      const angle = ((numberAttr(child(c, "lin"), "ang") ?? 5400000) / 60000) % 360;
      return { type: "gradient", radial: !!child(c, "path"), angle, stops };
    }
    if (c.name === "blipFill") {
      const relId = child(c, "blip")?.attrs["r:embed"];
      return relId ? { type: "picture", relId } : null;
    }
  }
  return null;
}
