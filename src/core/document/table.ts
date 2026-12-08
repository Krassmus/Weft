import { createId } from "../id";
import { tableLayout } from "../blocks/table/render.js";
import { escapeHtml, hexColor, inlineHtml, parseHtml } from "../import/h5p/html";
import type { HtmlNode } from "../import/h5p/html";
import type { TableCell, TableColumn, TableRow } from "../types";

/**
 * What is done to a table (TableBlock): rows and columns put in and taken out, columns made wider, and what comes from the clipboard (Excel, Numbers,
 * Google Sheets, a web page) written into it. Pure functions: each gives the new columns, rows and cells.
 *
 * A table is kept as three lists - its columns, its rows, and a cell for every place, which says the row and the column it stands in (so that two
 * people can put in a row and a column at the same time). A merged cell says how far it reaches (`colSpan`, `rowSpan`); the places it covers keep
 * their (empty) cells, which are shown again when it is split.
 */
export interface TableData {
  columns: TableColumn[];
  rows: TableRow[];
  cells: TableCell[];
}

/** One cell of what is pasted or imported: formatted words, how far it reaches, how it is highlighted. */
export interface GridCell {
  html: string;
  colSpan?: number;
  rowSpan?: number;
  fill?: string;
}
/** Row by row, every place of the table; null: covered by a merged cell. */
export type Grid = (GridCell | null)[][];

export const MAX_TABLE_ROWS = 200;
export const MAX_TABLE_COLUMNS = 30;

const newColumn = (width = 1): TableColumn => ({ id: createId(), width, align: "left" });
const newRow = (): TableRow => ({ id: createId() });
const emptyCell = (row: string, column: string): TableCell => ({ id: createId(), row, column, html: "" });

/** The table with a cell for every place, in reading order, and none that stands nowhere. */
export function normalizedTable(table: TableData): TableData {
  const at = new Map(table.cells.map((cell) => [`${cell.row}:${cell.column}`, cell]));
  const cells = table.rows.flatMap((row) => table.columns.map((column) => at.get(`${row.id}:${column.id}`) ?? emptyCell(row.id, column.id)));
  return { columns: table.columns, rows: table.rows, cells };
}

const withSpan = (cell: TableCell, colSpan: number, rowSpan: number): TableCell => {
  const next: TableCell = { ...cell };
  if (colSpan > 1) next.colSpan = colSpan;
  else delete next.colSpan;
  if (rowSpan > 1) next.rowSpan = rowSpan;
  else delete next.rowSpan;
  return next;
};

/** Widths for columns that come without: about as a browser would share them out, by the longest line in each. */
function contentWidths(grid: Grid, columns: number): number[] {
  return Array.from({ length: columns }, (_, c) => {
    const lengths = grid.flatMap((line) => {
      const cell = line[c];
      if (!cell || (cell.colSpan ?? 1) > 1) return [];
      return cell.html.split(/<br\s*\/?>/i).map((words) => words.replace(/<[^>]*>/g, "").replace(/&#?\w+;/g, "x").trim().length);
    });
    return Math.max(8, Math.min(32, ...lengths.length ? [Math.max(...lengths)] : [8]));
  });
}

/** A new table of these words (a grid of rows; rows may be of different lengths). */
export function tableOfGrid(grid: Grid, widths?: number[]): TableData {
  const columnCount = Math.min(MAX_TABLE_COLUMNS, Math.max(1, ...grid.map((row) => row.length)));
  const shares = widths ?? contentWidths(grid, columnCount);
  const columns = Array.from({ length: columnCount }, (_, i) => newColumn(shares[i] > 0 ? shares[i] : 1));
  const rows = grid.slice(0, MAX_TABLE_ROWS).map(newRow);
  if (rows.length === 0) rows.push(newRow());
  const cells = rows.flatMap((row, r) =>
    columns.map((column, c) => {
      const given = grid[r]?.[c];
      const cell: TableCell = { id: createId(), row: row.id, column: column.id, html: given?.html ?? "" };
      if (given?.fill) cell.fill = given.fill;
      return withSpan(cell, Math.min(given?.colSpan ?? 1, columnCount - c), Math.min(given?.rowSpan ?? 1, rows.length - r));
    }),
  );
  return { columns, rows, cells };
}

/** The place (row, column) of a cell, by its id. */
export function tablePlaceOf(table: TableData, cellId: string): { row: number; column: number } | null {
  const cell = table.cells.find((c) => c.id === cellId);
  if (!cell) return null;
  const row = table.rows.findIndex((r) => r.id === cell.row);
  const column = table.columns.findIndex((c) => c.id === cell.column);
  return row < 0 || column < 0 ? null : { row, column };
}

/** The cell that is seen at a place: the one that stands there, or the merged one that covers it. */
export function tableCellAt(table: TableData, row: number, column: number): TableCell | null {
  for (const line of tableLayout(table)) {
    for (const place of line.cells) {
      if (row >= place.row && row < place.row + place.rowSpan && column >= place.column && column < place.column + place.colSpan) return place.cell;
    }
  }
  return null;
}

type Axis = "row" | "column";

function insertLine(table: TableData, axis: Axis, at: number): TableData {
  const full = normalizedTable(table);
  const lines: { id: string }[] = axis === "row" ? full.rows : full.columns;
  if (lines.length >= (axis === "row" ? MAX_TABLE_ROWS : MAX_TABLE_COLUMNS)) return full;
  const index = Math.max(0, Math.min(at, lines.length));
  // A merged cell that the new line goes through reaches over it too.
  const wider = new Set<string>();
  for (const line of tableLayout(full)) {
    for (const place of line.cells) {
      const start = axis === "row" ? place.row : place.column;
      const span = axis === "row" ? place.rowSpan : place.colSpan;
      if (place.cell && start < index && start + span > index) wider.add(place.cell.id);
    }
  }
  const cells = full.cells.map((cell) => (wider.has(cell.id) ? withSpan(cell, (cell.colSpan ?? 1) + (axis === "column" ? 1 : 0), (cell.rowSpan ?? 1) + (axis === "row" ? 1 : 0)) : cell));
  if (axis === "row") {
    const rows = [...full.rows];
    rows.splice(index, 0, newRow());
    return normalizedTable({ columns: full.columns, rows, cells });
  }
  const columns = [...full.columns];
  const beside = full.columns[Math.max(0, index - 1)];
  const average = full.columns.reduce((sum, c) => sum + c.width, 0) / full.columns.length;
  columns.splice(index, 0, { ...newColumn(Math.round(average * 1000) / 1000), align: beside?.align ?? "left" });
  return normalizedTable({ columns, rows: full.rows, cells });
}

function removeLine(table: TableData, axis: Axis, at: number): TableData {
  const full = normalizedTable(table);
  const lines: { id: string }[] = axis === "row" ? full.rows : full.columns;
  if (lines.length <= 1 || at < 0 || at >= lines.length) return full;
  const gone = lines[at].id;
  const changed = new Map<string, TableCell>();
  const dropped = new Set<string>();
  for (const line of tableLayout(full)) {
    for (const place of line.cells) {
      const cell = place.cell;
      if (!cell) continue;
      const start = axis === "row" ? place.row : place.column;
      const span = axis === "row" ? place.rowSpan : place.colSpan;
      if (span <= 1 || at < start || at >= start + span) continue;
      const shorter = withSpan(cell, place.colSpan - (axis === "column" ? 1 : 0), place.rowSpan - (axis === "row" ? 1 : 0));
      if (start === at) {
        // The merged cell begins in the line that goes: it moves on to the next one, in the place of the empty cell there.
        const nextLine = lines[at + 1].id;
        const covered = full.cells.find((c) => (axis === "row" ? c.row === nextLine && c.column === cell.column : c.column === nextLine && c.row === cell.row));
        if (covered) dropped.add(covered.id);
        changed.set(cell.id, axis === "row" ? { ...shorter, row: nextLine } : { ...shorter, column: nextLine });
      } else changed.set(cell.id, shorter);
    }
  }
  const cells = full.cells.filter((cell) => !dropped.has(cell.id)).map((cell) => changed.get(cell.id) ?? cell);
  const kept = cells.filter((cell) => (axis === "row" ? cell.row : cell.column) !== gone);
  return normalizedTable({
    columns: axis === "column" ? full.columns.filter((c) => c.id !== gone) : full.columns,
    rows: axis === "row" ? full.rows.filter((r) => r.id !== gone) : full.rows,
    cells: kept,
  });
}

export const insertTableRow = (table: TableData, at: number) => insertLine(table, "row", at);
export const insertTableColumn = (table: TableData, at: number) => insertLine(table, "column", at);
export const removeTableRow = (table: TableData, at: number) => removeLine(table, "row", at);
export const removeTableColumn = (table: TableData, at: number) => removeLine(table, "column", at);

/** A merged cell taken apart again. */
export function splitTableCell(table: TableData, cellId: string): TableCell[] {
  return table.cells.map((cell) => (cell.id === cellId ? withSpan(cell, 1, 1) : cell));
}

/** The line between the column `boundary` and the next moved by `delta` (a share of the table's width): what the one gains the other loses. */
export function resizeTableColumns(columns: TableColumn[], boundary: number, delta: number): TableColumn[] {
  const left = columns[boundary];
  const right = columns[boundary + 1];
  if (!left || !right) return columns;
  const total = columns.reduce((sum, c) => sum + c.width, 0);
  const least = Math.min(total * 0.04, left.width, right.width);
  const moved = Math.max(least - left.width, Math.min(right.width - least, delta * total));
  const round = (n: number) => Math.round(n * 10000) / 10000;
  return columns.map((c, i) => (i === boundary ? { ...c, width: round(c.width + moved) } : i === boundary + 1 ? { ...c, width: round(c.width - moved) } : c));
}

/**
 * A grid written into the table, its top left corner at (row, column): rows and columns are added as far as it needs. `written` says which cells got
 * which words (for a translation, which keeps them apart).
 */
export function pasteIntoTable(table: TableData, row: number, column: number, grid: Grid): TableData & { written: { id: string; html: string }[] } {
  let next = normalizedTable(table);
  const height = Math.min(grid.length, MAX_TABLE_ROWS - row);
  const width = Math.min(Math.max(0, ...grid.map((line) => line.length)), MAX_TABLE_COLUMNS - column);
  while (next.rows.length < row + height) next = insertTableRow(next, next.rows.length);
  while (next.columns.length < column + width) next = insertTableColumn(next, next.columns.length);
  // Merged cells that reach into the rectangle are taken apart first.
  const apart = new Set<string>();
  for (const line of tableLayout(next)) {
    for (const place of line.cells) {
      if (place.cell && place.row < row + height && place.row + place.rowSpan > row && place.column < column + width && place.column + place.colSpan > column) apart.add(place.cell.id);
    }
  }
  const written: { id: string; html: string }[] = [];
  const cells = next.cells.map((cell) => {
    let result = apart.has(cell.id) ? withSpan(cell, 1, 1) : cell;
    const r = next.rows.findIndex((line) => line.id === cell.row) - row;
    const c = next.columns.findIndex((line) => line.id === cell.column) - column;
    if (r >= 0 && r < height && c >= 0 && c < width) {
      const given = grid[r]?.[c];
      result = withSpan({ ...result, html: given?.html ?? "" }, Math.min(given?.colSpan ?? 1, width - c), Math.min(given?.rowSpan ?? 1, height - r));
      if (given?.fill) result = { ...result, fill: given.fill };
      written.push({ id: result.id, html: result.html });
    }
    return result;
  });
  return { columns: next.columns, rows: next.rows, cells, written };
}

// ---- the clipboard -----------------------------------------------------------------------------------------------------------------------

type Element = Extract<HtmlNode, { tag: string }>;
const isElement = (node: HtmlNode): node is Element => "tag" in node;
const textOf = (node: HtmlNode): string => (isElement(node) ? (["style", "script", "head", "title"].includes(node.tag) ? "" : node.children.map(textOf).join("")) : node.text);

function findAll(nodes: HtmlNode[], tag: string, stopAt?: string): Element[] {
  return nodes.filter(isElement).flatMap((node) => (node.tag === tag ? [node] : node.tag === stopAt ? [] : findAll(node.children, tag, stopAt)));
}

const LINE_ELEMENTS = new Set(["p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "tr"]);

/** The words of a cell as lines: what makes a line of its own in HTML does so here too. */
function cellHtml(nodes: HtmlNode[]): string {
  const lines: string[] = [];
  let run: HtmlNode[] = [];
  const flush = () => {
    const html = inlineHtml(run).replace(/^(\s|<br>)+|(\s|<br>)+$/g, "");
    if (html) lines.push(html);
    run = [];
  };
  for (const node of nodes) {
    if (isElement(node) && (LINE_ELEMENTS.has(node.tag) || node.tag === "ul" || node.tag === "ol" || node.tag === "table" || node.tag === "tbody")) {
      flush();
      const inner = cellHtml(node.children);
      if (inner) lines.push(inner);
    } else run.push(node);
  }
  flush();
  return lines.join("<br>");
}

const styleValue = (attrs: Record<string, string>, name: string) =>
  new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i").exec(attrs.style ?? "")?.[1]?.trim();

/** The first table in the HTML as a grid; null where there is none. */
export function gridOfHtmlTable(html: string): Grid | null {
  const table = findAll(parseHtml(html), "table")[0];
  if (!table) return null;
  const grid: (GridCell | null | undefined)[][] = [];
  findAll(table.children, "tr", "table").forEach((line, r) => {
    if (r >= MAX_TABLE_ROWS) return;
    grid[r] ??= [];
    let c = 0;
    for (const cell of line.children.filter(isElement).filter((node) => node.tag === "td" || node.tag === "th")) {
      while (grid[r][c] !== undefined) c++;
      if (c >= MAX_TABLE_COLUMNS) break;
      const span = (value: string | undefined, most: number) => Math.max(1, Math.min(most, Math.floor(Number(value) || 1)));
      const colSpan = span(cell.attrs.colspan, MAX_TABLE_COLUMNS - c);
      const rowSpan = span(cell.attrs.rowspan, MAX_TABLE_ROWS - r);
      let words = cellHtml(cell.children);
      if (words && /^(bold|[6-9]00)$/i.test(styleValue(cell.attrs, "font-weight") ?? "")) words = `<b>${words}</b>`;
      const fill = hexColor(cell.attrs.bgcolor) ?? hexColor(styleValue(cell.attrs, "background-color") ?? styleValue(cell.attrs, "background"));
      const given: GridCell = { html: words, ...(colSpan > 1 ? { colSpan } : {}), ...(rowSpan > 1 ? { rowSpan } : {}), ...(fill && fill !== "#ffffff" ? { fill } : {}) };
      for (let dy = 0; dy < rowSpan; dy++) {
        grid[r + dy] ??= [];
        for (let dx = 0; dx < colSpan; dx++) grid[r + dy][c + dx] = dy || dx ? null : given;
      }
      c += colSpan;
    }
  });
  const width = Math.max(0, ...grid.map((line) => line?.length ?? 0));
  if (width === 0) return null;
  return Array.from(grid, (line) => Array.from({ length: width }, (_, c) => (line?.[c] === undefined ? { html: "" } : (line[c] as GridCell | null))));
}

/** Whether the first row of an HTML table, and whether its first column, are headings (`<th>`). */
export function headersOfHtmlTable(html: string): { headerRow: boolean; headerColumn: boolean } {
  const table = findAll(parseHtml(html), "table")[0];
  const lines = table
    ? findAll(table.children, "tr", "table").map((line) => line.children.filter(isElement).filter((node) => node.tag === "td" || node.tag === "th"))
    : [];
  const headerRow = !!lines[0]?.length && lines[0].every((cell) => cell.tag === "th");
  const below = lines.slice(headerRow ? 1 : 0);
  return { headerRow, headerColumn: below.length > 0 && below.every((line) => line[0]?.tag === "th") };
}

/** Text with tabs between the cells (what a spreadsheet puts on the clipboard); a cell in quotes may hold tabs and line breaks. */
function gridOfTabbedText(text: string): Grid | null {
  if (!text.includes("\t")) return null;
  const lines: string[][] = [[]];
  let field = "";
  let quoted = false;
  const source = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === "\t") {
      lines[lines.length - 1].push(field);
      field = "";
    } else if (char === "\n") {
      lines[lines.length - 1].push(field);
      field = "";
      lines.push([]);
    } else field += char;
  }
  lines[lines.length - 1].push(field);
  // Cells copied from a spreadsheet: every line has as many, and the first is not empty everywhere (that would be indented text, like code).
  const width = lines[0].length;
  if (width < 2 || lines.some((line) => line.length !== width) || lines.every((line) => line[0] === "")) return null;
  return lines.map((line) => line.map((words) => ({ html: escapeHtml(words).replace(/\n/g, "<br>") })));
}

/**
 * What the clipboard holds as a table: an HTML table with nothing else around it, or text with tabs. Null where it is no table - or only a single
 * cell, which is pasted like any text.
 */
export function clipboardGrid(html: string, text: string): Grid | null {
  let grid: Grid | null = null;
  if (/<table[\s>]/i.test(html)) {
    const nodes = parseHtml(html);
    const table = findAll(nodes, "table")[0];
    // (A page that was copied with a table somewhere in it is pasted as what it is.)
    const squeeze = (words: string) => words.replace(/\s+/g, "");
    if (table && squeeze(nodes.map(textOf).join("")) === squeeze(textOf(table))) grid = gridOfHtmlTable(html);
  } else grid = gridOfTabbedText(text);
  if (!grid || grid.reduce((sum, line) => sum + line.length, 0) < 2) return null;
  return grid;
}
