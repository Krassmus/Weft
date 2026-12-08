import { box } from "./builder";
import type { Builder, Draft } from "./builder";
import { escapeHtml } from "./html";
import type { Atom } from "./atoms";

/** The room of a page that is filled from top to bottom, in percent. */
const AREA = { x: 6, width: 88, top: 6, bottom: 94 };

/**
 * Puts the atoms one after the other onto pages: what is only to be read shares a page as long as it fits, something to do gets all the room that is left
 * (and ends the page). `first` is a page that is there already; `bottom` keeps the room under it free.
 */
export function flow(b: Builder, atoms: Atom[], options: { first?: Draft; bottom?: number } = {}): Draft[] {
  const bottom = options.bottom ?? AREA.bottom;
  const pages: Draft[] = [];
  let page: Draft | null = null;
  let waiting: Draft | null = options.first ?? null;
  let y = AREA.top;
  for (const atom of atoms) {
    if (atom.pages) {
      const before = b.pages.length;
      atom.pages();
      pages.push(...b.pages.slice(before));
      page = null;
      continue;
    }
    const wanted = atom.height(AREA.width);
    if (!page || atom.fresh || page.hasTask || y + Math.min(wanted, bottom - AREA.top) > bottom) {
      page = waiting ?? b.newPage();
      waiting = null;
      pages.push(page);
      y = AREA.top;
      if (atom.title) {
        const html = `<h3>${escapeHtml(atom.title)}</h3>`;
        const height = b.textHeight(html, AREA.width, 3) + 1;
        b.text(page, box(AREA.x, y, AREA.width, height), html, { size: 2.4 });
        y += height + 2;
      }
    }
    const room = bottom - y;
    const height = atom.task ? room : Math.min(wanted, room);
    atom.place(page, box(AREA.x, y, AREA.width, height));
    if (atom.task) page.hasTask = true;
    y += height + 2;
  }
  return pages;
}
