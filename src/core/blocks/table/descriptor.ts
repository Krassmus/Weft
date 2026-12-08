import { createId } from "../../id";
import { tr } from "../../i18n/tr";
import type { TableBlock } from "../../types";
import type { BlockDescriptor, BlockProblem } from "../types";

// The words of some html in one line, as `weft inspect` shows them.
const clip = (html: string, max: number) => {
  const plain = html
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6])>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
};

function emptyTable(): Pick<TableBlock, "columns" | "rows" | "cells"> {
  const columns = [1, 2, 3].map(() => ({ id: createId(), width: 1, align: "left" as const }));
  const rows = [1, 2, 3].map(() => ({ id: createId() }));
  const cells = rows.flatMap((row, r) => columns.map((column, c) => ({ id: createId(), row: row.id, column: column.id, html: r === 0 ? tr("ui.table_default_heading", { n0: c + 1 }) : "" })));
  return { columns, rows, cells };
}

/**
 * The table: rows and columns of formatted words, with a header row and/or column, three looks and highlighted cells - see TableBlock. Drawn by one
 * function for the player, the thumbnails and the PDF (blocks/table/render.js); on the canvas its cells are written in place, the columns are dragged
 * wider and a table from the clipboard is pasted into it (blocks/TableCanvas.tsx), and its panel is its own (panels/TableEditor.tsx). What is done to
 * rows and columns is in document/table.ts.
 */
export const tableBlock: BlockDescriptor<TableBlock> = {
  kind: "table",
  version: 1,
  cliName: "Tabelle",
  schemaDefinition: "TableBlock",
  description: "Eine Tabelle: Zeilen und Spalten mit formatiertem Text, Kopfzeile/-spalte, drei Stile, hervorgehobene Zellen; was nicht in den Block passt, scrollt.",
  placement: { pageOnly: false, box: { x: 10, y: 30, width: 80, height: 40 } },
  fields: {
    columns: {
      type: "list",
      item: { width: { type: "number", min: 0 }, align: { type: "choice", options: ["left", "center", "right"] } },
      newItem: () => ({ id: createId(), width: 1, align: "left" }),
      history: { add: "Spalte einfügen", addMany: "Spalten einfügen", change: "Spalte ändern" },
    },
    rows: {
      type: "list",
      item: {},
      newItem: () => ({ id: createId() }),
      history: { add: "Zeile einfügen", addMany: "Zeilen einfügen", change: "Zeile ändern" },
    },
    // (The words of the cells are kept in a translation by the id of the cell, `items[id]`.)
    cells: {
      type: "list",
      item: {
        row: { type: "text" },
        column: { type: "text" },
        html: { type: "html", translatable: true, shown: true, variables: true },
        fill: { type: "text", sample: "#fde68a" },
        colSpan: { type: "number", min: 1 },
        rowSpan: { type: "number", min: 1 },
      },
      newItem: () => ({ id: createId(), row: "", column: "", html: "" }),
      history: { add: "Zelle hinzufügen", addMany: "Zellen hinzufügen", change: "Zelle ändern" },
      cliRole: (number) => `Zelle ${number}`,
    },
    tableStyle: { type: "choice", options: ["lines", "grid", "stripes"] },
    headerRow: { type: "bool" },
    headerColumn: { type: "bool" },
    fontSize: { type: "number", min: 0.5 },
  },
  defaults: () => ({
    kind: "table",
    ...emptyTable(),
    tableStyle: "lines",
    headerRow: true,
    headerColumn: false,
  }),
  summary: (block) => {
    const first = block.rows[0];
    const head = block.columns
      .map((column) => clip(block.cells.find((cell) => cell.row === first?.id && cell.column === column.id)?.html ?? "", 20))
      .filter(Boolean)
      .slice(0, 4);
    return `${block.rows.length} Zeilen × ${block.columns.length} Spalten${head.length ? `: ${head.join(" | ")}` : ""}`;
  },
  validate: (block) => {
    const problems: BlockProblem[] = [];
    if (block.columns.length === 0 || block.rows.length === 0) {
      problems.push({ level: "warning", code: "table-empty", message: "Tabelle ohne Zeilen oder Spalten." });
      return problems;
    }
    const rows = new Set(block.rows.map((row) => row.id));
    const columns = new Set(block.columns.map((column) => column.id));
    const places = new Set<string>();
    for (const cell of block.cells) {
      const place = `${cell.row}:${cell.column}`;
      if (!rows.has(cell.row) || !columns.has(cell.column))
        problems.push({ level: "warning", code: "table-cell-lost", message: `Die Zelle ${cell.id} steht in keiner Zeile oder Spalte der Tabelle und wird nicht gezeigt.`, hint: "row und column müssen die ids einer Zeile und einer Spalte sein." });
      else if (places.has(place)) problems.push({ level: "warning", code: "table-cell-twice", message: `Zwei Zellen stehen am selben Platz der Tabelle (Zelle ${cell.id}).` });
      places.add(place);
    }
    return problems;
  },
};
