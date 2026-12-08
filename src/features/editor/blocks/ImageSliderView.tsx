import { renderImageSlider } from "../../../core/blocks/imageslider/render.js";
import type { ImageSliderRenderContext, ImageSliderRenderProps } from "../../../core/blocks/imageslider/render.js";
import { useAssetStore } from "../../../core/assets/assetStore";
import { itemWording } from "../../../core/document/translations";
import { playerStringsFor } from "../../../core/i18n/playerStrings";
import type { ImageSliderBlock } from "../../../core/types";
import { RenderHost } from "./RenderHost";

/** What an image slider says in the editor: its pictures (those that have a file), each with its caption in the language shown and its fixed points. */
export function imageSliderProps(block: ImageSliderBlock, getObjectUrl: (id: string) => string | undefined, lang: string | null, defaultLang: string | null): ImageSliderRenderProps {
  return {
    items: block.items
      .filter((item) => item.assetId)
      .map((item) => ({
        id: item.id,
        src: getObjectUrl(item.assetId as string) ?? "",
        label: itemWording(block, "items", item.id, lang, defaultLang),
        points: item.points,
      })),
    perspective: block.perspective === true,
  };
}

/**
 * An image slider as it is drawn in the editor - the canvas, the thumbnails and the PDF: by the function the player draws it with (blocks/imageslider/
 * render.js). Where it is `interactive` (selected on the canvas) its sliders can be moved, to see it the way the learner will.
 */
export function ImageSliderView({
  block,
  lang,
  defaultLang,
  mode,
  interactive,
}: {
  block: ImageSliderBlock;
  lang: string | null;
  defaultLang: string | null;
  mode: ImageSliderRenderContext["mode"];
  interactive?: boolean;
}) {
  const getObjectUrl = useAssetStore((s) => s.getObjectUrl);
  const strings = playerStringsFor(lang) as unknown as Record<string, string>;
  const props = imageSliderProps(block, getObjectUrl, lang, defaultLang);
  const ctx: ImageSliderRenderContext = { mode, picture: (n, total) => (strings.galleryPicture ?? "").replace("{n}", String(n)).replace("{total}", String(total)) };
  return <RenderHost render={renderImageSlider} props={props} ctx={ctx} interactive={interactive} />;
}
