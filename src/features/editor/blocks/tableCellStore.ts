import { create } from "zustand";

/**
 * The cell of a table that was clicked last (the canvas, TableCanvas) - what the sidebar highlights, aligns and inserts rows and columns next to
 * (panels/TableEditor). Kept by the ids of its row and column, which stay when others are put in or taken out.
 */
interface TableCellState {
  blockId: string | null;
  rowId: string | null;
  columnId: string | null;
  select: (blockId: string, rowId: string, columnId: string) => void;
}

export const useTableCell = create<TableCellState>((set) => ({
  blockId: null,
  rowId: null,
  columnId: null,
  select: (blockId, rowId, columnId) => set({ blockId, rowId, columnId }),
}));
