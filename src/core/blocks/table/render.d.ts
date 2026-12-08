import type { TableCell, TableColumn, TableRow, TableStyle } from "../../types";

/** What a table says (see render.js). */
export interface TableRenderProps {
  columns: TableColumn[];
  rows: TableRow[];
  /** The cells with their words in the language that is shown. */
  cells: TableCell[];
  tableStyle: TableStyle;
  headerRow: boolean;
  headerColumn: boolean;
  /** The size of the words in cqw; absent: the slide's. */
  fontSize?: number;
}

/** What the place a table is drawn in provides (see render.js). */
export interface TableRenderContext {
  mode: "play" | "edit" | "thumbnail" | "print";
  /** Puts the values of variables in for the placeholders in the node (only the player has them). */
  applyVariables?: (node: HTMLElement) => void;
}

export interface TableRenderInstance {
  update(props: TableRenderProps): void;
  destroy(): void;
}

/** A cell where it stands (see tableLayout). */
export interface TablePlace {
  row: number;
  column: number;
  cell: TableCell | null;
  colSpan: number;
  rowSpan: number;
}

export function tableLayout(table: { columns: TableColumn[]; rows: TableRow[]; cells: TableCell[] }): { id: string; cells: TablePlace[] }[];
export function tableHeaderRows(layout: { cells: TablePlace[] }[], headerRow: boolean): number;
export function tableInk(fill: string | null | undefined): string;
export function renderTable(root: HTMLElement, props: TableRenderProps, ctx: TableRenderContext): TableRenderInstance;
export function tableMinWidth(table: { columns: { id: string; width: number }[]; cells: { column: string; html: string; colSpan?: number }[] }): number;
