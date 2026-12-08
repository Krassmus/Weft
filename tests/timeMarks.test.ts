import { describe, expect, it } from "vitest";
import { watchTimeMarks } from "../src/core/runtime/timeMarks";
import type { PageTrigger, VideoStopPoint } from "../src/core/types";

/** A video element as far as the time marks need one: playing is `play()` and `to(time)`, dragging the timeline is `seek(time)`. */
class Video {
  currentTime = 0;
  paused = true;
  seeking = false;
  private listeners: Record<string, (() => void)[]> = {};
  private queue: string[] = [];
  private busy = false;
  addEventListener(type: string, listener: () => void) {
    (this.listeners[type] ??= []).push(listener);
  }
  /** Events come one after the other, never within one another (as in a browser). */
  private fire(type: string) {
    this.queue.push(type);
    if (this.busy) return;
    this.busy = true;
    for (let next = this.queue.shift(); next; next = this.queue.shift()) for (const listener of this.listeners[next] ?? []) listener();
    this.busy = false;
  }
  play() {
    this.paused = false;
    this.fire("play");
  }
  pause() {
    if (this.paused) return;
    this.paused = true;
    this.fire("timeupdate");
  }
  /** Plays on until it is at `time` or stops by itself. */
  to(time: number, step = 0.25) {
    if (this.paused) this.play();
    while (!this.paused && this.currentTime < time) {
      this.currentTime = Math.min(time, this.currentTime + step);
      this.fire("timeupdate");
    }
  }
  seek(time: number) {
    this.seeking = true;
    this.currentTime = time;
    this.fire("seeking");
    this.fire("timeupdate");
    this.seeking = false;
  }
}

const mark = (id: string, timeSeconds: number, stopsVideo = true): VideoStopPoint => ({ id, timeSeconds, stopsVideo });
const trigger = (from: string, to: string): PageTrigger => ({ from, to, delayMs: 0, weiter: false });

/**
 * A page as the import of an interactive video makes it: "a" appears at the stop point at 2 s and goes when the video goes on, "b" likewise at 4 s,
 * "note" is there from 5 s to 6 s without stopping, "d" and "e" stop at 7 s and 7.5 s, "stays" appears at 7 s and stays.
 */
function page(required: string[] = []) {
  const marks = [mark("m2", 2), mark("m4", 4), mark("m5", 5, false), mark("m6", 6, false), mark("m7", 7), mark("m75", 7.5)];
  const shownAt = (id: string, block: string) => [trigger(`stop:${id}`, `block-entrance:${block}`), trigger(`resume:${id}`, `block-exit:${block}`)];
  const triggers = [
    ...shownAt("m2", "a"),
    ...shownAt("m4", "b"),
    trigger("stop:m5", "block-entrance:note"),
    trigger("stop:m6", "block-exit:note"),
    ...shownAt("m7", "d"),
    trigger("stop:m7", "block-entrance:stays"),
    ...shownAt("m75", "e"),
  ];
  const video = new Video();
  const visible = new Set<string>();
  const log: string[] = [];
  const send = (t: PageTrigger) => {
    const [, what, block] = /^block-(entrance|exit):(.*)$/.exec(t.to)!;
    if (what === "entrance") visible.add(block);
    else visible.delete(block);
    log.push(`${what === "entrance" ? "+" : "-"}${block}`);
  };
  watchTimeMarks(video, marks, {
    stopEvent: (id) => `stop:${id}`,
    resumeEvent: (id) => `resume:${id}`,
    triggersFrom: (event) => triggers.filter((t) => t.from === event),
    happened: (event) => triggers.filter((t) => t.from === event).forEach(send),
    send,
    isPendingTask: (block) => required.includes(block),
  });
  return { video, log, seen: () => [...visible].sort() };
}

describe("time marks of a video", () => {
  it("stops at one mark after the other, with only what belongs there", () => {
    const { video, seen } = page();
    for (const expected of [["a"], ["b"], ["d", "stays"], ["e", "stays"]]) {
      video.to(10);
      expect(video.paused).toBe(true);
      expect(seen()).toEqual(expected);
    }
    video.to(10);
    expect(video.currentTime).toBe(10);
    expect(seen()).toEqual(["stays"]);
  });

  it("stops at each of two marks reached in the same tick", () => {
    const { video, seen } = page();
    video.to(10);
    video.to(10);
    video.to(10, 1.5);
    expect(seen()).toEqual(["d", "stays"]);
    video.to(10, 1.5);
    expect(seen()).toEqual(["e", "stays"]);
  });

  it("neither stops at nor shows what is jumped over - nothing even flashes by", () => {
    const { video, log, seen } = page();
    video.seek(9);
    expect(seen()).toEqual(["stays"]);
    expect(log.filter((entry) => entry.startsWith("+"))).toEqual(["+stays"]);
    video.to(10);
    expect(video.currentTime).toBe(10);
  });

  it("takes away what the stop point shows when the video is moved away from it", () => {
    const { video, seen } = page();
    video.to(10);
    video.seek(9);
    expect(seen()).toEqual(["stays"]);
  });

  it("does not pile up when the timeline is dragged from mark to mark", () => {
    const { video, seen } = page();
    for (const time of [2.2, 4.2, 7.2, 8, 9]) video.seek(time);
    expect(seen()).toEqual(["stays"]);
  });

  it("shows a stop point again that is gone back to", () => {
    const { video, seen } = page();
    video.to(10);
    video.to(10);
    video.seek(1);
    expect(seen()).toEqual([]);
    video.to(10);
    expect(seen()).toEqual(["a"]);
  });

  it("shows what is at the very place jumped to", () => {
    const { video, seen } = page();
    video.seek(4.2);
    expect(seen()).toEqual(["b"]);
    // A small move on keeps it.
    video.seek(4.3);
    expect(seen()).toEqual(["b"]);
  });

  it("goes back to a required task that is still open", () => {
    const { video, seen } = page(["b"]);
    video.seek(9);
    expect(video.currentTime).toBe(4);
    expect(video.paused).toBe(true);
    expect(seen()).toEqual(["b"]);
  });
});
