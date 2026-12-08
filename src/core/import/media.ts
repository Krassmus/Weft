/** The pictures, videos and sounds of a presentation: what kind they are, how large a picture is, and an SVG around a picture that has to be changed. */

export const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  avif: "image/avif",
};

export const VIDEO_TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", ogv: "video/ogg" };

export const AUDIO_TYPES: Record<string, string> = { mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", aac: "audio/aac" };

export const extensionOf = (path: string) => path.slice(path.lastIndexOf(".") + 1).toLowerCase();

/** The width and height of a picture, as its file says; null: not to be told. */
export function imageSize(bytes: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length < 24) return null;
  if (bytes[0] === 0x89 && text(1, 4) === "PNG") return size(view.getUint32(16), view.getUint32(20));
  if (text(0, 3) === "GIF") return size(view.getUint16(6, true), view.getUint16(8, true));
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    let turned = false;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = bytes[i + 1];
      const length = view.getUint16(i + 2);
      // A camera's picture may be stored lying down, with a note (EXIF) to turn it.
      if (marker === 0xe1 && text(i + 4, i + 8) === "Exif") turned = exifTurned(view, i + 10, i + 2 + length);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const height = view.getUint16(i + 5);
        const width = view.getUint16(i + 7);
        return turned ? size(height, width) : size(width, height);
      }
      i += 2 + length;
    }
    return null;
  }
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP" && bytes.length >= 30) {
    const format = text(12, 16);
    if (format === "VP8 ") return size(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
    if (format === "VP8L") {
      const bits = view.getUint32(21, true);
      return size((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
    }
    if (format === "VP8X") return size(1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16), 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16));
    return null;
  }
  const head = new TextDecoder().decode(bytes.subarray(0, 2000));
  const svg = /<svg\b[^>]*>/.exec(head)?.[0];
  if (!svg) return null;
  const box = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(svg);
  if (box) return size(Number(box[1]), Number(box[2]));
  return size(parseFloat(/\swidth\s*=\s*["']([\d.]+)/.exec(svg)?.[1] ?? ""), parseFloat(/\sheight\s*=\s*["']([\d.]+)/.exec(svg)?.[1] ?? ""));
}

function exifTurned(view: DataView, start: number, end: number): boolean {
  if (start + 8 > view.byteLength) return false;
  const little = view.getUint16(start) === 0x4949;
  const directory = start + view.getUint32(start + 4, little);
  if (directory + 2 > end || directory + 2 > view.byteLength) return false;
  const count = view.getUint16(directory, little);
  for (let i = 0; i < count; i++) {
    const entry = directory + 2 + i * 12;
    if (entry + 12 > view.byteLength) return false;
    if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little) >= 5;
  }
  return false;
}

export function dataUrl(mimeType: string, bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mimeType};base64,${btoa(binary)}`;
}

/** A file of an import, to be put into the module. */
export interface ImportedAsset {
  id: string;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
}
