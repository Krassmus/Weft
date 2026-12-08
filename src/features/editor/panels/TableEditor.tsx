import { useState } from "react";
import { tableLayout } from "../../../core/blocks/table/render.js";
import { tr } from "../../../core/i18n/tr";
import type { Block, TableBlock, TableColumn, TableStyle } from "../../../core/types";
import { tableActions } from "../blocks/tableActions";
import type { HighlightScope } from "../blocks/tableActions";
import { useTableCell } from "../blocks/tableCellStore";
import { Collapsible } from "../Collapsible";
import { ColorField } from "../ColorField";
import { LanguageSelect } from "./LanguageSelect";

const STYLES: { value: TableStyle; label: () => string }[] = [
  { value: "lines", label: () => tr("ui.table_style_lines") },
  { value: "grid", label: () => tr("ui.table_style_grid") },
  { value: "stripes", label: () => tr("ui.table_style_stripes") },
];

/**
 * The panel of a table: how it looks, whether it has a header, and - for the cell that was clicked on the slide - the highlight, the alignment of its
 * column and the rows and columns next to it.
 */
export function TableEditor({ block, onUpdate }: { block: TableBlock; onUpdate: (patch: Partial<Block>) => void }) {
  const update = (patch: Partial<TableBlock>) => onUpdate(patch as Partial<Block>);
  const actions = tableActions(block.id, onUpdate);
  const rowId = useTableCell((s) => (s.blockId === block.id ? s.rowId : null));
  const columnId = useTableCell((s) => (s.blockId === block.id ? s.columnId : null));
  const [scope, setScope] = useState<HighlightScope>("cell");
  const row = block.rows.findIndex((r) => r.id === rowId);
  const column = block.columns.findIndex((c) => c.id === columnId);
  const place = row >= 0 && column >= 0 ? tableLayout(block).flatMap((line) => line.cells).find((p) => row >= p.row && row < p.row + p.rowSpan && column >= p.column && column < p.column + p.colSpan) : undefined;
  const fill = place?.cell?.fill;

  return (
    <>
      <Collapsible title={tr("ui.table")}>
        <LanguageSelect block={block} />
        <label className="weft-field">
          <span>{tr("ui.table_style")}</span>
          <select value={block.tableStyle} onChange={(e) => update({ tableStyle: e.target.value as TableStyle })}>
            {STYLES.map((style) => (
              <option key={style.value} value={style.value}>
                {style.label()}
              </option>
            ))}
          </select>
        </label>
        <label className="weft-field weft-field-inline">
          <input type="checkbox" checked={block.headerRow} onChange={(e) => update({ headerRow: e.target.checked })} />
          <span>{tr("ui.table_header_row")}</span>
        </label>
        <label className="weft-field weft-field-inline">
          <input type="checkbox" checked={block.headerColumn} onChange={(e) => update({ headerColumn: e.target.checked })} />
          <span>{tr("ui.table_header_column")}</span>
        </label>
        <label className="weft-field">
          <span>{tr("ui.table_font_size")}</span>
          <input
            type="number"
            min={0.5}
            max={8}
            step={0.1}
            value={block.fontSize ?? ""}
            onChange={(e) => {
              const size = Number(e.target.value);
              update({ fontSize: e.target.value && size >= 0.5 ? size : undefined });
            }}
          />
        </label>
        <p className="weft-field-hint">{tr("ui.table_rows_columns", { n0: block.rows.length, n1: block.columns.length })}</p>
        <button type="button" className="weft-ghost-button weft-full-width" onClick={() => void actions.insertRow(block.rows.length)}>
          {tr("ui.table_add_row")}
        </button>
        <button type="button" className="weft-ghost-button weft-full-width" onClick={() => void actions.insertColumn(block.columns.length)}>
          {tr("ui.table_add_column")}
        </button>
        <p className="weft-field-hint">{tr("ui.table_paste_hint")}</p>
      </Collapsible>

      <Collapsible title={tr("ui.table_cell_section")}>
        {!place ? (
          <p className="weft-field-hint">{tr("ui.table_no_cell")}</p>
        ) : (
          <>
            <label className="weft-field">
              <span>{tr("ui.table_highlight_for")}</span>
              <select value={scope} onChange={(e) => setScope(e.target.value as HighlightScope)}>
                <option value="cell">{tr("ui.table_highlight_cell")}</option>
                <option value="row">{tr("ui.table_highlight_row")}</option>
                <option value="column">{tr("ui.table_highlight_column")}</option>
              </select>
            </label>
            <div className="weft-field">
              <span>{tr("ui.table_highlight")}</span>
              <ColorField
                value={fill ?? "#fde68a"}
                isDefault={!fill}
                ariaLabel={tr("ui.table_highlight")}
                onChange={(color) => void actions.highlight(scope, rowId!, columnId!, color)}
                onReset={() => void actions.highlight(scope, rowId!, columnId!, undefined)}
              />
            </div>
            <label className="weft-field">
              <span>{tr("ui.table_column_align")}</span>
              <select value={block.columns[column].align || "left"} onChange={(e) => void actions.align(columnId!, e.target.value as TableColumn["align"])}>
                <option value="left">{tr("ui.align_left")}</option>
                <option value="center">{tr("ui.centre")}</option>
                <option value="right">{tr("ui.align_right")}</option>
              </select>
            </label>
            <button type="button" className="weft-ghost-button weft-full-width" onClick={() => void actions.insertRow(place.row)}>
              {tr("ui.table_row_above")}
            </button>
            <button type="button" className="weft-ghost-button weft-full-width" onClick={() => void actions.insertRow(place.row + place.rowSpan)}>
              {tr("ui.table_row_below")}
            </button>
            <button type="button" className="weft-ghost-button weft-full-width" onClick={() => void actions.insertColumn(place.column)}>
              {tr("ui.table_column_left")}
            </button>
            <button type="button" className="weft-ghost-button weft-full-width" onClick={() => void actions.insertColumn(place.column + place.colSpan)}>
              {tr("ui.table_column_right")}
            </button>
            {block.rows.length > 1 && (
              <button type="button" className="weft-ghost-button weft-full-width" onClick={() => void actions.removeRow(place.row)}>
                {tr("ui.table_delete_row")}
              </button>
            )}
            {block.columns.length > 1 && (
              <button type="button" className="weft-ghost-button weft-full-width" onClick={() => void actions.removeColumn(place.column)}>
                {tr("ui.table_delete_column")}
              </button>
            )}
            {place.cell && (place.colSpan > 1 || place.rowSpan > 1) && (
              <button type="button" className="weft-ghost-button weft-full-width" onClick={() => void actions.split(place.cell!.id)}>
                {tr("ui.table_split_cell")}
              </button>
            )}
          </>
        )}
      </Collapsible>
    </>
  );
}
