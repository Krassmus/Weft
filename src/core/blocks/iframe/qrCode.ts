import QRCode from "qrcode";

/**
 * The QR code of an address as an SVG, with the same quiet zone wherever it is drawn (the player, the editor, the thumbnails, the PDF).
 * Fails for an address that is too long for a code.
 */
export const qrCodeSvg = (url: string): Promise<string> => QRCode.toString(url, { type: "svg", margin: 1 });
