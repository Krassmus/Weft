import { child, numberAttr } from "./xml";
import type { XmlNode } from "./xml";

/**
 * Where things are on a slide (in EMU, by their centre, so that rotation and mirroring compose), and the outlines of the shapes Weft has no shape of its
 * own for, as SVG paths.
 */
export interface Box {
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Degrees, clockwise, around the centre. */
  rot: number;
  flipH: boolean;
  flipV: boolean;
}

export type Transform = (box: Box) => Box;

export const identity: Transform = (box) => box;

/** The box a `a:xfrm` says (null: it says none). */
export function readXfrm(xfrm: XmlNode | undefined): Box | null {
  const off = child(xfrm, "off");
  const ext = child(xfrm, "ext");
  if (!off || !ext) return null;
  const w = numberAttr(ext, "cx") ?? 0;
  const h = numberAttr(ext, "cy") ?? 0;
  return {
    cx: (numberAttr(off, "x") ?? 0) + w / 2,
    cy: (numberAttr(off, "y") ?? 0) + h / 2,
    w,
    h,
    rot: (numberAttr(xfrm, "rot") ?? 0) / 60000,
    flipH: xfrm?.attrs.flipH === "1",
    flipV: xfrm?.attrs.flipV === "1",
  };
}

export function rotatePoint(x: number, y: number, centreX: number, centreY: number, degrees: number): [number, number] {
  if (!degrees) return [x, y];
  const a = (degrees * Math.PI) / 180;
  const dx = x - centreX;
  const dy = y - centreY;
  return [centreX + dx * Math.cos(a) - dy * Math.sin(a), centreY + dx * Math.sin(a) + dy * Math.cos(a)];
}

/** What a group does to its members: they are placed in the group's own child coordinates, which are stretched, mirrored and turned onto its box. */
export function groupTransform(xfrm: XmlNode | undefined, outer: Transform): Transform {
  const group = readXfrm(xfrm);
  if (!group) return outer;
  const chOff = child(xfrm, "chOff");
  const chExt = child(xfrm, "chExt");
  const childW = numberAttr(chExt, "cx") || group.w || 1;
  const childH = numberAttr(chExt, "cy") || group.h || 1;
  const childX = numberAttr(chOff, "x") ?? group.cx - group.w / 2;
  const childY = numberAttr(chOff, "y") ?? group.cy - group.h / 2;
  const sx = group.w / childW || 1;
  const sy = group.h / childH || 1;
  return (box) => {
    let cx = group.cx - group.w / 2 + (box.cx - childX) * sx;
    let cy = group.cy - group.h / 2 + (box.cy - childY) * sy;
    let { rot, flipH, flipV } = box;
    if (group.flipH) {
      cx = 2 * group.cx - cx;
      flipH = !flipH;
      rot = -rot;
    }
    if (group.flipV) {
      cy = 2 * group.cy - cy;
      flipV = !flipV;
      rot = -rot;
    }
    [cx, cy] = rotatePoint(cx, cy, group.cx, group.cy, group.rot);
    return outer({ cx, cy, w: box.w * Math.abs(sx), h: box.h * Math.abs(sy), rot: rot + group.rot, flipH, flipV });
  };
}

/**
 * The corner radii of the rectangles of PowerPoint that have rounded corners (percent of the shorter side, as Weft's shapes count them), mirrored as the
 * shape is; null: not one of those.
 */
export function roundedCorners(preset: string, adj: Record<string, number>, flipH: boolean, flipV: boolean) {
  const radius = (name: string, fallback: number) => Math.min(50, Math.max(0, (adj[name] ?? fallback) / 1000));
  let topLeft: number, topRight: number, bottomRight: number, bottomLeft: number;
  if (preset === "roundRect" || preset === "flowChartAlternateProcess") {
    topLeft = topRight = bottomRight = bottomLeft = radius("adj", 16667);
  } else if (preset === "flowChartTerminator") {
    topLeft = topRight = bottomRight = bottomLeft = 50;
  } else if (preset === "round1Rect") {
    topRight = radius("adj", 16667);
    topLeft = bottomRight = bottomLeft = 0;
  } else if (preset === "round2SameRect") {
    topLeft = topRight = radius("adj1", 16667);
    bottomLeft = bottomRight = radius("adj2", 0);
  } else if (preset === "round2DiagRect") {
    topLeft = bottomRight = radius("adj1", 16667);
    topRight = bottomLeft = radius("adj2", 0);
  } else return null;
  if (flipH) [topLeft, topRight, bottomRight, bottomLeft] = [topRight, topLeft, bottomLeft, bottomRight];
  if (flipV) [topLeft, topRight, bottomRight, bottomLeft] = [bottomLeft, bottomRight, topRight, topLeft];
  return { topLeft, topRight, bottomRight, bottomLeft };
}

type Point = [number, number];

const polygon = (points: Point[]) => "M" + points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L") + "Z";
const n = (value: number) => Math.round(value * 100) / 100;

/** The adjustment values of a preset shape (`a:prstGeom/a:avLst`), by name. */
export function adjustments(geometry: XmlNode | undefined): Record<string, number> {
  const values: Record<string, number> = {};
  for (const gd of child(geometry, "avLst")?.children ?? []) {
    const match = /^val\s+(-?\d+)/.exec(gd.attrs.fmla ?? "");
    if (match && gd.attrs.name) values[gd.attrs.name] = Number(match[1]);
  }
  return values;
}

export interface OutlinePath {
  d: string;
  fill: boolean;
  stroke: boolean;
  /** A point the path reaches outside the shape's box (a callout's tip): the picture has to be that much larger. */
  beyond?: [number, number];
}

/** The outline of a preset shape in a box `w` by `h`; null: not one of those drawn here. */
export function presetOutline(preset: string, w: number, h: number, adj: Record<string, number>): OutlinePath[] | null {
  const short = Math.min(w, h);
  const share = (name: string, fallback: number) => (adj[name] ?? fallback) / 100000;
  const one = (d: string): OutlinePath[] => [{ d, fill: true, stroke: true }];
  /** A block arrow pointing right, in a box `length` by `breadth`. */
  const blockArrow = (length: number, breadth: number): Point[] => {
    const head = Math.min(length, Math.min(length, breadth) * share("adj2", 50000));
    const edge = (breadth * (1 - share("adj1", 50000))) / 2;
    return [
      [0, edge],
      [length - head, edge],
      [length - head, 0],
      [length, breadth / 2],
      [length - head, breadth],
      [length - head, breadth - edge],
      [0, breadth - edge],
    ];
  };
  switch (preset) {
    case "rightArrow":
      return one(polygon(blockArrow(w, h)));
    case "leftArrow":
      return one(polygon(blockArrow(w, h).map(([x, y]) => [w - x, y])));
    case "downArrow":
      return one(polygon(blockArrow(h, w).map(([x, y]) => [y, x])));
    case "upArrow":
      return one(polygon(blockArrow(h, w).map(([x, y]) => [y, h - x])));
    case "leftRightArrow": {
      const head = Math.min(w / 2, short * share("adj2", 50000));
      const edge = (h * (1 - share("adj1", 50000))) / 2;
      return one(polygon([[0, h / 2], [head, 0], [head, edge], [w - head, edge], [w - head, 0], [w, h / 2], [w - head, h], [w - head, h - edge], [head, h - edge], [head, h]]));
    }
    case "chevron": {
      const tip = Math.min(w, short * share("adj", 50000));
      return one(polygon([[0, 0], [w - tip, 0], [w, h / 2], [w - tip, h], [0, h], [tip, h / 2]]));
    }
    case "homePlate": {
      const tip = Math.min(w, short * share("adj", 50000));
      return one(polygon([[0, 0], [w - tip, 0], [w, h / 2], [w - tip, h], [0, h]]));
    }
    case "parallelogram": {
      const x = Math.min(w, short * share("adj", 25000));
      return one(polygon([[x, 0], [w, 0], [w - x, h], [0, h]]));
    }
    case "trapezoid": {
      const x = Math.min(w / 2, short * share("adj", 25000));
      return one(polygon([[x, 0], [w - x, 0], [w, h], [0, h]]));
    }
    case "triangle":
      return one(polygon([[w * share("adj", 50000), 0], [w, h], [0, h]]));
    case "rtTriangle":
      return one(polygon([[0, 0], [w, h], [0, h]]));
    case "hexagon": {
      const x = Math.min(w / 2, short * share("adj", 25000));
      return one(polygon([[0, h / 2], [x, 0], [w - x, 0], [w, h / 2], [w - x, h], [x, h]]));
    }
    case "octagon": {
      const x = short * share("adj", 29289);
      return one(polygon([[x, 0], [w - x, 0], [w, x], [w, h - x], [w - x, h], [x, h], [0, h - x], [0, x]]));
    }
    case "plus": {
      const x = short * share("adj", 25000);
      return one(polygon([[x, 0], [w - x, 0], [w - x, x], [w, x], [w, h - x], [w - x, h - x], [w - x, h], [x, h], [x, h - x], [0, h - x], [0, x], [x, x]]));
    }
    case "wedgeRectCallout":
    case "wedgeRoundRectCallout": {
      const tip: Point = [w / 2 + w * share("adj1", -20833), h / 2 + h * share("adj2", 62500)];
      const dx = (tip[0] - w / 2) / w;
      const dy = (tip[1] - h / 2) / h;
      // The wedge leaves the side the tip is beyond, next to the middle of the half the tip is on.
      const along = (length: number, towards: number): [number, number] => (towards > 0 ? [length * (7 / 12), length * (10 / 12)] : [length * (2 / 12), length * (5 / 12)]);
      const points: Point[] = [[0, 0]];
      if (Math.abs(dy) >= Math.abs(dx) && dy < 0) points.push([along(w, dx)[0], 0], tip, [along(w, dx)[1], 0]);
      points.push([w, 0]);
      if (Math.abs(dx) > Math.abs(dy) && dx > 0) points.push([w, along(h, dy)[0]], tip, [w, along(h, dy)[1]]);
      points.push([w, h]);
      if (Math.abs(dy) >= Math.abs(dx) && dy >= 0) points.push([along(w, dx)[1], h], tip, [along(w, dx)[0], h]);
      points.push([0, h]);
      if (Math.abs(dx) > Math.abs(dy) && dx <= 0) points.push([0, along(h, dy)[1]], tip, [0, along(h, dy)[0]]);
      return [{ d: polygon(points), fill: true, stroke: true, beyond: tip }];
    }
    default:
      return null;
  }
}

/** The paths of a free-form shape (`a:custGeom`) in a box `w` by `h`; null: it uses formulas, which are not worked out here. */
export function customOutline(geometry: XmlNode, w: number, h: number, emuW: number, emuH: number): OutlinePath[] | null {
  const paths: OutlinePath[] = [];
  for (const path of child(geometry, "pathLst")?.children ?? []) {
    const sx = w / (numberAttr(path, "w") || emuW || 1);
    const sy = h / (numberAttr(path, "h") || emuH || 1);
    let d = "";
    let current: Point = [0, 0];
    let start: Point = [0, 0];
    for (const command of path.children) {
      const points: Point[] = [];
      for (const pt of command.children) {
        const x = numberAttr(pt, "x");
        const y = numberAttr(pt, "y");
        if (x === undefined || y === undefined) return null;
        points.push([x * sx, y * sy]);
      }
      const list = points.map(([x, y]) => `${n(x)} ${n(y)}`).join(" ");
      if (command.name === "moveTo" && points[0]) {
        d += `M${list}`;
        current = start = points[0];
      } else if (command.name === "lnTo" && points[0]) {
        d += `L${list}`;
        current = points[0];
      } else if (command.name === "cubicBezTo" && points.length === 3) {
        d += `C${list}`;
        current = points[2];
      } else if (command.name === "quadBezTo" && points.length === 2) {
        d += `Q${list}`;
        current = points[1];
      } else if (command.name === "close") {
        d += "Z";
        current = start;
      } else if (command.name === "arcTo") {
        const wR = numberAttr(command, "wR");
        const hR = numberAttr(command, "hR");
        const from = numberAttr(command, "stAng");
        const sweep = numberAttr(command, "swAng");
        if (wR === undefined || hR === undefined || from === undefined || sweep === undefined) return null;
        const rx = wR * sx;
        const ry = hR * sy;
        // Office's angles are the ones seen on the ellipse; the ellipse's own parameter differs where it is not a circle.
        const parameter = (degrees: number) => {
          const a = (degrees * Math.PI) / 180;
          const t = Math.atan2(wR * Math.sin(a), hR * Math.cos(a));
          return t + 2 * Math.PI * Math.round((a - t) / (2 * Math.PI));
        };
        const t0 = parameter(from / 60000);
        const t1 = parameter((from + sweep) / 60000);
        const centre: Point = [current[0] - rx * Math.cos(t0), current[1] - ry * Math.sin(t0)];
        const steps = Math.max(1, Math.ceil(Math.abs(t1 - t0) / (Math.PI / 2)));
        for (let i = 1; i <= steps; i++) {
          const t = t0 + ((t1 - t0) * i) / steps;
          current = [centre[0] + rx * Math.cos(t), centre[1] + ry * Math.sin(t)];
          d += `A${n(rx)} ${n(ry)} 0 0 ${sweep > 0 ? 1 : 0} ${n(current[0])} ${n(current[1])}`;
        }
      }
    }
    if (d) paths.push({ d, fill: path.attrs.fill !== "none", stroke: path.attrs.stroke !== "0" && path.attrs.stroke !== "false" });
  }
  return paths.length > 0 ? paths : null;
}
