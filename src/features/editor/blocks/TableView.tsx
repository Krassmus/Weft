import { renderTable } from "../../../core/blocks/table/render.js";
import type { TableRenderContext, TableRenderProps } from "../../../core/blocks/table/render.js";
import { itemWording } from "../../../core/document/translations";
import { withProgress } from "../../../core/document/variablePlaceholders";
import type { TableBlock } from "../../../core/types";
import { RenderHost } from "./RenderHost";

/**
 * A table as it is drawn in the thumbnails and the PDF: by the function the player draws it with (blocks/table/render.js). (On the canvas its cells
 * are written in place: TableCanvas.)
 */
export function TableView({ block, lang, defaultLang, mode, progress }: { block: TableBlock; lang: string | null; defaultLang: string | null; mode: TableRenderContext["mode"]; progress?: number | null }) {
  const props: TableRenderProps = {
    columns: block.columns,
    rows: block.rows,
    cells: block.cells.map((cell) => ({ ...cell, html: withProgress(itemWording(block, "cells", cell.id, lang, defaultLang), progress) })),
    tableStyle: block.tableStyle,
    headerRow: block.headerRow,
    headerColumn: block.headerColumn,
    fontSize: block.fontSize,
  };
  return <RenderHost render={renderTable} props={props} ctx={{ mode }} />;
}
