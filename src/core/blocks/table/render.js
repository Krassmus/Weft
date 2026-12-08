// How a table (TableBlock) is drawn - for the player, the thumbnails and the PDF alike: one function, told where it draws. Plain JavaScript without
// imports: this file is inlined verbatim (its "export" taken away) into the exported page ahead of the player (core/runtime/buildRuntimeHtml.ts) and
// imported as a module by the editor (render.d.ts). (On the editor's canvas the cells are written in place: that is the editor's own,
// blocks/TableCanvas.tsx, which lays the table out with tableLayout and has the same classes.)
//
//   renderTable(root, props, ctx) draws into `root` (an empty element that has the block's size) and returns { update(props), destroy() }.
//
//   props   { columns: [{ id, width, align }], rows: [{ id }], cells: [{ id, row, column, html, fill, colSpan, rowSpan }], tableStyle, headerRow,
//           headerColumn, fontSize } - the words of the cells in the language that is shown; `tableStyle` "lines" | "grid" | "stripes";
//           `fontSize` in cqw (absent: the slide's).
//   ctx     { mode, applyVariables(node) }: `applyVariables` puts the values of variables in for the placeholders in a cell (only the player has them).
//
//   mode "play"   a table that is larger than its block scrolls (the header row stays at the top); it can then be reached with the keyboard, and is
//                 named by the words of its first row.
//        "edit", "thumbnail", "print"   a picture: what does not fit is cut off.
//
// The look is in blocks/table/render.css.

// Where each cell stands: for every row the cells that begin in it, each with the number of its column and how far it reaches. A place that a merged cell
// covers has none; a place nothing is said about has `cell: null`. (A span is cut off at the edge of the table and never reaches over another one.)
export function tableLayout(table) {
  var columnAt = {};
  var rowAt = {};
  table.columns.forEach(function (column, index) {
    columnAt[column.id] = index;
  });
  table.rows.forEach(function (row, index) {
    rowAt[row.id] = index;
  });
  var at = {};
  table.cells.forEach(function (cell) {
    var r = rowAt[cell.row];
    var c = columnAt[cell.column];
    if (r !== undefined && c !== undefined) at[r + ":" + c] = cell;
  });
  var span = function (value, room) {
    var n = Math.floor(Number(value) || 1);
    return Math.max(1, Math.min(n, room));
  };
  var covered = {};
  return table.rows.map(function (row, r) {
    var cells = [];
    for (var c = 0; c < table.columns.length; c++) {
      if (covered[r + ":" + c]) continue;
      var cell = at[r + ":" + c] || null;
      var colSpan = span(cell && cell.colSpan, table.columns.length - c);
      var rowSpan = span(cell && cell.rowSpan, table.rows.length - r);
      for (var w = 1; w < colSpan; w++) {
        if (covered[r + ":" + (c + w)]) {
          colSpan = w;
          break;
        }
      }
      for (var dy = 0; dy < rowSpan; dy++) {
        for (var dx = 0; dx < colSpan; dx++) if (dy || dx) covered[r + dy + ":" + (c + dx)] = true;
      }
      cells.push({ row: r, column: c, cell: cell, colSpan: colSpan, rowSpan: rowSpan });
    }
    return { id: row.id, cells: cells };
  });
}

// How many rows at the top are the header: one, or as many as a cell of the first row reaches down.
export function tableHeaderRows(layout, headerRow) {
  if (!headerRow || layout.length === 0) return 0;
  return layout[0].cells.reduce(function (most, place) {
    return Math.max(most, place.rowSpan);
  }, 1);
}

// The colour of the words on a highlighted cell: black or white, whichever stands out more (WCAG's relative luminance). "" for what is no colour.
export function tableInk(fill) {
  var match = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(String(fill || ""));
  if (!match) return "";
  var hex = match[1];
  if (hex.length === 3) hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
  var number = parseInt(hex, 16);
  var channels = [(number >> 16) & 255, (number >> 8) & 255, number & 255].map(function (value) {
    var c = value / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2] > 0.1791 ? "#000000" : "#ffffff";
}

// How narrow a table may get before it scrolls sideways (in em of its type): so wide that in no column a word of ordinary length is broken apart.
export function tableMinWidth(table) {
  var total = table.columns.reduce(function (sum, column) {
    return sum + (column.width > 0 ? column.width : 1);
  }, 0);
  var longest = {};
  table.cells.forEach(function (cell) {
    if (cell.colSpan > 1) return;
    String(cell.html || "")
      .replace(/<(br|\/p|\/div|\/li)\b[^>]*>/gi, " ")
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&#?\w+;/g, "x")
      .split(/[\s\u002d\u2010\u00ad]+/)
      .forEach(function (word) {
        longest[cell.column] = Math.max(longest[cell.column] || 0, word.length);
      });
  });
  var sum = 0;
  var most = 0;
  table.columns.forEach(function (column) {
    // (The room around the words, and about 0.6em a letter - up to a long word; a longer one is broken.)
    var needed = 1.2 + 0.6 * Math.max(2, Math.min(14, longest[column.id] || 0));
    sum += needed;
    most = Math.max(most, needed / ((column.width > 0 ? column.width : 1) / total));
  });
  // (A column made very narrow by hand does not blow the whole table up.)
  return Math.round(Math.min(most, sum * 1.4) * 10) / 10;
}

export function renderTable(root, props, ctx) {
  var live = ctx.mode === "play";
  var data = props;
  var observer = null;

  var scroller = document.createElement("div");
  scroller.className = "weft-table-scroll";
  var table = null;
  var texts = [];

  var build = function () {
    var next = document.createElement("table");
    next.className = "weft-table is-" + (data.tableStyle === "grid" || data.tableStyle === "stripes" ? data.tableStyle : "lines");
    var style = "min-width:" + tableMinWidth(data) + "em;";
    if (data.fontSize) style += "font-size:" + data.fontSize + "cqw;";
    next.setAttribute("style", style);

    var total = data.columns.reduce(function (sum, column) {
      return sum + (column.width > 0 ? column.width : 1);
    }, 0);
    var group = document.createElement("colgroup");
    data.columns.forEach(function (column) {
      var col = document.createElement("col");
      col.setAttribute("style", "width:" + (((column.width > 0 ? column.width : 1) / total) * 100).toFixed(3) + "%;");
      group.appendChild(col);
    });
    next.appendChild(group);

    var layout = tableLayout(data);
    var headRows = tableHeaderRows(layout, data.headerRow);
    var head = headRows ? document.createElement("thead") : null;
    var body = document.createElement("tbody");
    texts = [];
    layout.forEach(function (row, r) {
      var tr = document.createElement("tr");
      if (r >= headRows) tr.className = (r - headRows) % 2 === 0 ? "is-odd" : "is-even";
      row.cells.forEach(function (place) {
        var inHead = r < headRows;
        var atSide = data.headerColumn && place.column === 0;
        var element = document.createElement(inHead || atSide ? "th" : "td");
        if (inHead) element.setAttribute("scope", "col");
        else if (atSide) element.setAttribute("scope", "row");
        if (place.colSpan > 1) element.setAttribute("colspan", String(place.colSpan));
        if (place.rowSpan > 1) element.setAttribute("rowspan", String(place.rowSpan));
        var names = [];
        if (r === 0) names.push("is-first-row");
        if (place.column === 0) names.push("is-first-column");
        if (names.length) element.className = names.join(" ");
        var css = "text-align:" + (data.columns[place.column].align || "left") + ";";
        var cell = place.cell;
        var ink = cell ? tableInk(cell.fill) : "";
        if (ink) css += "background-color:" + cell.fill + ";color:" + ink + ";";
        element.setAttribute("style", css);
        var words = document.createElement("div");
        words.className = "weft-table-cell";
        element.appendChild(words);
        if (cell) texts.push({ element: words, id: cell.id });
        tr.appendChild(element);
      });
      (r < headRows ? head : body).appendChild(tr);
    });
    if (head) next.appendChild(head);
    next.appendChild(body);

    var html = {};
    data.cells.forEach(function (cell) {
      html[cell.id] = cell.html;
    });
    texts.forEach(function (entry) {
      entry.element.innerHTML = html[entry.id] || "";
      if (ctx.applyVariables) ctx.applyVariables(entry.element);
    });

    if (table) scroller.removeChild(table);
    table = next;
    scroller.appendChild(table);
    if (observer) observer.observe(table);
  };

  // Whether there is something to scroll to: then the header gets a background of its own, and the table can be reached with the keyboard.
  var measure = function () {
    var over = scroller.scrollHeight > scroller.clientHeight + 1 || scroller.scrollWidth > scroller.clientWidth + 1;
    scroller.classList.toggle("is-scrolling", over);
    if (over) {
      scroller.setAttribute("tabindex", "0");
      // (A region needs a name: the words of the first row.)
      var first = table.querySelector("tr");
      var name = first
        ? Array.prototype.map
            .call(first.children, function (cell) {
              return (cell.textContent || "").trim();
            })
            .filter(Boolean)
            .join(", ")
        : "";
      if (name) {
        scroller.setAttribute("role", "region");
        scroller.setAttribute("aria-label", name);
      }
    } else {
      scroller.removeAttribute("tabindex");
      scroller.removeAttribute("role");
      scroller.removeAttribute("aria-label");
    }
  };

  if (live) {
    // (The player puts the block on the page after it is drawn: the observer's first call is the first measure.)
    if (typeof ResizeObserver === "function") {
      observer = new ResizeObserver(measure);
      observer.observe(scroller);
    }
    // The keys that scroll the table are not the keys that turn the page.
    scroller.addEventListener("keydown", function (ev) {
      var sideways = (ev.key === "ArrowLeft" || ev.key === "ArrowRight") && scroller.scrollWidth > scroller.clientWidth + 1;
      var down = ev.key === " " && scroller.scrollHeight > scroller.clientHeight + 1;
      if (sideways || down) ev.stopPropagation();
    });
  }

  build();
  root.appendChild(scroller);
  if (live) measure();

  return {
    // The language changed (or the words did): the table is drawn again.
    update: function (next) {
      data = next;
      if (observer && table) observer.unobserve(table);
      build();
      if (live) measure();
    },
    destroy: function () {
      if (observer) observer.disconnect();
      if (scroller.parentNode) scroller.parentNode.removeChild(scroller);
    },
  };
}
