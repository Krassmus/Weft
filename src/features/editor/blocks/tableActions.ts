import { useDocumentStore } from "../../../core/document/store";
import { insertTableColumn, insertTableRow, pasteIntoTable, removeTableColumn, removeTableRow, splitTableCell, tableCellAt } from "../../../core/document/table";
import type { Grid, TableData } from "../../../core/document/table";
import { isOwnWording } from "../../../core/document/translations";
import type { Block, TableBlock, TableColumn } from "../../../core/types";

/**
 * What the canvas (its context menu, its keys, a paste) and the sidebar do to a table. Each reads the block as it is now - after what was just typed
 * in a cell has been taken over (`settle`) - and hands the change to `onUpdate`.
 */
export function tableNow(blockId: string): TableBlock | null {
  const { content } = useDocumentStore.getState().doc;
  for (const container of [...Object.values(content.pages), ...Object.values(content.layouts)]) {
    const block = (container.blocks as unknown as Record<string, Block>)[blockId];
    if (block?.kind === "table") return block;
  }
  return null;
}

/** The words that are being typed in a cell are taken over (it loses the focus, which commits them). */
function settle() {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active.classList.contains("weft-edit-table-cell")) active.blur();
}

export type HighlightScope = "cell" | "row" | "column";

export function tableActions(blockId: string, onUpdate: ((patch: Partial<Block>) => void) | undefined) {
  const change = (make: (block: TableBlock) => Partial<TableBlock> | null): TableBlock | null => {
    settle();
    const block = tableNow(blockId);
    if (!block) return null;
    const patch = make(block);
    if (patch) onUpdate?.(patch as Partial<Block>);
    return block;
  };
  const shape = (table: TableData): Partial<TableBlock> => ({ columns: table.columns, rows: table.rows, cells: table.cells });
  return {
    insertRow: (at: number) => change((block) => shape(insertTableRow(block, at))),
    insertColumn: (at: number) => change((block) => shape(insertTableColumn(block, at))),
    removeRow: (at: number) => change((block) => shape(removeTableRow(block, at))),
    removeColumn: (at: number) => change((block) => shape(removeTableColumn(block, at))),
    split: (cellId: string) => change((block) => ({ cells: splitTableCell(block, cellId) })),
    align: (columnId: string, align: TableColumn["align"]) => change((block) => ({ columns: block.columns.map((c) => (c.id === columnId ? { ...c, align } : c)) })),
    /** `fill` undefined: the highlight goes. */
    highlight: (scope: HighlightScope, rowId: string, columnId: string, fill: string | undefined) =>
      change((block) => {
        const row = block.rows.findIndex((r) => r.id === rowId);
        const column = block.columns.findIndex((c) => c.id === columnId);
        if (row < 0 || column < 0) return null;
        const seen = tableCellAt(block, row, column);
        return {
          cells: block.cells.map((cell) => {
            if (!(scope === "row" ? cell.row === rowId : scope === "column" ? cell.column === columnId : cell.id === seen?.id)) return cell;
            const next = { ...cell };
            if (fill) next.fill = fill;
            else delete next.fill;
            return next;
          }),
        };
      }),
    /** A grid from the clipboard, its top left corner at (row, column). In another language than the module's own its words are that language's. */
    paste: (row: number, column: number, grid: Grid, language: string | null, defaultLanguage: string | null) =>
      change((block) => {
        const { written, ...table } = pasteIntoTable(block, row, column, grid);
        if (!language || isOwnWording(language, defaultLanguage)) return shape(table);
        const before = new Map(block.cells.map((cell) => [cell.id, cell.html]));
        const cells = table.cells.map((cell) => (before.has(cell.id) ? { ...cell, html: before.get(cell.id)! } : cell));
        const translation = block.translations?.[language] ?? {};
        return {
          ...shape({ ...table, cells }),
          translations: { ...block.translations, [language]: { ...translation, items: { ...translation.items, ...Object.fromEntries(written.map((w) => [w.id, w.html])) } } },
        };
      }),
  };
}
