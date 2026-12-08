import { zipSync, strToU8 } from "fflate";
import { png } from "./pptx";

/** H5P files built by hand, with real content: what an author would have typed into the editor of H5P (the libraries' code is left out, as it is never read). */

export function h5p(main: string, content: unknown, options: { title?: string; files?: Record<string, Uint8Array>; metadata?: Record<string, unknown> } = {}): Uint8Array {
  const files: Record<string, Uint8Array> = {
    "h5p.json": strToU8(JSON.stringify({ title: options.title ?? "Beispiel", mainLibrary: `H5P.${main}`, license: "U", ...options.metadata })),
    "content/content.json": strToU8(JSON.stringify(content)),
  };
  for (const [path, bytes] of Object.entries(options.files ?? {})) files[`content/${path}`] = bytes;
  return zipSync(files);
}

const node = (type: string, params: unknown, title?: string) => ({ library: `H5P.${type} 1.0`, params, metadata: title ? { title } : {} });
const image = (path: string, width = 400, height = 300) => ({ path, mime: "image/png", width, height });

export const questions = {
  multi: node("MultiChoice", {
    question: "<p>Welche Zahlen sind durch drei teilbar?</p>",
    answers: [
      { text: "<div>9</div>", correct: true, tipsAndFeedback: { chosenFeedback: "<div>Quersumme 9.</div>" } },
      { text: "<div>10</div>", correct: false, tipsAndFeedback: { tip: "<p>Quersumme!</p>" } },
      { text: "<div>12</div>", correct: true },
      { text: "<div>14</div>", correct: false },
    ],
  }),
  trueFalse: node("TrueFalse", { question: "<p>Die Erde ist eine Scheibe.</p>", correct: "false", l10n: { trueText: "Wahr", falseText: "Falsch" }, behaviour: { feedbackOnCorrect: "Sie ist (fast) eine Kugel." } }),
  blanks: node("Blanks", {
    text: "<p>Ergänze die Hauptstädte.</p>",
    questions: ["<p>Die Hauptstadt von Frankreich ist *Paris*.</p>", "<p>Die von Italien ist *Rom/Roma:Sieben Hügel*.</p>"],
    behaviour: { caseSensitive: false, acceptSpellingErrors: true },
  }),
  dragText: node("DragText", { taskDescription: "<p>Setze die Wörter ein.</p>", textField: "Pflanzen nehmen *Kohlendioxid* auf.\nSie geben *Sauerstoff* ab.", distractors: "*Stickstoff*" }),
  dragDrop: node("DragQuestion", {
    question: {
      settings: { size: { width: 620, height: 310 } },
      task: {
        elements: [
          { type: node("AdvancedText", { text: "<p>Hund</p>" }), x: 5, y: 10, width: 8, height: 2.5, dropZones: ["0", "1"] },
          { type: node("AdvancedText", { text: "<p>Forelle</p>" }), x: 5, y: 40, width: 8, height: 2.5, dropZones: ["0", "1"] },
          { type: node("AdvancedText", { text: "<p>Ziehe die Tiere an ihren Platz.</p>" }), x: 5, y: 80, width: 30, height: 2.5 },
        ],
        dropZones: [
          { x: 50, y: 5, width: 10, height: 4, label: "<div>Säugetier</div>", showLabel: true, correctElements: ["0"] },
          { x: 50, y: 50, width: 10, height: 4, label: "<div>Fisch</div>", showLabel: true, correctElements: ["1"] },
        ],
      },
    },
  }),
  singleChoice: node("SingleChoiceSet", { choices: [{ question: "<p>2 + 2?</p>", answers: ["<p>4</p>", "<p>3</p>", "<p>5</p>"] }] }),
  markTheWords: node("MarkTheWords", { taskDescription: "<p>Markiere alle Verben.</p>", textField: "Der Hund *läuft*." }),
};

export const questionSet = () =>
  h5p("QuestionSet", {
    introPage: { showIntroPage: true, title: "Wissenstest", introduction: "<p>Sechs Aufgaben warten.</p>" },
    passPercentage: 50,
    questions: Object.values(questions),
  });

export const presentation = () =>
  h5p(
    "CoursePresentation",
    {
      presentation: {
        globalBackgroundSelector: { fillGlobalBackground: "#fef3c7" },
        slides: [
          {
            keywords: [{ main: "Einstieg" }],
            elements: [
              { x: 5, y: 5, width: 60, height: 15, action: node("AdvancedText", { text: '<h2><span style="color:#b91c1c">Photosynthese</span></h2>' }) },
              { x: 5, y: 25, width: 45, height: 40, action: node("AdvancedText", { text: "<ul><li>Licht</li><li>Wasser</li><li><strong>Kohlendioxid</strong></li></ul>" }), backgroundOpacity: 80 },
              { x: 55, y: 25, width: 40, height: 60, action: node("Image", { file: image("images/leaf.png"), alt: "Ein Blatt" }) },
              { x: 5, y: 80, width: 25, height: 12, goToSlide: 3, title: "Zum Test" },
              { x: 5, y: 70, width: 90, height: 1, action: node("Shape", { type: "horizontal-line", line: { borderColor: "#0f766e", borderWidth: 3 } }) },
            ],
          },
          {
            slideBackgroundSelector: { fillSlideBackground: "#e0f2fe" },
            elements: [
              { x: 5, y: 5, width: 55, height: 80, action: questions.multi },
              { x: 70, y: 20, width: 25, height: 20, action: node("AdvancedText", { text: "<p>Denk an die Quersumme.</p>" }, "Hinweis"), displayAsButton: true },
            ],
          },
          { elements: [{ x: 10, y: 10, width: 20, height: 12, action: questions.blanks }] },
        ],
      },
    },
    { title: "Photosynthese", files: { "images/leaf.png": png(400, 300, [60, 160, 80]) }, metadata: { license: "CC BY-SA", licenseVersion: "4.0", authors: [{ name: "Mia Muster", role: "Author" }] } },
  );

export const video = (videoBytes: Uint8Array) =>
  h5p(
    "InteractiveVideo",
    {
      interactiveVideo: {
        video: { files: [{ path: "videos/film.mp4", mime: "video/mp4" }], startScreenOptions: { title: "Der Film" } },
        assets: {
          interactions: [
            { duration: { from: 1, to: 3 }, x: 5, y: 5, width: 14, height: 6, action: node("AdvancedText", { text: "<p>Achte auf die Farben.</p>" }) },
            { duration: { from: 2, to: 8 }, x: 60, y: 60, pause: true, displayType: "button", label: "Mehr", action: node("AdvancedText", { text: "<p>Eine Erklärung.</p>" }) },
            { duration: { from: 4, to: 6 }, x: 40, y: 40, action: questions.trueFalse },
          ],
        },
      },
    },
    { title: "Der Film", files: { "videos/film.mp4": videoBytes } },
  );

/** An interactive video whose film is only named by its address, with a list to open and a question. */
export const remoteVideo = () =>
  h5p("InteractiveVideo", {
    interactiveVideo: {
      video: {
        files: [
          { path: "https://media.example.org/film.webm", mime: "video/webm" },
          { path: "https://media.example.org/film.mp4", mime: "video/mp4" },
        ],
      },
      assets: {
        interactions: [
          { duration: { from: 2, to: 5 }, x: 5, y: 8, pause: false, displayType: "button", label: "<p>Zutaten</p>", action: node("Text", { text: "<p>Du brauchst:</p><ul><li>Milch</li><li>Beeren</li></ul>" }) },
          { duration: { from: 10, to: 13 }, x: 40, y: 40, displayType: "button", action: questions.trueFalse },
        ],
      },
    },
  });

export const branchingScenario = () =>
  h5p(
    "BranchingScenario",
    {
      branchingScenario: {
        startScreen: { startScreenTitle: "Im Wald", startScreenSubtitle: "<p>Du stehst an einer Gabelung.</p>" },
        content: [
          {
            type: node("BranchingQuestion", {
              branchingQuestion: {
                question: "<p>Wohin gehst du?</p>",
                alternatives: [
                  { text: "Links", nextContentId: 1 },
                  { text: "Rechts", nextContentId: -1, feedback: { title: "Eine Sackgasse", subtitle: "<p>Schade.</p>" } },
                ],
              },
            }),
          },
          { type: node("AdvancedText", { text: "<p>Du findest eine Hütte.</p>" }), nextContentId: -1, proceedButtonText: "Eintreten" },
        ],
        endScreens: [{ endScreenTitle: "Geschafft", endScreenSubtitle: "<p>Bis bald.</p>" }],
      },
    },
    { title: "Im Wald" },
  );

export const column = () => {
  const part = (type: string, params: unknown, title?: string) => ({ content: node(type, params, title) });
  return h5p(
    "Column",
    {
      content: [
        part("AdvancedText", { text: "<p>Eine Sammlung.</p>" }),
        part("Accordion", { panels: [{ title: "Was ist Chlorophyll?", content: node("AdvancedText", { text: "<p>Der grüne Farbstoff.</p>" }) }] }),
        part("Dialogcards", { dialogs: [{ text: "<p>der Hund</p>", answer: "<p>the dog</p>" }] }, "Vokabeln"),
        part("Flashcards", { cards: [{ text: "Die Hauptstadt von Spanien?", answer: "Madrid" }] }, "Karteikarten"),
        part("SortParagraphs", { taskDescription: "<p>Ordne.</p>", paragraphs: ["<p>Samen</p>", "<p>Keimling</p>", "<p>Pflanze</p>"] }, "Wachstum"),
        part("ImageHotspots", { image: image("images/map.png"), color: "#0f766e", hotspots: [{ position: { x: 20, y: 30 }, header: "Wurzel", content: [node("AdvancedText", { text: "<p>Nimmt Wasser auf.</p>" })] }] }, "Aufbau"),
        part("ImageJuxtaposition", { imageBefore: { imageBefore: node("Image", { file: image("images/before.png") }), labelBefore: "Vorher" }, imageAfter: { imageAfter: node("Image", { file: image("images/after.png") }), labelAfter: "Nachher" } }),
        part("Timeline", { timeline: { headline: "Geschichte", date: [{ startDate: "1779", headline: "Ingenhousz", text: "<p>Licht ist nötig.</p>" }] } }),
        part("Video", { sources: [{ path: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", mime: "video/YouTube" }] }),
      ],
    },
    { title: "Sammlung", files: { "images/map.png": png(400, 300, [190, 220, 190]), "images/before.png": png(400, 300, [120, 120, 130]), "images/after.png": png(400, 300, [240, 170, 60]) } },
  );
};

/** What somebody could hide in an H5P file. */
export const hostile = () =>
  h5p("AdvancedText", {
    text: [
      '<p onclick="alert(1)">Hallo <script>alert(2)</script><img src="x" onerror="alert(3)"> Welt</p>',
      '<p><a href="javascript:alert(4)">klick</a> <a href=" JAVASCRIPT:alert(5)">klick</a> <a href="https://example.org/?a=1&quot;onmouseover=alert(6)">ok</a></p>',
      '<p style="background-image:url(https://tracker.example/x)"><span style="color: red; position: fixed">rot</span></p>',
      '<iframe src="https://example.org"></iframe><svg><script>alert(7)</script></svg><style>body{display:none}</style>',
      "<p>&lt;script&gt;alert(8)&lt;/script&gt;</p>",
    ].join(""),
  });
