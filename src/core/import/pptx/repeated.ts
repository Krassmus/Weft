import { createId } from "../../id";
import { orderedRecord, orderedValues } from "../../document/ordering";
import type { Block, Layout, NewBlock, Page, StaticBlock } from "../../types";

/**
 * Many presentations do not use PowerPoint's layouts for what every slide has: the header, the logo and the footer are copied onto each slide. What is
 * the same on many slides is moved into a layout of the module here, where it is changed once for all of them.
 *
 * A layout is drawn under everything a page has, so an element only moves where nothing of the page lies below it where it is: the slide looks as before.
 */

/** An element is "on many slides" from this many on - and on at least half of those that share a layout. */
const LEAST = 3;

/** What makes two blocks the same: everything but their names (ids) and their places in the stack. */
const signature = (block: Block) => JSON.stringify(block, (key, value) => (key === "id" || key === "order" ? undefined : value));

interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What of the slide a block covers (percent). A line covers little of its block. */
function area(block: Block, aspect: number): Area {
  const { x, y, width, height } = block.position;
  if (block.kind !== "arrow") return { left: x, top: y, right: x + width, bottom: y + height };
  const xs = block.points.map((p) => x + (p.x / 100) * width);
  const ys = block.points.map((p) => y + (p.y / 100) * height);
  const half = block.width / 2;
  return { left: Math.min(...xs) - half, top: Math.min(...ys) - half * aspect, right: Math.max(...xs) + half, bottom: Math.max(...ys) + half * aspect };
}

/** (Touching edges, or a hair's breadth, is not covering.) */
const SLACK = 0.5;
const covers = (a: Area, b: Area) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > SLACK && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > SLACK;

/** The blocks of `page` that could be in its layout without the slide looking different: bottom first. */
function movable(page: Page, repeated: Set<string>, aspect: number): Block[] {
  const blocks = orderedValues(page.blocks) as Block[];
  const groupOf = new Map<string, string>();
  for (const group of page.groups) for (const id of group.blockIds) groupOf.set(id, group.id);
  const staying: Area[] = [];
  const moving: Block[] = [];
  const seen = new Set<string>();
  for (const block of blocks) {
    if (seen.has(block.id)) continue;
    // A group moves as a whole or not at all.
    const group = groupOf.get(block.id);
    const unit = group ? blocks.filter((b) => groupOf.get(b.id) === group) : [block];
    unit.forEach((b) => seen.add(b.id));
    const free = unit.every((b) => b.kind !== "video" && b.kind !== "audio" && repeated.has(signature(b)) && !staying.some((s) => covers(s, area(b, aspect))));
    if (free) moving.push(...unit);
    else staying.push(...unit.map((b) => area(b, aspect)));
  }
  return moving;
}

/** Moves what is repeated into layouts (changing `layouts` and `pages`) and says how many elements that were. */
export function moveRepeatedIntoLayouts(layouts: Layout[], pages: Page[], aspect: number): number {
  const elements = new Set<string>();
  for (const layout of [...layouts]) {
    const own = pages.filter((p) => p.layoutId === layout.id);
    if (own.length < LEAST) continue;
    const counts = new Map<string, number>();
    for (const page of own) for (const key of new Set((orderedValues(page.blocks) as Block[]).map(signature))) counts.set(key, (counts.get(key) ?? 0) + 1);
    const repeated = new Set([...counts].filter(([, n]) => n >= LEAST && n * 2 >= own.length).map(([key]) => key));
    if (repeated.size === 0) continue;

    const found = own.map((page) => ({ page, blocks: movable(page, repeated, aspect) })).map((f) => ({ ...f, keys: f.blocks.map(signature) }));
    // One layout for each set of elements that at least two slides have in common; the largest first.
    const sets = new Map<string, typeof found>();
    for (const f of found) if (f.keys.length > 0) sets.set(JSON.stringify(f.keys), [...(sets.get(JSON.stringify(f.keys)) ?? []), f]);
    const variants = [...sets.values()].filter((pagesOfSet) => pagesOfSet.length > 1).map((pagesOfSet) => pagesOfSet[0]);
    variants.sort((a, b) => b.keys.length - a.keys.length);
    const made = new Map<(typeof variants)[number], Layout>();

    for (const f of found) {
      // The variant this slide has all the elements of (what it has beyond that stays on the slide).
      const variant = variants.find((v) => v.keys.every((key) => f.keys.includes(key)));
      if (!variant) continue;
      let target = made.get(variant);
      if (!target) {
        const names = new Set(layouts.map((l) => l.name));
        let name = layout.name;
        for (let i = 2; names.has(name); i++) name = `${layout.name} ${i}`;
        const blocks = [...(orderedValues(layout.blocks) as Block[]), ...variant.blocks].map(({ order: _, ...block }) => ({ ...structuredClone(block), id: createId() })) as unknown as NewBlock[];
        target = { id: createId(), name, blocks: orderedRecord(blocks) as unknown as Record<string, StaticBlock> };
        layouts.push(target);
        made.set(variant, target);
        variant.keys.forEach((key) => elements.add(key));
      }
      f.page.layoutId = target.id;
      const wanted = [...variant.keys];
      for (const block of f.blocks) {
        const at = wanted.indexOf(signature(block));
        if (at < 0) continue;
        wanted.splice(at, 1);
        delete f.page.blocks[block.id];
      }
      f.page.groups = f.page.groups.filter((g) => g.blockIds.every((id) => f.page.blocks[id]));
    }
  }
  // A layout no slide uses any more is not kept.
  for (let i = layouts.length - 1; i >= 0; i--) if (!pages.some((p) => p.layoutId === layouts[i].id)) layouts.splice(i, 1);
  return elements.size;
}
