import type { PageTrigger, VideoStopPoint } from "../types";

/** What watchTimeMarks needs of the video or sound element. */
export interface TimedMedia {
  currentTime: number;
  readonly seeking: boolean;
  readonly paused: boolean;
  pause(): void;
  addEventListener(type: "seeking" | "play" | "timeupdate", listener: () => void): void;
}

export interface TimeMarkHost {
  stopEvent(markId: string): string;
  resumeEvent(markId: string): string;
  happened(eventId: string): void;
  triggersFrom(eventId: string): PageTrigger[];
  send(trigger: PageTrigger): void;
  isPendingTask(blockId: string): boolean;
}

/** The time marks of a video or a sound while it plays (see timeMarks.js). */
export function watchTimeMarks(video: TimedMedia, stopPoints: VideoStopPoint[], host: TimeMarkHost): void;
