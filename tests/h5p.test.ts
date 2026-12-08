import { afterEach, describe, expect, it, vi } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { H5pError, importH5p } from "../src/core/import/h5p/convert";
import type { H5pResult } from "../src/core/import/h5p/convert";
import { blanks, shuffled } from "../src/core/import/h5p/atoms";
import { fetchVideos, isPublicAddress, remoteVideos } from "../src/core/import/h5p/remote";
import { richHtml } from "../src/core/import/h5p/html";
import { orderedValues } from "../src/core/document/ordering";
import { sequenceOf } from "../src/core/document/sequence";
import { blockEffectNodeId, videoResumeNodeId, videoStopNodeId } from "../src/core/document/pageTimeline";
import type { Block, ButtonBlock, ClozeBlock, MatchingBlock, Page, QuizBlock, SortBlock, VideoBlock } from "../src/core/types";
import { branchingScenario, column, h5p, hostile, presentation, questionSet, remoteVideo, video } from "./fixtures/h5p";
import { png } from "./fixtures/pptx";

const pagesOf = ({ content }: H5pResult) => sequenceOf(content).map((entry) => content.pages[(entry as { pageId: string }).pageId]);
const blocks = (page: Page) => orderedValues(page.blocks) as Block[];
const all = (result: H5pResult) => pagesOf(result).flatMap(blocks);
const kind = <K extends Block["kind"]>(result: H5pResult, name: K) => all(result).filter((b): b is Extract<Block, { kind: K }> => b.kind === name);
const words = (html: string) => html.replace(/<br>/g, "\n").replace(/<[^>]+>/g, "");
const codes = (result: H5pResult) => result.report.issues.map((i) => i.code);
const buttons = (page: Page) => blocks(page).filter((b): b is ButtonBlock => b.kind === "button");

describe("H5P import: a question set", () => {
  const result = importH5p(questionSet(), { fileName: "/irgendwo/test.h5p", labels: { points: "Punkte" } });

  it("gives the introduction and every question a page of its own", () => {
    expect(result.content.title).toBe("Beispiel");
    expect(result.content.aspectRatio).toBe("16:9");
    expect(pagesOf(result)).toHaveLength(8);
    expect(pagesOf(result).slice(1).every((page) => blocks(page).length > 0)).toBe(true);
  });

  it("keeps the answers of a multiple choice question, with the right ones marked", () => {
    const quiz = kind(result, "quiz")[0] as QuizBlock;
    expect(words(quiz.questionHtml)).toContain("durch drei teilbar");
    const right = quiz.options.filter((o) => quiz.correctOptionIds.includes(o.id)).map((o) => words(o.html));
    expect(right.sort()).toEqual(["12", "9"]);
    expect(quiz.single).toBeUndefined();
    expect(quiz.explanation).toBe("Quersumme 9.");
  });

  it("makes a true/false question with the words of the file", () => {
    const quiz = kind(result, "quiz")[1];
    expect(quiz.options.map((o) => words(o.html))).toEqual(["Wahr", "Falsch"]);
    expect(quiz.correctOptionIds).toEqual([quiz.options[1].id]);
    expect(quiz.single).toBe(true);
  });

  it("makes cloze texts of the blanks and of the words to drag", () => {
    const [typed, dragged] = kind(result, "cloze") as ClozeBlock[];
    expect(typed.html).toContain("[[Paris]]");
    expect(typed.html).toContain("[[Rom|Roma]]");
    expect(typed.tolerance).toBe(1);
    expect(typed.caseSensitive).toBeUndefined();
    expect(dragged.html).toContain("[[Kohlendioxid]]");
    const bank = all(result).find((b) => b.kind === "text" && b.html.includes("Stickstoff"));
    expect(bank).toBeDefined();
  });

  it("makes a matching of drag and drop", () => {
    const matching = kind(result, "matching")[0] as MatchingBlock;
    expect(matching.sources.map((s) => s.text)).toEqual(["Hund", "Forelle"]);
    expect(matching.targets.map((t) => t.text)).toEqual(["Säugetier", "Fisch"]);
    expect(matching.pairs[matching.sources[1].id]).toBe(matching.targets[1].id);
  });

  it("counts the points and says when the test is passed", () => {
    const points = result.content.variables.find((v) => v.name === "Punkte");
    expect(points?.type).toBe("number");
    expect(kind(result, "quiz")[0].onCorrect).toEqual([{ variableId: points!.id, op: "add", value: 1 }]);
    const success = result.content.variables.find((v) => v.name === "success");
    // 9 points can be had, half of them are needed.
    expect(success?.type).toBe("computed");
    expect(success?.expression).toBe("Punkte >= 5");
  });

  it("says what did not come over", () => {
    expect(codes(result)).toEqual(expect.arrayContaining(["drag-words", "tips", "unsupported"]));
    expect(result.report.issues.find((i) => i.code === "unsupported")?.details).toEqual(["MarkTheWords"]);
  });
});

describe("H5P import: a course presentation", () => {
  const result = importH5p(presentation());
  const pages = pagesOf(result);

  it("keeps the slides, their shape, places and backgrounds", () => {
    expect(result.content.aspectRatio).toBe("2:1");
    // Three slides and the page of credits.
    expect(pages).toHaveLength(4);
    const picture = blocks(pages[0]).find((b) => b.kind === "image")!;
    expect(picture.position.x).toBeGreaterThanOrEqual(55);
    expect(picture.position.y).toBe(25);
    expect(pages[0].layoutId).not.toBe(pages[1].layoutId);
    expect(pages[0].layoutId).toBe(pages[2].layoutId);
    expect(pages[0].notes).toContain("Einstieg");
    expect(blocks(pages[0]).some((b) => b.kind === "arrow")).toBe(true);
  });

  it("leads to another slide with an invisible button", () => {
    const [jump] = buttons(pages[0]);
    expect(jump.action).toBe("goto");
    expect(jump.targetPageId).toBe(pages[2].id);
    expect(jump.html).toContain("transparent");
  });

  it("makes a point to open of an element shown as a button", () => {
    const revealer = blocks(pages[1]).find((b) => b.kind === "revealer");
    expect(revealer?.kind === "revealer" && revealer.title).toBe("Hinweis");
  });

  it("takes over licence and authors", () => {
    expect(result.content.license).toEqual({ id: "cc-by-sa-4.0" });
    expect(blocks(pages[3]).map((b) => (b.kind === "text" ? words(b.html) : "")).join(" ")).toContain("Mia Muster");
    expect(result.assets.map((a) => a.fileName)).toEqual(["leaf.png"]);
  });
});

describe("H5P import: an interactive video", () => {
  const result = importH5p(video(new Uint8Array([0, 0, 0, 1])));
  const [page] = pagesOf(result);
  const film = blocks(page).find((b): b is VideoBlock => b.kind === "video")!;
  const triggers = Object.values(page.timeline!.triggers);
  const mark = (seconds: number) => film.stopPoints.find((m) => m.timeSeconds === seconds)!;

  it("fills one page with the video and its time marks", () => {
    expect(pagesOf(result)).toHaveLength(1);
    expect(film.position).toEqual({ x: 0, y: 0, width: 100, height: 100 });
    expect(film.stopPoints.map((m) => [m.timeSeconds, m.stopsVideo])).toEqual([
      [1, false],
      [2, true],
      [3, false],
      [4, true],
    ]);
  });

  it("shows a note between two times without stopping", () => {
    const note = blocks(page).find((b) => b.kind === "text" && b.html.includes("Farben"))!;
    expect(triggers).toContainEqual(expect.objectContaining({ from: videoStopNodeId(film.id, mark(1).id), to: blockEffectNodeId(note.id, "entrance") }));
    expect(triggers).toContainEqual(expect.objectContaining({ from: videoStopNodeId(film.id, mark(3).id), to: blockEffectNodeId(note.id, "exit") }));
  });

  it("stops for a task and takes it away when the video goes on", () => {
    const quiz = blocks(page).find((b) => b.kind === "quiz")!;
    expect(triggers).toContainEqual(expect.objectContaining({ from: videoStopNodeId(film.id, mark(4).id), to: blockEffectNodeId(quiz.id, "entrance") }));
    expect(triggers).toContainEqual(expect.objectContaining({ from: videoResumeNodeId(film.id, mark(4).id), to: blockEffectNodeId(quiz.id, "exit") }));
  });
});

describe("H5P import: a branching scenario", () => {
  const result = importH5p(branchingScenario());
  const [start, choice, deadEnd, hut, end] = pagesOf(result);

  it("connects the pages by buttons", () => {
    expect(pagesOf(result)).toHaveLength(5);
    expect(buttons(start)[0].targetPageId).toBe(choice.id);
    expect(buttons(choice).map((b) => b.text)).toEqual(["Links", "Rechts"]);
    expect(buttons(choice).map((b) => b.targetPageId)).toEqual([hut.id, deadEnd.id]);
    expect(buttons(deadEnd)[0].targetPageId).toBe(end.id);
    expect(buttons(hut)[0]).toMatchObject({ text: "Eintreten", targetPageId: end.id });
  });

  it("lets only the buttons lead on", () => {
    expect(result.content.keyboardNavigationEnabled).toBe(false);
    expect(Object.values(choice.timeline!.triggers).some((t) => t.to === "end")).toBe(false);
    expect(buttons(end)[0].action).toBe("advance");
  });
});

describe("H5P import: a column of many things", () => {
  const result = importH5p(column());

  it("uses the blocks Weft has", () => {
    const kinds = new Set(all(result).map((b) => b.kind));
    for (const wanted of ["text", "solution", "sort", "revealer", "imageslider", "iframe"] as const) expect(kinds).toContain(wanted);
    const sort = kind(result, "sort")[0] as SortBlock;
    expect(sort.items.map((i) => i.text)).toEqual(["Samen", "Keimling", "Pflanze"]);
    expect(kind(result, "iframe")[0].url).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  });

  it("shows the back of a card with Weiter", () => {
    const page = pagesOf(result).find((p) => blocks(p).some((b) => b.kind === "text" && b.html.includes("the dog")))!;
    const back = blocks(page).find((b) => b.kind === "text" && b.html.includes("the dog"))!;
    expect(Object.values(page.timeline!.triggers)).toContainEqual(expect.objectContaining({ to: blockEffectNodeId(back.id, "entrance"), weiter: true }));
  });

  it("leaves no headline alone at the end of a page", () => {
    const page = pagesOf(result).find((p) => blocks(p).some((b) => b.kind === "text" && b.html.includes("Geschichte")))!;
    expect(blocks(page).some((b) => b.kind === "text" && b.html.includes("Ingenhousz"))).toBe(true);
  });
});

describe("H5P import: safety and odd files", () => {
  it("passes on nothing that could run", () => {
    const html = importH5p(hostile());
    const text = kind(html, "text").map((b) => b.html).join("");
    expect(text).toContain("Hallo");
    expect(text).not.toMatch(/<(script|img|iframe|svg|style)\b/i);
    expect(text).not.toMatch(/\son\w+="/i);
    expect(text).not.toMatch(/href="\s*javascript:/i);
    expect(text).not.toContain("tracker.example");
    expect(text).not.toContain("position");
    // A quotation mark in an address cannot end the attribute.
    expect(text).toContain('href="https://example.org/?a=1&quot;onmouseover=alert(6)"');
    expect(text).toContain("&lt;script&gt;");
  });

  it("makes no text of empty lines", () => {
    expect(richHtml("<p><br></p><p>&nbsp;</p>")).toBe("");
    expect(richHtml("<table><tr><td></td></tr></table>")).toContain("<table");
  });

  it("refuses what is not an H5P file", () => {
    expect(() => importH5p(strToU8("kein Zip"))).toThrow(H5pError);
    expect(() => importH5p(zipSync({ "a.txt": strToU8("a") }))).toThrow(H5pError);
  });

  it("marks a content type Weft has nothing for", () => {
    const result = importH5p(h5p("PersonalityQuiz", { question: "Wer bist du?" }));
    expect(codes(result)).toEqual(["unsupported"]);
    expect(kind(result, "text").map((b) => b.html).join("")).toContain("PersonalityQuiz");
  });

  it("notes media that is missing or lies elsewhere", () => {
    const result = importH5p(h5p("Column", { content: [{ content: { library: "H5P.Image 1.1", params: { file: { path: "images/weg.png" } } } }, { content: { library: "H5P.Image 1.1", params: { file: { path: "https://example.org/a.png" } } } }] }));
    expect(codes(result).sort()).toEqual(["external-media", "missing-media"]);
    expect(pagesOf(result)).toHaveLength(1);
  });

  it("reads the blanks of H5P", () => {
    expect(blanks("a *b/c:tip* d")).toMatchObject({ text: "a [[b|c]] d", answers: ["b"], tips: true });
    expect(blanks("*x\\+gut\\-schlecht*").text).toBe("[[x]]");
  });

  it("never keeps the order that gives the answer away, and always gives the same", () => {
    for (const items of [["a", "b"], ["a", "b", "c"], ["1", "2", "3", "4", "5"]]) {
      for (const seed of ["x", "y", "z", "frage"]) {
        const out = shuffled(items, seed);
        expect(out).not.toEqual(items);
        expect([...out].sort()).toEqual([...items].sort());
        expect(shuffled(items, seed)).toEqual(out);
      }
    }
  });
});

/** The first bytes of an MP4 file. */
const mp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
const MP4 = "https://media.example.org/film.mp4";

describe("H5P import: a video that lies elsewhere", () => {
  it("is found, the MP4 first", () => {
    expect(remoteVideos(remoteVideo())).toEqual([{ urls: [MP4, "https://media.example.org/film.webm"], host: "media.example.org" }]);
    expect(remoteVideos(video(mp4))).toEqual([]);
    expect(remoteVideos(column())).toEqual([]);
  });

  it("becomes a file of the module with time marks once it was fetched", () => {
    const result = importH5p(remoteVideo(), { downloads: new Map([[MP4, mp4]]) });
    expect(pagesOf(result)).toHaveLength(1);
    const film = kind(result, "video")[0] as VideoBlock;
    expect(result.assets.find((a) => a.id === film.assetId)).toMatchObject({ fileName: "film.mp4", mimeType: "video/mp4" });
    expect(film.stopPoints.map((m) => [m.timeSeconds, m.stopsVideo])).toEqual([
      [2, true],
      [10, true],
    ]);
    expect(codes(result)).toEqual([]);
  });

  it("stops at something to click and says what it is", () => {
    const result = importH5p(remoteVideo(), { downloads: new Map([[MP4, mp4]]) });
    const point = kind(result, "revealer")[0];
    expect(point.title).toBe("Zutaten");
    expect(point.body).toBe("Du brauchst:\n• Milch\n• Beeren");
    // (What it is for stands beside it, as in H5P: the revealer's own heading, not a text of its own.)
    expect(point.showTitle).toBe(true);
    expect(kind(result, "text").some((b) => words(b.html) === "Zutaten")).toBe(false);
  });

  it("is embedded without time marks when it was not fetched", () => {
    const result = importH5p(remoteVideo(), { failedDownloads: [MP4] });
    expect(kind(result, "iframe")[0].url).toBe("https://media.example.org/film.webm");
    expect(kind(result, "video")).toEqual([]);
    expect(codes(result)).toEqual(expect.arrayContaining(["video-external", "video-download"]));
  });

  it("makes the picture under an unnamed drop zone the place to drop on", () => {
    const element = (extra: object) => ({ x: 3, y: 16, width: 16, height: 12, ...extra });
    const picture = (path: string) => ({ library: "H5P.Image 1.1", params: { file: { path }, alt: "Glas" } });
    const bytes = h5p(
      "DragQuestion",
      {
        question: {
          settings: { size: { width: 620, height: 310 } },
          task: {
            elements: [element({ type: picture("images/glas.png"), dropZones: [] }), element({ x: 70, width: 5, height: 5, type: { library: "H5P.AdvancedText 1.1", params: { text: "Beere" } }, dropZones: ["0"] })],
            dropZones: [element({ label: "Smoothie", showLabel: false, correctElements: ["1"] })],
          },
        },
      },
      { files: { "images/glas.png": png(40, 30, [200, 100, 120]) } },
    );
    const result = importH5p(bytes);
    const matching = kind(result, "matching")[0] as MatchingBlock;
    expect(matching.targets).toMatchObject([{ kind: "image", text: "Smoothie" }]);
    expect(kind(result, "image")).toEqual([]);
  });

  describe("fetching", () => {
    afterEach(() => vi.unstubAllGlobals());
    const answer = (bytes: Uint8Array, url = MP4) => Object.defineProperty(new Response(bytes as BodyInit), "url", { value: url });

    it("asks no machine of the own network", () => {
      for (const address of ["http://localhost/a.mp4", "http://127.0.0.1/a.mp4", "http://192.168.1.1/a.mp4", "http://10.0.0.5/a.mp4", "http://172.20.0.1/a.mp4", "http://169.254.169.254/a", "http://[::1]/a.mp4", "http://[fd00::1]/a", "http://router/a.mp4", "http://nas.local/a.mp4", "file:///etc/passwd", "https://user:pw@example.org/a.mp4", "http://2130706433/a.mp4"])
        expect(isPublicAddress(address), address).toBe(false);
      for (const address of [MP4, "http://h5p.org/a.mp4", "http://8.8.8.8/a.mp4"]) expect(isPublicAddress(address), address).toBe(true);
    });

    it("takes what is a video", async () => {
      vi.stubGlobal("fetch", async () => answer(mp4));
      const got = await fetchVideos(remoteVideos(remoteVideo()));
      expect([...got.downloads.keys()]).toEqual([MP4]);
      expect(got.failed).toEqual([]);
    });

    it("takes no web page, nothing too large and nothing a redirect led home with", async () => {
      const videos = remoteVideos(remoteVideo());
      vi.stubGlobal("fetch", async () => answer(strToU8("<html>not found</html>")));
      expect((await fetchVideos(videos)).failed).toEqual([{ url: MP4, reason: "not a video" }]);
      vi.stubGlobal("fetch", async () => answer(mp4));
      expect((await fetchVideos(videos, { maxBytes: 4 })).failed[0].reason).toBe("too large");
      vi.stubGlobal("fetch", async () => answer(mp4, "http://127.0.0.1/a.mp4"));
      expect((await fetchVideos(videos)).failed[0].reason).toBe("not a public address");
    });
  });
});
