// An image slider (ImageSliderBlock): pictures laid over each other. The first is the background, each further one lies over it and is cut off at the
// right by a slider of its own (below the picture) - and is stretched, shifted and turned so that its three fixed points lie on those of the background.
// Plain JavaScript without imports: the player inlines it (the `export` stripped), the editor imports it (RenderHost).

/** Where the three fixed points lie in a picture that has not been given any: a triangle in the middle (fractions of the picture's width and height). */
export var DEFAULT_IMAGE_POINTS = [
  { x: 0.25, y: 0.25 },
  { x: 0.75, y: 0.25 },
  { x: 0.5, y: 0.75 },
];

/** The three fixed points of a picture: its own if they are well-formed, else DEFAULT_IMAGE_POINTS. */
export function imageSliderPoints(points) {
  if (!Array.isArray(points) || points.length !== 3) return DEFAULT_IMAGE_POINTS;
  for (var i = 0; i < 3; i++) {
    if (!points[i] || typeof points[i].x !== "number" || typeof points[i].y !== "number" || !isFinite(points[i].x) || !isFinite(points[i].y)) return DEFAULT_IMAGE_POINTS;
  }
  return points;
}

/**
 * The affine map (shift, turn, stretch, shear) that takes the three points `from` onto the three points `to`, as the six numbers of a CSS matrix(a, b, c, d, e, f):
 * x' = a x + c y + e, y' = b x + d y + f. Null where the points `from` lie on one line (there is no such map) - or come too close to that.
 */
export function affineFromPoints(from, to) {
  var x0 = from[0].x, y0 = from[0].y, x1 = from[1].x, y1 = from[1].y, x2 = from[2].x, y2 = from[2].y;
  var det = x0 * (y1 - y2) - y0 * (x1 - x2) + (x1 * y2 - x2 * y1);
  // (Twice the area of the triangle: a sliver is no triangle.)
  var scale = Math.max(Math.abs(x0) + Math.abs(x1) + Math.abs(x2), Math.abs(y0) + Math.abs(y1) + Math.abs(y2), 1e-9);
  if (!isFinite(det) || Math.abs(det) < 1e-9 * scale * scale) return null;
  function solve(r0, r1, r2) {
    return [
      (r0 * (y1 - y2) - y0 * (r1 - r2) + (r1 * y2 - r2 * y1)) / det,
      (x0 * (r1 - r2) - r0 * (x1 - x2) + (x1 * r2 - x2 * r1)) / det,
      (x0 * (y1 * r2 - y2 * r1) - y0 * (x1 * r2 - x2 * r1) + r0 * (x1 * y2 - x2 * y1)) / det,
    ];
  }
  var row1 = solve(to[0].x, to[1].x, to[2].x);
  var row2 = solve(to[0].y, to[1].y, to[2].y);
  return [row1[0], row2[0], row1[1], row2[1], row1[2], row2[2]];
}

/** The CSS matrix() of a picture of the size `width` by `height` (px) that takes its fixed points `own` onto the points `reference` of the background (the same size). Null: none (the points lie on a line). */
export function imageSliderTransform(own, reference, width, height) {
  var scaled = function (points) {
    return imageSliderPoints(points).map(function (p) {
      return { x: p.x * width, y: p.y * height };
    });
  };
  var m = affineFromPoints(scaled(own), scaled(reference));
  return m ? "matrix(" + m.join(",") + ")" : null;
}

export function renderImageSlider(root, props, ctx) {
  var values = {};
  var observer = null;
  var current = props;
  var layers = [];
  var frame = null;
  var bgImage = null;

  function clamp(v) {
    return Math.max(0, Math.min(1, v));
  }

  function valueOf(item) {
    if (values[item.id] === undefined) values[item.id] = ctx.mode === "thumbnail" || ctx.mode === "print" ? 0.5 : 0;
    return values[item.id];
  }

  function el(tag, cls) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    return node;
  }

  /** The matrices depend on the size of the frame: put again whenever it changes. */
  function fit() {
    if (!frame) return;
    var w = frame.clientWidth;
    var h = frame.clientHeight;
    if (!w || !h) return;
    // (The sliders are as wide as the picture: where a slider is, is where the edge is.)
    if (frame.parentNode && frame.parentNode.parentNode) frame.parentNode.parentNode.style.setProperty("--imgslider-w", w + "px");
    var items = shown();
    layers.forEach(function (layer, k) {
      var item = items[k + 1];
      var transform = imageSliderTransform(item.points, items[0].points, w, h);
      layer.image.style.width = w + "px";
      layer.image.style.height = h + "px";
      layer.image.style.transform = transform || "none";
    });
  }

  function shown() {
    return (current.items || []).filter(function (item) {
      return item.src;
    });
  }

  function paint(item, k) {
    var v = valueOf(item);
    var layer = layers[k];
    layer.clip.style.setProperty("clip-path", "inset(0 " + (1 - v) * 100 + "% 0 0)");
    layer.edge.style.left = v * 100 + "%";
    layer.edge.style.display = v > 0.001 && v < 0.999 ? "block" : "none";
    layer.handle.style.left = v * 100 + "%";
    layer.handle.setAttribute("aria-valuenow", String(Math.round(v * 100)));
    layer.fill.style.width = v * 100 + "%";
  }

  function build() {
    root.replaceChildren();
    layers = [];
    frame = null;
    bgImage = null;
    if (observer) observer.disconnect();
    var items = shown();
    var box = el("div", "weft-imgslider");
    root.appendChild(box);
    if (items.length === 0) return;

    var stage = el("div", "weft-imgslider-stage");
    frame = el("div", "weft-imgslider-frame");
    stage.appendChild(frame);
    box.appendChild(stage);

    bgImage = el("img", "weft-imgslider-image");
    bgImage.alt = items[0].label || "";
    bgImage.draggable = false;
    bgImage.src = items[0].src;
    var setRatio = function () {
      if (bgImage.naturalWidth && bgImage.naturalHeight) {
        frame.style.setProperty("--ratio", String(bgImage.naturalWidth / bgImage.naturalHeight));
        fit();
      }
    };
    bgImage.addEventListener("load", setRatio);
    frame.appendChild(bgImage);
    if (bgImage.complete) setRatio();

    var rows = el("div", "weft-imgslider-rows");
    items.slice(1).forEach(function (item, i) {
      var k = i;
      var clip = el("div", "weft-imgslider-clip");
      var image = el("img", "weft-imgslider-overlay");
      image.alt = item.label || "";
      image.draggable = false;
      image.src = item.src;
      clip.appendChild(image);
      frame.appendChild(clip);
      var edge = el("div", "weft-imgslider-edge");
      frame.appendChild(edge);

      var row = el("div", "weft-imgslider-row");
      var label = el("span", "weft-imgslider-label");
      label.textContent = item.label || "";
      var track = el("div", "weft-imgslider-track");
      var fill = el("div", "weft-imgslider-fill");
      var handle = el("div", "weft-imgslider-handle");
      handle.setAttribute("role", "slider");
      handle.setAttribute("aria-valuemin", "0");
      handle.setAttribute("aria-valuemax", "100");
      handle.setAttribute("aria-label", item.label || (ctx.picture ? ctx.picture(k + 2, items.length) : ""));
      handle.tabIndex = ctx.mode === "thumbnail" || ctx.mode === "print" ? -1 : 0;
      track.appendChild(fill);
      track.appendChild(handle);
      if (item.label) row.appendChild(label);
      row.appendChild(track);
      rows.appendChild(row);
      layers.push({ clip: clip, image: image, edge: edge, handle: handle, fill: fill });

      if (ctx.mode === "thumbnail" || ctx.mode === "print") return;
      var set = function (v) {
        values[item.id] = clamp(v);
        paint(item, k);
      };
      var fromPointer = function (e) {
        var rect = track.getBoundingClientRect();
        if (rect.width > 0) set((e.clientX - rect.left) / rect.width);
      };
      track.addEventListener("pointerdown", function (e) {
        // (The slider is the learner's, not the editor's: a press must not pick up the block it is in.)
        e.stopPropagation();
        e.preventDefault();
        fromPointer(e);
        handle.focus({ preventScroll: true });
        // (The pointer is followed on the whole page: a drag goes on where it leaves the slider.)
        var move = function (ev) {
          fromPointer(ev);
        };
        var up = function () {
          // A drag is never a click: where the pointer is let go outside the slider the browser still sends a click (to what both ends of the press have in common,
          // the slide) - which the player would take for "Weiter". The click that follows is swallowed.
          var swallow = function (ev) {
            ev.stopPropagation();
            ev.preventDefault();
          };
          document.addEventListener("click", swallow, true);
          setTimeout(function () {
            document.removeEventListener("click", swallow, true);
          }, 60);
          document.removeEventListener("pointermove", move);
          document.removeEventListener("pointerup", up);
          document.removeEventListener("pointercancel", up);
        };
        document.addEventListener("pointermove", move);
        document.addEventListener("pointerup", up);
        document.addEventListener("pointercancel", up);
      });
      handle.addEventListener("keydown", function (e) {
        var step = e.shiftKey ? 0.25 : 0.05;
        var v = valueOf(item);
        if (e.key === "ArrowRight" || e.key === "ArrowUp") v += step;
        else if (e.key === "ArrowLeft" || e.key === "ArrowDown") v -= step;
        else if (e.key === "Home") v = 0;
        else if (e.key === "End") v = 1;
        else return;
        e.preventDefault();
        // (An arrow key is the slider's: it must not also go on to the next slide.)
        e.stopPropagation();
        set(v);
      });
    });
    box.appendChild(rows);
    if (items[0].label) {
      var chip = el("span", "weft-imgslider-chip");
      chip.textContent = items[0].label;
      frame.appendChild(chip);
    }
    items.slice(1).forEach(function (item, k) {
      paint(item, k);
    });
    fit();
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(fit);
      observer.observe(frame);
    }
  }

  build();
  return {
    update: function (next) {
      current = next;
      build();
    },
    destroy: function () {
      if (observer) observer.disconnect();
      observer = null;
    },
  };
}
