// How a CodeBlock (core/types.ts) is drawn - for the player, the editor's thumbnails and the PDF alike: the highlighted text in a box of its own colours
// (the theme), at a size that scales with the slide. One function, told where it draws. Plain JavaScript without imports: this file is inlined verbatim
// (its "export" taken away) into the exported page ahead of the player (core/runtime/buildRuntimeHtml.ts) and imported as a module by the editor
// (render.d.ts). (On the editor's canvas the code is typed straight into the block, over the highlighted copy: that is the editor's own, CodeView.)
//
//   renderCode(root, props, ctx) draws into `root` (an empty element that has the block's size) and returns { update(props), destroy() }.
//
//   props   what the block says: { html, theme, fontSize, transparentBackground, lineNumbers } -
//           html          the code already highlighted (highlight.js, as HTML): the player never runs the highlighter - the page is built with the HTML
//                         of every code block (buildRuntimeHtml.ts), the editor makes it with the same function (core/code/highlight.ts)
//           theme         the id of one of the themes (core/code/codeThemes.ts): the colours are the theme's CSS, which is scoped to `.weft-code-theme-<id>`
//           fontSize      in px on a slide that is 960 px wide: written as a share of the slide's width (cqw), so it scales with the slide
//           transparentBackground   drops the theme's background colour (the text colours stay)
//           lineNumbers   puts the number of each line at its left (CSS: the number is the `data-n` of the line, so it is no part of the text)
//   The instance also has highlight(lines, durationMs): the Aktionseffekt "Hervorhebung" - the lines (numbers from 1; none: take the highlight away) stay as
//           they are, all the others fade, and where the highlighted ones are out of sight the code scrolls to them. It takes durationMs and stays until
//           the next call (also after update(props)).
//
//   ctx     { mode, text } - `mode` is "play" | "edit" | "thumbnail" | "print": the code is the same in all of them (it scrolls where there is more of it
//           than the box holds, except in a thumbnail, where the stylesheet keeps it still). `text(key)`: the editor's own words, "enterCode" - what an
//           empty block says outside the player (the player shows nothing).
//
// The look is in blocks/code/render.css and the theme's CSS.

/**
 * The highlighted code as one element per line: `<span class="weft-code-line" data-n="3">…\n</span>` (the line break is the last character of each line but
 * the last, so the text of all of them is the very text of the code). highlight.js writes spans that run over several lines (a comment, a string): they are
 * closed at the end of a line and opened again at the start of the next. `marked` (numbers from 1) are the lines that get the class `weft-code-hl`.
 * Used by the editor as well, which draws the code on the canvas itself.
 */
export function splitCodeLines(html, marked) {
  var parts = String(html || "").split(/(<span[^>]*>|<\/span>|\n)/);
  var lines = [];
  var open = [];
  var line = "";
  function closing() {
    return "</span>".repeat(open.length);
  }
  parts.forEach(function (part) {
    if (part === "\n") {
      lines.push(line + closing());
      line = open.join("");
      return;
    }
    if (part.slice(0, 5) === "<span") open.push(part);
    else if (part === "</span>") open.pop();
    line += part;
  });
  lines.push(line + closing());
  var chosen = marked && marked.length ? marked : null;
  return lines
    .map(function (content, i) {
      var hl = chosen && chosen.indexOf(i + 1) >= 0 ? " weft-code-hl" : "";
      return '<span class="weft-code-line' + hl + '" data-n="' + (i + 1) + '">' + content + (i < lines.length - 1 ? "\n" : "") + "</span>";
    })
    .join("");
}

/** How many digits the biggest line number of this text has (the width of the column of numbers). */
export function lineNumberDigits(code) {
  return String(String(code || "").split("\n").length).length;
}

export function renderCode(root, props, ctx) {
  var box = document.createElement("div");
  var pre = document.createElement("pre");
  pre.className = "weft-code-pre";
  box.appendChild(pre);
  // The highlight (see the instance's highlight()) and the scroll that is under way.
  var marked = [];
  var fadeMs = null;
  var scrolling = 0;

  function reducedMotion() {
    return typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function applyMarks() {
    var lines = pre.querySelectorAll(".weft-code-line");
    for (var i = 0; i < lines.length; i++) lines[i].classList.toggle("weft-code-hl", marked.indexOf(i + 1) >= 0);
    box.classList.toggle("weft-code-dim", marked.length > 0);
  }

  /** Where the highlighted lines are: from the first one's top to the last one's bottom, in the units of the box's scrolled content. */
  function markedSpan() {
    var lines = pre.querySelectorAll(".weft-code-hl");
    if (!lines.length) return null;
    var boxRect = box.getBoundingClientRect();
    // (The slide may be scaled: what the rectangles say is in screen pixels, scrollTop is not.)
    var scale = boxRect.height ? box.clientHeight / boxRect.height : 1;
    var first = lines[0].getBoundingClientRect();
    var last = lines[lines.length - 1].getBoundingClientRect();
    return { top: (first.top - boxRect.top) * scale + box.scrollTop, bottom: (last.bottom - boxRect.top) * scale + box.scrollTop };
  }

  function scrollTo(target, durationMs) {
    var from = box.scrollTop;
    var run = ++scrolling;
    if (reducedMotion() || durationMs <= 0 || typeof requestAnimationFrame === "undefined" || Math.abs(target - from) < 1) {
      box.scrollTop = target;
      return;
    }
    var start = null;
    function step(now) {
      if (run !== scrolling) return;
      if (start === null) start = now;
      var t = Math.min(1, (now - start) / durationMs);
      box.scrollTop = from + (target - from) * (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
      if (t < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  /** Scrolls so that the highlighted lines are in view - only if they are not: all of them in the middle when they fit, else the first one at the top. */
  function scrollToMarks(durationMs) {
    var span = markedSpan();
    if (!span || box.scrollHeight <= box.clientHeight) return;
    var view = box.clientHeight;
    if (span.top >= box.scrollTop && span.bottom <= box.scrollTop + view) return;
    var target = span.bottom - span.top <= view ? span.top - (view - (span.bottom - span.top)) / 2 : span.top - view * 0.1;
    scrollTo(Math.max(0, Math.min(box.scrollHeight - view, target)), durationMs);
  }

  function draw(data) {
    box.className = "weft-code weft-code-theme-" + data.theme + (data.transparentBackground ? " weft-code-transparent" : "") + (data.lineNumbers ? " weft-code-numbered" : "");
    box.setAttribute("style", "font-size:" + Math.round((data.fontSize / 9.6) * 1000) / 1000 + "cqw;" + (fadeMs === null ? "" : "--weft-code-fade:" + fadeMs + "ms;"));
    // (No code, no lines: the hint of an empty block is all that is there.)
    pre.innerHTML = data.html ? splitCodeLines(data.html, marked) : "";
    if (data.lineNumbers) box.style.setProperty("--weft-code-digits", String(lineNumberDigits(pre.textContent)));
    if (marked.length) box.classList.add("weft-code-dim");
    if (!data.html && ctx.mode !== "play" && ctx.text) {
      var hint = document.createElement("span");
      hint.className = "weft-code-empty";
      hint.textContent = ctx.text("enterCode");
      pre.appendChild(hint);
    }
  }

  draw(props);
  root.appendChild(box);
  return {
    update: draw,
    highlight: function (lines, durationMs) {
      var ms = Math.max(0, Number(durationMs) || 0);
      marked = (lines || []).filter(function (n) {
        return Number.isFinite(n) && n >= 1;
      });
      fadeMs = reducedMotion() ? 0 : ms;
      box.style.setProperty("--weft-code-fade", fadeMs + "ms");
      applyMarks();
      scrollToMarks(ms);
    },
    destroy: function () {
      scrolling++;
      if (box.parentNode) box.parentNode.removeChild(box);
    },
  };
}
