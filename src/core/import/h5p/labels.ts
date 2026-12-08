/** The words the importer writes into the module itself, in the user's language (see messages.ts for the app's and the command line's). */
export interface H5pLabels {
  title: string;
  layout: string;
  points: string;
  yes: string;
  no: string;
  words: string;
  next: string;
  start: string;
  end: string;
  credits: string;
  /** "{type}" is the name of the H5P content type. */
  unsupported: string;
  /** "{time}" is a point in a video. */
  atTime: string;
  answer: string;
}

export const ENGLISH_LABELS: H5pLabels = {
  title: "H5P content",
  layout: "Default",
  points: "points",
  yes: "True",
  no: "False",
  words: "Words",
  next: "Continue",
  start: "Start",
  end: "The end",
  credits: "Sources and licences",
  unsupported: "H5P content of the type “{type}” could not be imported.",
  atTime: "At {time}",
  answer: "Your answer",
};
