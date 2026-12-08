import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { tableHeaderRows, tableInk, tableLayout, tableMinWidth } from "../../../core/blocks/table/render.js";
import type { TablePlace } from "../../../core/blocks/table/render.js";
import { clipboardGrid, resizeTableColumns, tablePlaceOf } from "../../../core/document/table";
import { itemWording, itemWordingPatch } from "../../../core/document/translations";
import { tr } from "../../../core/i18n/tr";
import type { Block, TableBlock, TableColumn } from "../../../core/types";
import { ContextMenu, useContextMenu } from "../ContextMenu";
import type { ContextMenuItem } from "../ContextMenu";
import { useEditingLanguage } from "../useEditingLanguage";
import { EditableRichText } from "./BlockView";
import { caretAt, caretOnLine, caretX, focusItem } from "./listCaret";
import { tableActions, tableNow } from "./tableActions";
import { useTableCell } from "./tableCellStore";

/**
 * A table on the canvas: every cell is rich text written in place (Tab and the arrow keys go from one to the next, Tab at the end makes a new row),
 * the lines between the columns are dragged while the block is selected, rows and columns come and go with the context menu (and the sidebar:
 * panels/TableEditor), and cells copied from a spreadsheet are pasted from the cell the caret is in. Laid out like the player's table
 * (core/blocks/table/render.js), with the same classes; what does not fit in the block scrolls here too.
 */
export function TableCanvas({
  block,
  selected,
  editing,
  onUpdate,
  menuItems,
}: {
  block: TableBlock;
  selected: boolean;
  editing: boolean;
  onUpdate?: (patch: Partial<Block>) => void;
  /** What every block's context menu has (its place in the stack, delete). */
  menuItems: ContextMenuItem[];
}) {
  const contextMenu = useContextMenu();
  const { lang, defaultLang } = useEditingLanguage();
  const currentRow = useTableCell((s) => (s.blockId === block.id ? s.rowId : null));
  const currentColumn = useTableCell((s) => (s.blockId === block.id ? s.columnId : null));
  const rootRef = useRef<HTMLDivElement>(null);
  const sizerRef = useRef<HTMLDivElement>(null);
  // The widths of the columns while one of their lines is dragged.
  const [dragged, setDragged] = useState<TableColumn[] | null>(null);
  const columns = dragged ?? block.columns;
  const layout = tableLayout(block);
  const headRows = tableHeaderRows(layout, block.headerRow);
  const places = layout.flatMap((row) => row.cells);
  const total = columns.reduce((sum, c) => sum + (c.width > 0 ? c.width : 1), 0);
  const actions = tableActions(block.id, onUpdate);

  // Where the caret goes once the table has been drawn again (a new row, a paste).
  const pending = useRef<{ row: string; column: string } | null>(null);
  const textAt = (row: string, column: string) => rootRef.current?.querySelector<HTMLElement>(`[data-cell="${row}:${column}"] .weft-edit-table-cell`) ?? null;
  useEffect(() => {
    const wanted = pending.current;
    if (!wanted) return;
    pending.current = null;
    const text = textAt(wanted.row, wanted.column);
    if (text) focusItem(text, "end");
  }, [block.cells]);

  function onCellKey(event: ReactKeyboardEvent<HTMLDivElement>, index: number, el: HTMLDivElement) {
    if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
    const place = places[index];
    const go = (target: TablePlace | undefined, where: Parameters<typeof focusItem>[1]) => {
      const cell = target?.cell;
      const text = cell ? textAt(cell.row, cell.column) : null;
      if (!text) return false;
      event.preventDefault();
      focusItem(text, where);
      return true;
    };
    const below = (row: number) => places.find((p) => p.row <= row && row < p.row + p.rowSpan && p.column <= place.column && place.column < p.column + p.colSpan);
    if (event.key === "Tab") {
      event.preventDefault();
      const next = places[index + (event.shiftKey ? -1 : 1)];
      if (next) go(next, "end");
      else if (!event.shiftKey) {
        actions.insertRow(block.rows.length);
        const now = tableNow(block.id);
        if (now && now.rows.length > block.rows.length) pending.current = { row: now.rows[now.rows.length - 1].id, column: now.columns[0].id };
      }
      return;
    }
    if (event.shiftKey) return;
    if (event.key === "ArrowDown" && caretOnLine(el, "last")) go(below(place.row + place.rowSpan), { x: caretX(el), line: "first" });
    else if (event.key === "ArrowUp" && caretOnLine(el, "first")) go(below(place.row - 1), { x: caretX(el), line: "last" });
    else if (event.key === "ArrowRight" && caretAt(el, "end")) go(places[index + 1], "start");
    else if (event.key === "ArrowLeft" && caretAt(el, "start")) go(places[index - 1], "end");
  }

  function startColumnDrag(boundary: number, event: ReactPointerEvent) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const width = sizerRef.current?.getBoundingClientRect().width;
    if (!width) return;
    const start = block.columns;
    const from = event.clientX;
    let next = start;
    const move = (e: PointerEvent) => {
      next = resizeTableColumns(start, boundary, (e.clientX - from) / width);
      setDragged(next);
    };
    const finish = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      document.body.style.cursor = "";
      setDragged(null);
      if (next !== start) onUpdate?.({ columns: next } as Partial<Block>);
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  }

  function cellMenu(place: TablePlace): ContextMenuItem[] {
    const items: ContextMenuItem[] = [
      { label: tr("ui.table_row_above"), onClick: () => void actions.insertRow(place.row) },
      { label: tr("ui.table_row_below"), onClick: () => void actions.insertRow(place.row + place.rowSpan) },
      { label: tr("ui.table_column_left"), onClick: () => void actions.insertColumn(place.column) },
      { label: tr("ui.table_column_right"), onClick: () => void actions.insertColumn(place.column + place.colSpan) },
      { separator: true },
    ];
    if (block.rows.length > 1) items.push({ label: tr("ui.table_delete_row"), danger: true, onClick: () => void actions.removeRow(place.row) });
    if (block.columns.length > 1) items.push({ label: tr("ui.table_delete_column"), danger: true, onClick: () => void actions.removeColumn(place.column) });
    if (place.cell && (place.colSpan > 1 || place.rowSpan > 1)) items.push({ label: tr("ui.table_split_cell"), onClick: () => void actions.split(place.cell!.id) });
    if (menuItems.length > 0) items.push({ separator: true }, ...menuItems);
    return items;
  }

  const cellElement = (place: TablePlace) => {
    const row = block.rows[place.row];
    const column = columns[place.column];
    const cell = place.cell;
    const inHead = place.row < headRows;
    const Tag = inHead || (block.headerColumn && place.column === 0) ? "th" : "td";
    const ink = cell ? tableInk(cell.fill) : "";
    const style: CSSProperties = { textAlign: column.align || "left", ...(ink ? { backgroundColor: cell!.fill, color: ink } : {}) };
    const index = places.indexOf(place);
    const pick = () => useTableCell.getState().select(block.id, row.id, column.id);
    return (
      <Tag
        key={column.id}
        data-cell={`${row.id}:${column.id}`}
        colSpan={place.colSpan > 1 ? place.colSpan : undefined}
        rowSpan={place.rowSpan > 1 ? place.rowSpan : undefined}
        className={[place.row === 0 ? "is-first-row" : "", place.column === 0 ? "is-first-column" : "", selected && currentRow === row.id && currentColumn === column.id ? "is-current" : ""].join(" ").trim() || undefined}
        style={style}
        onPointerDown={pick}
        onFocus={pick}
        onContextMenu={(e) => {
          pick();
          contextMenu.open(e, cellMenu(place));
        }}
      >
        {cell && (
          <EditableRichText
            className="weft-table-cell weft-edit-table-cell"
            html={itemWording(block, "cells", cell.id, lang, defaultLang)}
            editable={selected && editing}
            wholeMode={selected && !editing}
            autoFocus={false}
            onKeyDown={(event, api) => onCellKey(event, index, api.el)}
            onCommit={(html) => onUpdate?.(itemWordingPatch(tableNow(block.id) ?? block, "cells", cell.id, lang, defaultLang, html))}
          />
        )}
      </Tag>
    );
  };

  const rows = layout.map((row, r) => (
    <tr key={row.id} className={r >= headRows ? ((r - headRows) % 2 === 0 ? "is-odd" : "is-even") : undefined}>
      {row.cells.map(cellElement)}
    </tr>
  ));

  let share = 0;
  return (
    <div
      ref={rootRef}
      className="weft-table-scroll weft-edit-table"
      // (A press on a scrollbar is not a press on the block.)
      onPointerDown={(e) => {
        const el = e.currentTarget;
        const rect = el.getBoundingClientRect();
        const scale = rect.width / el.offsetWidth || 1;
        if (e.target === el && ((e.clientX - rect.left) / scale > el.clientWidth || (e.clientY - rect.top) / scale > el.clientHeight)) e.stopPropagation();
      }}
      onPasteCapture={(e) => {
        const grid = clipboardGrid(e.clipboardData.getData("text/html"), e.clipboardData.getData("text/plain"));
        const target = (e.target as HTMLElement).closest<HTMLElement>("[data-cell]")?.dataset.cell?.split(":");
        if (!grid || !target) return;
        e.preventDefault();
        e.stopPropagation();
        const cell = block.cells.find((c) => c.row === target[0] && c.column === target[1]);
        const at = cell ? tablePlaceOf(block, cell.id) : null;
        if (!at) return;
        actions.paste(at.row, at.column, grid, lang, defaultLang);
        pending.current = { row: target[0], column: target[1] };
      }}
    >
      <div ref={sizerRef} className="weft-edit-table-sizer" style={{ minWidth: `${tableMinWidth(block)}em`, ...(block.fontSize ? { fontSize: `${block.fontSize}cqw` } : {}) }}>
        <table className={`weft-table is-${block.tableStyle}`} style={block.fontSize ? { fontSize: `${block.fontSize}cqw` } : undefined}>
          <colgroup>
            {columns.map((column) => (
              <col key={column.id} style={{ width: `${((column.width > 0 ? column.width : 1) / total) * 100}%` }} />
            ))}
          </colgroup>
          {headRows > 0 && <thead>{rows.slice(0, headRows)}</thead>}
          <tbody>{rows.slice(headRows)}</tbody>
        </table>
        {selected &&
          onUpdate &&
          columns.slice(0, -1).map((column, i) => {
            share += (column.width > 0 ? column.width : 1) / total;
            return <div key={column.id} className="weft-edit-table-handle" style={{ left: `${share * 100}%` }} onPointerDown={(e) => startColumnDrag(i, e)} />;
          })}
      </div>
      <ContextMenu menu={contextMenu.menu} onClose={contextMenu.close} />
    </div>
  );
}
