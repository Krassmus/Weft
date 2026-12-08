import { useEffect, useState } from "react";
import { qrCodeSvg } from "../../../core/blocks/iframe/qrCode";
import { renderIframe } from "../../../core/blocks/iframe/render.js";
import type { IframeRenderContext, IframeRenderProps } from "../../../core/blocks/iframe/render.js";
import { aspectRatioNumeric } from "../../../core/aspectRatio";
import { useDocumentStore } from "../../../core/document/store";
import { playerStringsFor } from "../../../core/i18n/playerStrings";
import { tr } from "../../../core/i18n/tr";
import type { IframeBlock } from "../../../core/types";
import globeIconSvg from "../../../assets/icons/globe.svg?raw";
import { RenderHost } from "./RenderHost";

/** The codes made so far, by address: a thumbnail that is drawn again has its code at once. */
const codes = new Map<string, string>();

/** The code of `url` (null: none, or not made yet - a code is made by a library, in a moment). */
function useQrSvg(url: string | null): string | null {
  const [made, setMade] = useState<{ url: string; svg: string } | null>(null);
  useEffect(() => {
    if (!url || codes.has(url)) return;
    let cancelled = false;
    qrCodeSvg(url)
      .then((svg) => {
        codes.set(url, svg);
        if (!cancelled) setMade({ url, svg });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [url]);
  if (!url) return null;
  return codes.get(url) ?? (made?.url === url ? made.svg : null);
}

/**
 * An embedded page as it is drawn in the editor - the canvas, the thumbnails and the PDF: by the function the player draws it with (blocks/iframe/
 * render.js), told where it is drawn. With a QR code they all show what the player shows. Without one the page is live on the canvas (so that the
 * author sees it; nothing in it can be used), a blurred web page with a globe in a thumbnail and a card with the address in the PDF.
 */
export function IframeView({ block, lang, mode, qrSvg }: { block: IframeBlock; lang: string | null; mode: IframeRenderContext["mode"]; qrSvg?: string }) {
  const aspectRatio = useDocumentStore((s) => s.doc.content.aspectRatio);
  // (The PDF makes its codes before it draws: it cannot wait for one.)
  const ownQr = useQrSvg(mode !== "print" && block.qrCode && block.url ? block.url : null);

  const strings = playerStringsFor(lang) as unknown as Record<string, string>;
  const props: IframeRenderProps = {
    id: block.id,
    url: block.url,
    sandbox: block.sandbox,
    allow: block.allow,
    qrCode: block.qrCode,
    presentationUrl: block.presentationUrl,
    forcedViewportWidth: block.forcedViewportWidth,
    heightOverWidth: (1 / aspectRatioNumeric(aspectRatio)) * (block.position.height / block.position.width),
    qrSvg: mode === "print" ? (qrSvg ?? null) : ownQr,
  };
  const ctx: IframeRenderContext = {
    mode,
    text: (key) => (key === "noAddress" ? tr("ui.no_address") : (strings[key] ?? "")),
    icons: { globe: globeIconSvg },
  };
  return <RenderHost render={renderIframe} props={props} ctx={ctx} />;
}
