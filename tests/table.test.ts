import { describe, expect, it } from "vitest";
import { tableLayout } from "../src/core/blocks/table/render.js";
import { reconcileById } from "../src/core/document/plain";
import {
  clipboardGrid,
  headersOfHtmlTable,
  insertTableColumn,
  insertTableRow,
  pasteIntoTable,
  removeTableColumn,
  removeTableRow,
  resizeTableColumns,
  splitTableCell,
  tableOfGrid,
} from "../src/core/document/table";
import type { Grid, TableData } from "../src/core/document/table";
import { importH5p } from "../src/core/import/h5p/convert";
import { orderedValues } from "../src/core/document/ordering";
import type { Block, TableBlock } from "../src/core/types";
import { h5p } from "./fixtures/h5p";

/** The table as it is seen: every row, a merged cell as "words+columns x rows", a covered place left out. */
const seen = (table: TableData) =>
  tableLayout(table).map((row) => row.cells.map((place) => `${place.cell?.html ?? "?"}${place.colSpan > 1 || place.rowSpan > 1 ? `+${place.colSpan}x${place.rowSpan}` : ""}`).join("|"));
const grid = (...lines: string[]): Grid => lines.map((line) => line.split("|").map((html) => (html === "." ? null : { html })));

/** Three by three, "M" reaching over two columns and two rows in the middle of the left side. */
const merged = () => tableOfGrid([[{ html: "a" }, { html: "b" }, { html: "c" }], [{ html: "M", colSpan: 2, rowSpan: 2 }, null, { html: "d" }], [null, null, { html: "e" }]]);

describe("a table", () => {
  it("has a cell for every place, covered ones too", () => {
    const table = merged();
    expect(table.cells).toHaveLength(9);
    expect(seen(table)).toEqual(["a|b|c", "M+2x2|d", "e"]);
  });

  it("lets a merged cell grow with a row or column put through it, and not with one beside it", () => {
    expect(seen(insertTableRow(merged(), 2))).toEqual(["a|b|c", "M+2x3|d", "", "e"]);
    expect(seen(insertTableRow(merged(), 1))).toEqual(["a|b|c", "||", "M+2x2|d", "e"]);
    expect(seen(insertTableColumn(merged(), 1))).toEqual(["a||b|c", "M+3x2|d", "e"]);
    expect(seen(insertTableColumn(merged(), 0))).toEqual(["|a|b|c", "|M+2x2|d", "|e"]);
  });

  it("keeps the words of a merged cell whose first row or column goes", () => {
    expect(seen(removeTableRow(merged(), 1))).toEqual(["a|b|c", "M+2x1|e"]);
    expect(seen(removeTableColumn(merged(), 0))).toEqual(["b|c", "M+1x2|d", "e"]);
    expect(seen(removeTableRow(merged(), 2))).toEqual(["a|b|c", "M+2x1|d"]);
  });

  it("never loses its last row or column", () => {
    const one = tableOfGrid(grid("a"));
    expect(seen(removeTableRow(one, 0))).toEqual(["a"]);
    expect(seen(removeTableColumn(one, 0))).toEqual(["a"]);
  });

  it("takes a merged cell apart", () => {
    const table = merged();
    expect(seen({ ...table, cells: splitTableCell(table, table.cells[3].id) })).toEqual(["a|b|c", "M||d", "||e"]);
  });

  it("gives one column what it takes from the next", () => {
    const { columns } = tableOfGrid(grid("a|b|c"), [1, 1, 2]);
    expect(resizeTableColumns(columns, 0, 0.1).map((c) => c.width)).toEqual([1.4, 0.6, 2]);
    // (A column cannot be pushed away altogether.)
    expect(resizeTableColumns(columns, 0, 1).map((c) => c.width)).toEqual([1.84, 0.16, 2]);
  });

  it("takes pasted cells from where it is told, grows as far as they need and says what it wrote", () => {
    const table = merged();
    const next = pasteIntoTable(table, 2, 2, grid("x|y", "z|w"));
    expect(seen(next)).toEqual(["a|b|c|", "M+2x2|d|", "x|y", "||z|w"]);
    expect(next.written.map((w) => w.html)).toEqual(["x", "y", "z", "w"]);
    // (The cells that were there keep their ids.)
    expect(next.cells.find((c) => c.html === "a")?.id).toBe(table.cells[0].id);
  });
});

describe("the clipboard as a table", () => {
  it("reads what a spreadsheet puts there: tabs, quoted fields, signs of HTML as words", () => {
    expect(clipboardGrid("", 'Name\tAnzahl\r\n"zwei\nZeilen"\t<3\r\n')).toEqual([
      [{ html: "Name" }, { html: "Anzahl" }],
      [{ html: "zwei<br>Zeilen" }, { html: "&lt;3" }],
    ]);
  });

  it("leaves other text alone: no tabs, indented code, lines of different lengths, one word", () => {
    for (const text of ["Zwei\nZeilen", "\tif (a) {\n\t}", "a\tb\nc", "a"]) expect(clipboardGrid("", text)).toBeNull();
  });

  it("reads an HTML table with its merged cells, highlights and bold words - and nothing that could run", () => {
    const html = '<html><head><style>td{}</style></head><body><table><tr><td colspan="2" style="background-color:#FFFF00">Kopf</td></tr><tr><td style="font-weight:700" onclick="x()">fett</td><td><script>x()</script>b</td></tr></table></body></html>';
    expect(clipboardGrid(html, "")).toEqual([
      [{ html: "Kopf", colSpan: 2, fill: "#ffff00" }, null],
      [{ html: "<b>fett</b>" }, { html: "b" }],
    ]);
  });

  it("pastes a web page that only has a table somewhere as the text it is", () => {
    expect(clipboardGrid("<p>Davor</p><table><tr><td>a</td><td>b</td></tr></table>", "Davor\na\tb")).toBeNull();
  });
});

describe("headings of an HTML table", () => {
  it("are what is written as th", () => {
    expect(headersOfHtmlTable("<table><tr><th>a</th><th>b</th></tr><tr><td>c</td><td>d</td></tr></table>")).toEqual({ headerRow: true, headerColumn: false });
    expect(headersOfHtmlTable("<table><tr><th>a</th><td>b</td></tr><tr><th>c</th><td>d</td></tr></table>")).toEqual({ headerRow: false, headerColumn: true });
  });
});

describe("lists with ids in a shared document", () => {
  it("are changed item by item, so that what is unchanged is left as it is", () => {
    const kept = { id: "a", html: "1" };
    const list: { id: string; html: string; fill?: string }[] = [kept, { id: "b", html: "2", fill: "#ff0000" }, { id: "c", html: "3" }];
    reconcileById(list, [{ id: "a", html: "1" }, { id: "n", html: "neu" }, { id: "b", html: "zwei" }]);
    expect(list).toEqual([{ id: "a", html: "1" }, { id: "n", html: "neu" }, { id: "b", html: "zwei" }]);
    expect(list[0]).toBe(kept);
  });
});

describe("H5P import: a table", () => {
  const params = { text: '<table><thead><tr><th>Stoff</th><th>Formel</th></tr></thead><tbody><tr><td><p>Wasser</p></td><td>H<sub>2</sub>O</td></tr></tbody></table>' };
  const tableOf = (bytes: Uint8Array) => {
    const { content } = importH5p(bytes);
    return Object.values(content.pages).flatMap((page) => orderedValues(page.blocks) as Block[]).find((b) => b.kind === "table") as TableBlock;
  };

  it("becomes a table block, on a page of its own or on a slide", () => {
    const flowed = tableOf(h5p("Table", params));
    expect(flowed).toMatchObject({ headerRow: true, headerColumn: false, tableStyle: "grid" });
    expect(seen(flowed)).toEqual(["Stoff|Formel", "Wasser|H<sub>2</sub>O"]);
    const slide = { elements: [{ x: 5, y: 5, width: 60, height: 30, action: { library: "H5P.Table 1.1", params } }] };
    expect(tableOf(h5p("CoursePresentation", { presentation: { slides: [slide] } })).position).toMatchObject({ x: 5, y: 5, width: 60, height: 30 });
  });
});
