import { createId } from "../../id";
import type { ImageSliderBlock } from "../../types";
import type { BlockDescriptor, BlockProblem } from "../types";
import { affineFromPoints, homographyFromPoints, imageSliderPoints } from "./render.js";

const clip = (text: string, max: number) => {
  const plain = text.replace(/\s+/g, " ").trim();
  return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
};

/**
 * The image slider: pictures laid over each other (see ImageSliderBlock). Its one field is a list - each picture is an item with its file, a caption
 * (the label of its slider; it has its own wording in each language) and, kept in the item but not a field of the panel, its fixed points (three, or four with `perspective`) - which
 * are set in a window of their own (editor: panels/ImageSliderEditor.tsx). How it looks and works is in the shared blocks/imageslider/render.js.
 */
export const imageSliderBlock: BlockDescriptor<ImageSliderBlock> = {
  kind: "imageslider",
  version: 1,
  cliName: "Bild-Slider",
  schemaDefinition: "ImageSliderBlock",
  description:
    "Bild-Slider: zwei oder mehr Bilder (items, jedes mit optionaler Beschriftung `caption`) liegen übereinander. Das erste ist der Hintergrund; jedes weitere ist rechts abgeschnitten, und unter dem Bild gibt es für jedes einen Schieberegler (von links nach rechts), der die Kante verschiebt. Jedes Bild hat drei Fixpunkte (`points`, je `{x, y}` als Bruchteil von Breite und Höhe des Bildes, 0 bis 1): die weiteren Bilder werden so verschoben, gedreht und gestreckt, dass ihre Fixpunkte auf denen des ersten Bildes liegen (z. B. Luftbilder von verschiedenen Standorten). Mit `perspective: true` hat jedes Bild vier Fixpunkte und wird auch perspektivisch entzerrt (für schräg aufgenommene Bilder). Nur auf Folien.",
  placement: { pageOnly: true, box: { x: 15, y: 10, width: 70, height: 80 } },
  fields: {
    items: {
      type: "list",
      item: {
        assetId: { type: "asset", kind: "image" },
        caption: { type: "text", translatable: true, shown: true, variables: true, ui: { label: "ui.imageslider_caption" } },
      },
      newItem: (asset) => ({ id: createId(), assetId: asset, caption: "" }),
      history: { add: "Bild zum Bild-Slider hinzufügen", addMany: "Bilder zum Bild-Slider hinzufügen", change: "Bild des Bild-Sliders wählen" },
      cliRole: (number) => `Bild ${number} (Beschriftung)`,
      ui: {
        empty: "ui.imageslider_empty",
        textLabel: "ui.imageslider_caption",
        add: "ui.gallery_add_pictures",
        change: "ui.gallery_change_picture",
        choose: "ui.gallery_choose_picture",
        moveUp: "ui.gallery_move_up",
        moveDown: "ui.gallery_move_down",
        remove: "ui.gallery_remove_picture",
      },
    },
  },
  // No pictures yet: they are chosen in the panel (or by a drop of files on the block).
  defaults: () => ({ kind: "imageslider", items: [] }),
  panel: {
    sections: [
      { title: "ui.imageslider", hint: "ui.imageslider_hint", language: true, fields: [] },
      { title: "ui.imageslider_pictures", fields: ["items"] },
    ],
  },
  summary: (block) => `${block.items.length} Bilder: ${block.items.map((item) => `[${clip(item.caption, 20) || "ohne Beschriftung"}]`).join(", ")}`,
  validate: (block, module) => {
    const items = block.items ?? [];
    const problems: BlockProblem[] = [];
    if (items.length < 2) problems.push({ level: "warning", code: "imageslider-few", message: "Der Bild-Slider braucht mindestens zwei Bilder (das erste ist der Hintergrund)." });
    for (const item of items) {
      if (!item.assetId) problems.push({ level: "warning", code: "imageslider-no-image", message: "Ein Bild des Bild-Sliders hat noch keine Datei." });
      else if (!module.assets.some((a) => a.id === item.assetId))
        problems.push({ level: "error", code: "asset-missing", message: `Ein Bild des Bild-Sliders verweist auf die Datei ${item.assetId}, die nicht in der Liste der Dateien steht.` });
    }
    // The fixed points of each picture must not lie on one line (three of them): nothing can be laid over the background by such points.
    const count = block.perspective ? 4 : 3;
    items.forEach((item, index) => {
      if (!item.points) return;
      const points = imageSliderPoints(item.points, count);
      if (count === 4 ? !homographyFromPoints(points, points) : !affineFromPoints(points, points))
        problems.push({ level: "warning", code: "imageslider-points-line", message: `Drei Fixpunkte von Bild ${index + 1} liegen auf einer Linie - das Bild kann damit nicht ausgerichtet werden.` });
    });
    return problems;
  },
};
