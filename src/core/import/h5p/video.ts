import { createId } from "../../id";
import { SHOWN_BY_TIME_MARK_EFFECT, blockEffectNodeId, videoResumeNodeId, videoStopNodeId } from "../../document/pageTimeline";
import type { VideoBlock, VideoStopPoint } from "../../types";
import { atoms, realTitle, videoAtom, videoSource, onlyTable } from "./atoms";
import type { Atom } from "./atoms";
import { box, round } from "./builder";
import type { Builder, Draft } from "./builder";
import { flow } from "./flow";
import { escapeHtml, plain, richHtml } from "./html";
import { list, nodeOf, num, obj, str, typeName } from "./package";
import type { H5pNode, Params } from "./package";

/**
 * An interactive video: the video fills the slide, every interaction is a time mark of it. What is only to be seen appears and goes by itself (or stays
 * while the video is stopped); what is to be clicked or solved stops the video and goes when the learner plays on - a task stands on a panel over it.
 * (H5P stops its video when such a button is clicked; a time mark can only stop when it is reached, and a button that went again a few seconds later,
 * its window with it, could not be read.)
 */

const STATIC = new Set(["Text", "AdvancedText", "Table", "Image", "Link", "Nil", "IVHotspot", "GoToQuestion"]);

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

class Marks {
  private marks: VideoStopPoint[] = [];

  /** The mark at (about) this time. */
  at(time: number, stops: boolean): VideoStopPoint {
    let mark = this.marks.find((m) => Math.abs(m.timeSeconds - time) < 0.25);
    if (!mark) {
      mark = { id: createId(), timeSeconds: round(time, 2), stopsVideo: stops };
      this.marks.push(mark);
    }
    if (stops) mark.stopsVideo = true;
    return mark;
  }

  /** A time at or after this one at which the video does not stop yet: two tasks cannot stand on top of each other. */
  free(time: number): number {
    let at = time;
    while (this.marks.some((m) => m.stopsVideo && Math.abs(m.timeSeconds - at) < 0.25)) at += 0.5;
    return at;
  }

  sorted(): VideoStopPoint[] {
    return [...this.marks].sort((a, c) => a.timeSeconds - c.timeSeconds);
  }
}

/** Makes the blocks appear at the mark; they go when the video plays on (a mark that stops) or at `until`. */
function showAt(page: Draft, videoId: string, ids: string[], mark: VideoStopPoint | null, until: VideoStopPoint | null): void {
  for (const id of ids) {
    const block = page.block(id)!;
    if (mark) {
      block.entranceEffect = { ...SHOWN_BY_TIME_MARK_EFFECT };
      page.trigger(videoStopNodeId(videoId, mark.id), blockEffectNodeId(id, "entrance"));
    }
    const from = mark?.stopsVideo ? videoResumeNodeId(videoId, mark.id) : until ? videoStopNodeId(videoId, until.id) : null;
    if (from) {
      block.exitEffect = { ...SHOWN_BY_TIME_MARK_EFFECT };
      page.trigger(from, blockEffectNodeId(id, "exit"));
    }
  }
}

/** Something the learner clicks to see more. */
const isButton = (node: H5pNode, entry: Params) => str(entry.displayType) === "button" && !["Nil", "Link", "IVHotspot", "GoToQuestion"].includes(typeName(node.library));

/** What an interaction that is only to be seen puts on the slide. */
function shown(b: Builder, page: Draft, node: H5pNode, entry: Params): string[] {
  const type = typeName(node.library);
  const x = Math.min(92, num(entry.x));
  const y = Math.min(88, num(entry.y));
  const label = plain(str(entry.label));
  const before = page.blocks.length;
  if (type === "IVHotspot" || type === "GoToQuestion") {
    b.issue("video-jumps");
    return [];
  }
  const text = type === "Nil" ? escapeHtml(label) : str(node.params.text);
  const asset = type === "Image" ? b.asset(node.params.file, "image") : null;
  if (type === "Link") {
    const widget = obj(node.params.linkWidget);
    const address = str(widget.url);
    const url = /^[a-z]+:/i.test(address) ? address : `${str(widget.protocol) === "other" ? "" : str(widget.protocol)}${address}`;
    if (address && /^(https?:|mailto:|tel:)/i.test(url)) page.add({ kind: "link", position: box(x, y, 30, 8), url, text: plain(str(node.params.title)) || label || url });
  } else if (isButton(node, entry)) {
    const body = plain(text, "• ") || plain(str(node.params.alt));
    // (H5P writes what the button is for beside it: so does the revealer.)
    const heading = label.replace(/\s+/g, " ").trim();
    page.add({
      kind: "revealer",
      position: box(x, y, 4, b.vertical(4)),
      icon: "info",
      color: "#1a73d9",
      title: heading || body.split("\n")[0]?.slice(0, 60) || "…",
      body: body === heading ? "" : body,
      imageAssetId: asset?.id ?? null,
      imageAlt: plain(str(node.params.alt)),
      button: null,
      windowStyle: "light",
      showTitle: !!heading,
    });
  } else if (asset) {
    // (Sizes are in em of a text of 16px on a video 640 wide.)
    const width = Math.min(100 - x, num(entry.width, 10) * 2.5);
    b.image(page, box(x, y, width, Math.min(100 - y, b.vertical(num(entry.height, 10) * 2.5))), asset, plain(str(node.params.alt)), "top");
  } else if (type === "Table" && onlyTable(text, 1.6)) {
    // (On a video a table needs something light behind it.)
    const width = Math.min(100 - x, Math.max(30, num(entry.width, 10) * 2.5));
    const height = Math.min(100 - y, Math.max(14, b.vertical(num(entry.height, 10) * 2.5)));
    b.rectangle(page, box(x, y, width, height), "#ffffff", 0.92, 1);
    page.add({ ...onlyTable(text, 1.6)!, position: box(x + 0.6, y + 0.6, width - 1.2, height - 1.2) });
  } else if (plain(text)) {
    const width = Math.min(100 - x, Math.max(18, num(entry.width, 10) * 2.5));
    const html = richHtml(text, { size: 1.8 });
    page.add({
      kind: "text",
      position: box(x, y, width, Math.min(100 - y, b.textHeight(text, width, 1.8) + 2)),
      html,
      box: { fill: "#ffffff", fillOpacity: 0.92, borderColor: null, borderOpacity: 1, borderWidth: 0, radius: 0.6, padding: 0.8 },
    });
  }
  return page.blocks.slice(before).map((block) => block.id);
}

export function interactiveVideo(b: Builder, node: H5pNode): void {
  const interactive = obj(node.params.interactiveVideo);
  const video = obj(interactive.video);
  const assets = obj(interactive.assets);
  const interactions = list(assets.interactions)
    .map(obj)
    .sort((a, c) => num(obj(a.duration).from) - num(obj(c.duration).from));
  if (list(obj(video.textTracks).videoTrack).some((track) => str(obj(obj(track).track).path))) b.issue("subtitles");
  const adaptive = interactions.some((i) => Object.values(obj(i.adaptivity)).some((outcome) => typeof obj(outcome).seekTo === "number"));
  if (adaptive || list(assets.bookmarks).length > 0) b.issue("video-jumps");

  const title = plain(str(obj(video.startScreenOptions).title)) || realTitle(node);
  const source = videoSource(b, video.files);
  const summary = nodeOf(obj(interactive.summary).task);
  const after = summary && list(summary.params.summaries).some((group) => list(obj(group).summary).length > 0) ? atoms(b, summary) : [];

  if (!source || "url" in source) {
    // A video that is not a file of the package has no time marks: the video first, then what came up in it, with the time it did.
    const all: Atom[] = source ? videoAtom(b, video.files, title) : [];
    for (const entry of interactions) {
      const inner = nodeOf(entry.action);
      if (!inner) continue;
      const heading = b.labels.atTime.replace("{time}", clock(num(obj(entry.duration).from)));
      const own = typeName(inner.library) === "Nil" ? [] : atoms(b, inner);
      if (own[0]) all.push({ ...own[0], title: heading, fresh: true }, ...own.slice(1));
    }
    flow(b, [...all, ...after]);
    return;
  }

  const page = b.newPage();
  const marks = new Marks();
  const videoId = page.add({ kind: "video", position: box(0, 0, 100, 100), assetId: source.assetId, autoplay: false, loop: false, muted: false, controls: true, stopPoints: [] });

  for (const entry of interactions) {
    const inner = nodeOf(entry.action);
    if (!inner) continue;
    const from = Math.max(0, num(obj(entry.duration).from));
    const to = num(obj(entry.duration).to, from + 10);
    if (STATIC.has(typeName(inner.library))) {
      const ids = shown(b, page, inner, entry);
      if (ids.length === 0) continue;
      const pause = entry.pause === true || isButton(inner, entry);
      // (What is there from the very beginning needs no mark to appear.)
      const mark = pause ? marks.at(from, true) : from >= 0.5 ? marks.at(from, false) : null;
      const until = !pause && to > from + 0.5 ? marks.at(to, false) : null;
      showAt(page, videoId, ids, mark, until);
      continue;
    }
    for (const atom of atoms(b, inner, 2)) {
      // (Something with pages of its own follows the video.)
      if (atom.pages) {
        after.push(atom);
        continue;
      }
      const mark = marks.at(marks.free(from), true);
      const before = page.blocks.length;
      b.rectangle(page, box(9, 4, 82, 79), "#ffffff", 0.96, 3);
      atom.place(page, box(12, 8, 76, 72));
      showAt(page, videoId, page.blocks.slice(before).map((block) => block.id), mark, null);
    }
  }
  (page.block(videoId) as unknown as VideoBlock).stopPoints = marks.sorted();
  flow(b, after);
}
