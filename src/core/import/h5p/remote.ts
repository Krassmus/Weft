import { VIDEO_TYPES, extensionOf } from "../media";
import { list, obj, openPackage, str } from "./package";

/**
 * Videos that an H5P file does not carry but only names by their address. A video with time marks has to be a file of the module, so the app and the command
 * line tool can fetch it before the import (importH5p takes what they got in `downloads`). The address comes from a file that may come from anywhere: only
 * web addresses outside the own network are asked, only what really is a video is taken, and not without end.
 */

/** One video the file names: the addresses it can be had from (usually the same film as MP4 and WebM), the best one first. */
export interface RemoteVideo {
  urls: string[];
  host: string;
}

export const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

/** Whether the address may be asked at all: http(s), and not a machine of the own network. */
export function isPublicAddress(address: string): boolean {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host === "localhost" || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host)) return false;
  if (host.includes(":")) return !/^(::1?$|::ffff:|f[cd]|fe[89ab])/.test(host);
  if (!host.includes(".")) return false;
  const parts = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (!parts) return true;
  const [a, b] = [Number(parts[1]), Number(parts[2])];
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168));
}

/** Platforms that only play in their own player: nothing to fetch there. */
const PLATFORMS = /(youtube(-nocookie)?\.com|youtu\.be|vimeo\.com|panopto)/i;

function videoUrls(files: unknown[]): string[] {
  const found = files
    .map(obj)
    .map((file) => ({ url: str(file.path).replace(/^\/\//, "https://"), mime: str(file.mime).toLowerCase() }))
    .filter(({ url }) => /^https?:\/\//i.test(url) && !PLATFORMS.test(url) && isPublicAddress(url))
    .filter(({ url, mime }) => (mime ? /^video\/(mp4|webm|ogg|quicktime)$/.test(mime) : VIDEO_TYPES[extensionOf(url.replace(/[?#].*$/, ""))] !== undefined));
  // (MP4 plays everywhere, WebM does not.)
  const rank = ({ url, mime }: { url: string; mime: string }) => (mime === "video/mp4" || /\.(mp4|m4v)([?#]|$)/i.test(url) ? 0 : 1);
  return [...new Set(found.sort((a, b) => rank(a) - rank(b)).map((f) => f.url))];
}

/** The videos of the file that lie elsewhere and could be fetched. */
export function remoteVideos(bytes: Uint8Array): RemoteVideo[] {
  const out = new Map<string, RemoteVideo>();
  const walk = (value: unknown, depth: number): void => {
    if (depth > 24 || !value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      const urls = videoUrls(value);
      // (A video that also lies in the package needs no fetching.)
      const inside = list(value).some((file) => /^video\//.test(str(obj(file).mime)) && str(obj(file).path) && !/^(https?:)?\/\//i.test(str(obj(file).path)));
      if (urls.length > 0 && !inside) out.set(urls[0], { urls, host: new URL(urls[0]).host });
    }
    for (const child of Object.values(value)) walk(child, depth + 1);
  };
  walk(openPackage(bytes).main.params, 0);
  return [...out.values()];
}

/** Whether the first bytes are those of a video (MP4 and QuickTime, WebM, Ogg) - a web page that says "not found" is none. */
function looksLikeVideo(bytes: Uint8Array): boolean {
  const text = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  return ["ftyp", "moov", "mdat", "wide"].includes(text(4, 8)) || text(0, 4) === "OggS" || (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3);
}

async function fetchOne(url: string, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  // (Where a redirect led is an address like any other.)
  if (response.url && !isPublicAddress(response.url)) throw new Error("not a public address");
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  if (Number(response.headers.get("content-length") ?? 0) > maxBytes) throw new Error("too large");
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("too large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  if (!looksLikeVideo(bytes)) throw new Error("not a video");
  return bytes;
}

export interface Downloaded {
  /** The bytes by address, for importH5p. */
  downloads: Map<string, Uint8Array>;
  got: { url: string; size: number }[];
  /** What could not be had, with why. */
  failed: { url: string; reason: string }[];
}

/** Fetches every video (the first address of each that answers). Never throws: what fails stays embedded from where it is. */
export async function fetchVideos(videos: RemoteVideo[], options: { maxBytes?: number; timeoutMs?: number } = {}): Promise<Downloaded> {
  const result: Downloaded = { downloads: new Map(), got: [], failed: [] };
  for (const video of videos) {
    let reason = "";
    for (const url of video.urls) {
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), options.timeoutMs ?? 10 * 60 * 1000);
      try {
        const bytes = await fetchOne(url, options.maxBytes ?? MAX_VIDEO_BYTES, abort.signal);
        result.downloads.set(url, bytes);
        result.got.push({ url, size: bytes.length });
        reason = "";
        break;
      } catch (error) {
        reason = (error as Error).message;
      } finally {
        clearTimeout(timer);
      }
    }
    if (reason) result.failed.push({ url: video.urls[0], reason });
  }
  return result;
}
