import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { affineFromPoints, homographyFromPoints, imageSliderPoints } from "../../../core/blocks/imageslider/render.js";
import { useAssetStore } from "../../../core/assets/assetStore";
import { itemWording } from "../../../core/document/translations";
import { tr } from "../../../core/i18n/tr";
import type { ImagePoint, ImageSliderBlock, ImageSliderItem } from "../../../core/types";
import { ImageSliderView } from "../blocks/ImageSliderView";
import { Collapsible } from "../Collapsible";
import { useBackdropClose } from "../useBackdropClose";
import { useDialogA11y } from "../useDialogA11y";
import { useEditingLanguage } from "../useEditingLanguage";

/** The fixed points of a picture as they are used (three, or four with a correction of the perspective): its own, else the default ones. */
function pointsOf(item: ImageSliderItem, count: number): ImagePoint[] {
  return imageSliderPoints(item.points, count);
}

/** Sidebar section of an image slider: the fixed points that lay the pictures over the first one, set in a window of their own. */
export function ImageSliderEditor({ block, onUpdate }: { block: ImageSliderBlock; onUpdate: (patch: Partial<ImageSliderBlock>) => void }) {
  const [open, setOpen] = useState(false);
  const shown = block.items.filter((item) => item.assetId);
  return (
    <>
      <Collapsible title={tr("ui.imageslider_points")}>
        <p className="weft-hint">{tr("ui.imageslider_points_hint")}</p>
        <label className="weft-field weft-field-inline">
          <input type="checkbox" checked={block.perspective === true} onChange={(e) => onUpdate({ perspective: e.target.checked ? true : undefined })} />
          <span>{tr("ui.imageslider_perspective")}</span>
        </label>
        {block.perspective && <p className="weft-hint">{tr("ui.imageslider_perspective_hint")}</p>}
        <button type="button" className="weft-ghost-button weft-full-width" disabled={shown.length < 2} onClick={() => setOpen(true)}>
          {tr("ui.imageslider_points_open")}
        </button>
        {shown.length < 2 && <p className="weft-hint">{tr("ui.imageslider_points_need")}</p>}
      </Collapsible>
      {open && shown.length >= 2 && <PointsDialog block={block} onUpdate={onUpdate} onClose={() => setOpen(false)} />}
    </>
  );
}

/** A picture with its numbered points on it, to be dragged (or moved with the arrow keys). `onDrag` says where one is while it is dragged, `onCommit` that it was let go. */
function PointPicker({ src, points, onDrag, onCommit }: { src: string | undefined; points: ImagePoint[]; onDrag: (index: number, point: ImagePoint) => void; onCommit: () => void }) {
  const holder = useRef<HTMLDivElement>(null);
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return (
    <div ref={holder} className="weft-imgpoints-pane">
      {src && <img src={src} alt="" draggable={false} />}
      {points.map((point, i) => (
        <button
          key={i}
          type="button"
          className={`weft-imgpoints-marker is-${i + 1}`}
          style={{ left: `${point.x * 100}%`, top: `${point.y * 100}%` }}
          aria-label={tr("ui.imageslider_point_n").replace("{n}", String(i + 1))}
          onPointerDown={(e) => {
            e.preventDefault();
            e.currentTarget.focus();
            // (The pointer is followed on the whole page: a drag goes on where it leaves the marker.)
            const move = (ev: PointerEvent) => {
              const rect = holder.current?.getBoundingClientRect();
              if (rect && rect.width > 0 && rect.height > 0) onDrag(i, { x: clamp((ev.clientX - rect.left) / rect.width), y: clamp((ev.clientY - rect.top) / rect.height) });
            };
            const up = () => {
              document.removeEventListener("pointermove", move);
              document.removeEventListener("pointerup", up);
              document.removeEventListener("pointercancel", up);
              onCommit();
            };
            document.addEventListener("pointermove", move);
            document.addEventListener("pointerup", up);
            document.addEventListener("pointercancel", up);
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.05 : 0.005;
            const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
            const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
            if (!dx && !dy) return;
            e.preventDefault();
            e.stopPropagation();
            onDrag(i, { x: clamp(point.x + dx), y: clamp(point.y + dy) });
            onCommit();
          }}
        >
          {i + 1}
        </button>
      ))}
    </div>
  );
}

/**
 * The window in which the fixed points are set: the background (the first picture) on the left, the picture that is laid over it on the right - each with its
 * points, to be put on the same places - and under them the two laid over each other as the learner will see them (with the slider to move).
 * What is dragged is kept here until it is let go, so that a drag is one step of the history.
 */
function PointsDialog({ block, onUpdate, onClose }: { block: ImageSliderBlock; onUpdate: (patch: Partial<ImageSliderBlock>) => void; onClose: () => void }) {
  const backdropClose = useBackdropClose(onClose);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(dialogRef);
  const getObjectUrl = useAssetStore((s) => s.getObjectUrl);
  const { lang, defaultLang } = useEditingLanguage();
  const shown = block.items.filter((item) => item.assetId);
  const [selectedId, setSelectedId] = useState(shown[1]?.id ?? "");
  const [draft, setDraft] = useState<Record<string, ImagePoint[]>>({});

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const background = shown[0];
  const selected = shown.find((item) => item.id === selectedId && item.id !== background.id) ?? shown[1];
  const label = (item: ImageSliderItem, index: number) => itemWording(block, "items", item.id, lang, defaultLang).trim() || tr("ui.imageslider_picture_n").replace("{n}", String(index + 1));
  // (The handlers of a drag live on while it goes on: they read what is dragged from refs, not from the render they were made in.)
  const draftRef = useRef(draft);
  const blockRef = useRef(block);
  blockRef.current = block;
  const count = block.perspective ? 4 : 3;
  // (Points that are dragged are complete; the others are those of the picture, completed.)
  const current = (item: ImageSliderItem): ImagePoint[] => draft[item.id] ?? pointsOf(item, count);

  const drag = (item: ImageSliderItem) => (index: number, point: ImagePoint) => {
    const next = [...(draftRef.current[item.id] ?? pointsOf(blockRef.current.items.find((i) => i.id === item.id) ?? item, count))];
    next[index] = point;
    draftRef.current = { ...draftRef.current, [item.id]: next };
    setDraft(draftRef.current);
  };
  const commit = (item: ImageSliderItem) => {
    const points = draftRef.current[item.id];
    if (!points) return;
    const { [item.id]: _done, ...rest } = draftRef.current;
    draftRef.current = rest;
    setDraft(rest);
    onUpdate({ items: blockRef.current.items.map((i) => (i.id === item.id ? { ...i, points } : i)) });
  };
  const reset = () => {
    draftRef.current = {};
    setDraft({});
    onUpdate({ items: block.items.map((i) => (i.id === background.id || i.id === selected.id ? { ...i, points: undefined } : i)) });
  };

  const degenerate = (points: ImagePoint[]) => (count === 4 ? homographyFromPoints(points, points) : affineFromPoints(points, points)) === null;
  // (The preview shows the two pictures with the points as they are dragged.)
  const preview: ImageSliderBlock = {
    ...block,
    items: [
      { ...background, points: current(background) },
      { ...selected, points: current(selected) },
    ],
  };

  return createPortal(
    <div className="weft-modal-backdrop" {...backdropClose}>
      <div ref={dialogRef} className="weft-modal weft-imgpoints-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="weft-modal-header">
          <h3>{tr("ui.imageslider_points_title")}</h3>
          <button type="button" className="weft-icon-button" title={tr("ui.close")} aria-label={tr("ui.close")} onClick={onClose}>
            ×
          </button>
        </div>
        <p className="weft-hint">{tr("ui.imageslider_points_dialog_hint")}</p>
        {shown.length > 2 && (
          <label className="weft-field weft-field-inline">
            <span>{tr("ui.imageslider_points_picture")}</span>
            <select value={selected.id} onChange={(e) => setSelectedId(e.target.value)}>
              {shown.slice(1).map((item, i) => (
                <option key={item.id} value={item.id}>
                  {label(item, i + 1)}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="weft-imgpoints-panes">
          <div>
            <div className="weft-imgpoints-caption">{tr("ui.imageslider_points_background")}: {label(background, 0)}</div>
            <PointPicker src={background.assetId ? getObjectUrl(background.assetId) : undefined} points={current(background)} onDrag={drag(background)} onCommit={() => commit(background)} />
          </div>
          <div>
            <div className="weft-imgpoints-caption">{label(selected, shown.indexOf(selected))}</div>
            <PointPicker src={selected.assetId ? getObjectUrl(selected.assetId) : undefined} points={current(selected)} onDrag={drag(selected)} onCommit={() => commit(selected)} />
          </div>
        </div>
        {(degenerate(current(background)) || degenerate(current(selected))) && <p className="weft-hint is-warning">{tr("ui.imageslider_points_line")}</p>}
        <div className="weft-imgpoints-caption">{tr("ui.imageslider_points_preview")}</div>
        <div className="weft-imgpoints-preview">
          <ImageSliderView block={preview} lang={lang} defaultLang={defaultLang} mode="edit" interactive />
        </div>
        <div className="weft-imgpoints-actions">
          <button type="button" className="weft-ghost-button" onClick={reset}>
            {tr("ui.imageslider_points_reset")}
          </button>
          <button type="button" className="weft-primary-button" onClick={onClose}>
            {tr("ui.done")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
