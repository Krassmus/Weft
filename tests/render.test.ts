import { readdirSync, readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buttonLookStyle, renderButton } from "../src/core/blocks/button/render.js";
import { renderChecker } from "../src/core/blocks/checker/render.js";
import { clozeIsRight, renderCloze } from "../src/core/blocks/cloze/render.js";
import { lineNumberDigits, renderCode, splitCodeLines } from "../src/core/blocks/code/render.js";
import { renderIframe } from "../src/core/blocks/iframe/render.js";
import { affineFromPoints, homographyFromPoints, imageSliderPoints, imageSliderTransform, renderImageSlider } from "../src/core/blocks/imageslider/render.js";
import { renderLanguage } from "../src/core/blocks/language/render.js";
import { renderProgress } from "../src/core/blocks/progress/render.js";
import { linkHref, renderLink } from "../src/core/blocks/link/render.js";
import { renderList } from "../src/core/blocks/list/render.js";
import { renderMatching } from "../src/core/blocks/matching/render.js";
import { renderQuiz } from "../src/core/blocks/quiz/render.js";
import { renderRevealer } from "../src/core/blocks/revealer/render.js";
import { arrowCurveMiddles, arrowEvenPoints, arrowSegmentMiddles, arrowSvgMarkup, renderArrow } from "../src/core/blocks/arrow/render.js";
import { renderSort, sortDropIndex, sortLayout, sortMistakes, sortShuffled } from "../src/core/blocks/sort/render.js";
import { renderShape, shapeGradientId, shapePolygonPoints, shapeRoundedRectPath, shapeStarPoints, shapeSvgMarkup } from "../src/core/blocks/shape/render.js";
import { renderSolution } from "../src/core/blocks/solution/render.js";
import { renderText, textBoxStyle } from "../src/core/blocks/text/render.js";
import { renderTex } from "../src/core/blocks/tex/render.js";
import { renderTable, tableHeaderRows, tableInk, tableLayout } from "../src/core/blocks/table/render.js";

/**
 * What a block looks like (core/blocks/<kind>/render.js): one function for the player, the canvas, the thumbnails and the PDF, told where it draws
 * (its mode). Each is drawn in every mode, in a DOM of its own (linkedom), and what the mode decides is checked: what can be used where, what is shown
 * where. How it looks (the stylesheet) is not here - that is what the player is measured by.
 */

type Mode = "play" | "edit" | "thumbnail" | "print";
const MODES: Mode[] = ["play", "edit", "thumbnail", "print"];

beforeAll(() => {
  const { window, document } = parseHTML("<!doctype html><html><body></body></html>");
  // (A page has an address: a relative one is read against it.)
  (window as unknown as { location: unknown }).location = { href: "https://player.example/index.html" };
  Object.assign(globalThis, { window, document, NodeFilter: (window as unknown as { NodeFilter?: unknown }).NodeFilter ?? { SHOW_TEXT: 4 } });
  // (linkedom's drop-down cannot be given a value: it is told by the option that is selected, which is what a browser does.)
  const select = (window as unknown as { HTMLSelectElement: { prototype: object } }).HTMLSelectElement.prototype;
  Object.defineProperty(select, "value", {
    configurable: true,
    get(this: Element) {
      const options = [...this.querySelectorAll("option")];
      const chosen = options.find((option) => option.hasAttribute("selected")) ?? options[0];
      return chosen ? (chosen.getAttribute("value") ?? chosen.textContent ?? "") : "";
    },
    set(this: Element, value: string) {
      for (const option of this.querySelectorAll("option")) {
        if ((option.getAttribute("value") ?? option.textContent) === value) option.setAttribute("selected", "");
        else option.removeAttribute("selected");
      }
    },
  });
});

const element = () => document.createElement("div");
const find = (root: Element, selector: string) => root.querySelector(selector);
const fire = (target: Element, type: string) => target.dispatchEvent(new window.Event(type, { bubbles: true, cancelable: true }));

// ---- what each renderer is given ---------------------------------------------------------------------------------------------------------

const WORDS: Record<string, string> = {
  language: "Sprache",
  submit: "Abschicken",
  correct: "Richtig",
  incorrect: "Falsch",
  solutionWord: "Lösungswort",
  solutionAttemptsLeft: "Noch {n}",
  blank: "Lücke {n} von {total}",
  embedded: "Eingebettete Seite",
  thanks: "Danke!",
  next: "Weiter",
  noAddress: "(keine Adresse)",
  sortPicked: "Aufgenommen",
  sortMoved: "Verschoben: {n} von {total}",
  revealerOpen: "Öffnen",
  matchingPicked: "Aufgenommen",
  matchingAssigned: "Abgelegt",
  revealerClose: "Schließen",
};
const text = (key: string) => WORDS[key] ?? "";
const textWith = (key: string, values: Record<string, string | number>) => text(key).replace(/\{(\w+)\}/g, (all, name: string) => String(values[name] ?? all));
const ICONS = {
  submit: "<svg id='submit'></svg>",
  correct: "<svg id='ok'></svg>",
  incorrect: "<svg id='no'></svg>",
  globe: "<svg id='globe'></svg>",
  qr: "<svg id='qr'></svg>",
  thanks: "<svg id='thanks'></svg>",
  unchecked: "<svg id='unchecked'></svg>",
  checked: "<svg id='checked'></svg>",
};

/** Every render.js there is must be run here: this is the list of what is run (a new one fails the test below until it is added). */
const RENDERERS = ["solution", "iframe", "link", "progress", "language", "checker", "button", "text", "list", "cloze", "quiz", "revealer", "matching", "sort", "shape", "arrow", "code", "tex", "imageslider", "table"];

describe("the render functions", () => {
  it("are all tested here", () => {
    const kinds = readdirSync("src/core/blocks", { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && readdirSync(`src/core/blocks/${entry.name}`).includes("render.js"))
      .map((entry) => entry.name)
      .sort();
    expect(kinds).toEqual([...RENDERERS].sort());
  });

  it.each(RENDERERS)("%s: can be inlined into the player as it is (no imports; what is exported is taken away at the start of a line)", (kind) => {
    const source = readFileSync(`src/core/blocks/${kind}/render.js`, "utf8");
    expect(source).not.toMatch(/^\s*import\b/m);
    const inlined = source.replace(/^export /gm, "");
    expect(inlined).not.toMatch(/\bexport\b\s+(function|var|const|let|default)/);
    // The way the page has it: a script of its own that leaves the function there for the player after it.
    const name = { solution: "renderSolution", iframe: "renderIframe", link: "renderLink", progress: "renderProgress", language: "renderLanguage", checker: "renderChecker", button: "renderButton", text: "renderText", list: "renderList", cloze: "renderCloze", quiz: "renderQuiz", revealer: "renderRevealer", matching: "renderMatching", sort: "renderSort", shape: "renderShape", arrow: "renderArrow", code: "renderCode", tex: "renderTex", imageslider: "renderImageSlider", table: "renderTable" }[kind];
    expect(new Function(`${inlined}; return typeof ${name};`)()).toBe("function");
  });
});

// ---- the solution word ------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a solution word drawn for %s", (mode) => {
  const props = { id: "s1", solution: "Hund", placeholder: "Tier eintippen", caseSensitive: false, attempts: 1 };
  const context = () => ({ mode, text, textWith, icons: ICONS, fill: vi.fn(), attempt: vi.fn(), announce: vi.fn() });

  it("is drawn, can be drawn again with other words, and goes away", () => {
    const root = element();
    const instance = renderSolution(root, props, context());
    expect(root.childNodes.length).toBeGreaterThan(0);
    expect(find(root, ".weft-solution-input")?.getAttribute("placeholder")).toBe("Tier eintippen");
    instance.update({ ...props, placeholder: "" });
    expect(find(root, ".weft-solution-input")?.getAttribute("placeholder")).toBe("Lösungswort");
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it(mode === "play" ? "is used: a word is tried, and what follows is the place's to do" : "is only a picture: nothing can be used", () => {
    const root = element();
    const ctx = context();
    renderSolution(root, props, ctx);
    const input = find(root, ".weft-solution-input") as HTMLInputElement;
    const submit = find(root, ".weft-quiz-submit") as HTMLButtonElement;
    const feedback = find(root, ".weft-quiz-feedback") as HTMLElement;
    expect(feedback.hidden).toBe(true);
    input.value = "Katze";
    fire(input, "input");
    fire(submit, "click");
    if (mode === "play") {
      expect(ctx.fill).toHaveBeenCalledTimes(1);
      expect(ctx.attempt).toHaveBeenCalledWith({ right: false, finished: true });
      expect(feedback.hidden).toBe(false);
      expect(find(root, ".weft-solution-field")?.className).toContain("is-incorrect");
      expect(input.disabled).toBe(true);
    } else {
      expect(input.readOnly).toBe(true);
      expect(ctx.fill).not.toHaveBeenCalled();
      expect(ctx.attempt).not.toHaveBeenCalled();
      expect(feedback.hidden).toBe(true);
    }
  });

  if (mode === "play") {
    it("takes a right word (spaces and capital letters do not count) and is then locked", () => {
      const root = element();
      const ctx = context();
      renderSolution(root, props, ctx);
      const input = find(root, ".weft-solution-input") as HTMLInputElement;
      input.value = "  hUnD ";
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.attempt).toHaveBeenCalledWith({ right: true, finished: true });
      expect(ctx.announce).toHaveBeenCalledWith("Richtig");
      expect(input.disabled).toBe(true);
    });
  }
});

// ---- the embedded page ------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("an embedded page drawn for %s", (mode) => {
  const page = { id: "i1", url: "https://example.org/x", sandbox: ["allow-scripts"], allow: "fullscreen", qrCode: false, presentationUrl: undefined, forcedViewportWidth: 400, heightOverWidth: 0.5, qrSvg: "<svg id='code'></svg>" as string | null };
  const context = () => ({ mode, text, icons: ICONS });
  const draw = (props = page) => {
    const root = element();
    const instance = renderIframe(root, props, context());
    return { root, instance };
  };

  it("is drawn, can be drawn again, and goes away - with or without a QR code, with or without an address", () => {
    for (const props of [page, { ...page, qrCode: true }, { ...page, url: "", qrSvg: null }, { ...page, qrCode: true, qrSvg: null }]) {
      const { root, instance } = draw(props);
      expect(root.childNodes.length).toBeGreaterThan(0);
      instance.update(props);
      instance.destroy();
      expect(root.childNodes.length).toBe(0);
    }
  });

  it("with a QR code shows the same everywhere: the code and the address", () => {
    const { root } = draw({ ...page, qrCode: true });
    expect(find(root, "iframe")).toBeNull();
    expect(find(root, ".weft-qr-gate .weft-qr-code")?.innerHTML).toContain("code");
    expect(find(root, ".weft-qr-link")?.textContent).toBe("https://example.org/x");
    // (In the PDF it is a link.)
    expect(find(root, ".weft-qr-gate")?.getAttribute("data-pdf-link") ?? null).toBe(mode === "print" ? "https://example.org/x" : null);
  });

  if (mode === "thumbnail") {
    it("is a grey box with a globe without a code - a thumbnail loads no page", () => {
      const { root } = draw();
      expect(find(root, "iframe")).toBeNull();
      expect(find(root, ".weft-iframe-placeholder-icon")?.innerHTML).toContain("globe");
    });
  }

  if (mode === "print") {
    it("is a card with the address without a code - and the address is a link; with no address a grey box", () => {
      const { root } = draw();
      expect(find(root, "iframe")).toBeNull();
      expect(find(root, ".weft-iframe-card")?.getAttribute("data-pdf-link")).toBe("https://example.org/x");
      expect(find(root, ".weft-iframe-card-url")?.textContent).toBe("https://example.org/x");
      expect(find(root, ".weft-iframe-card-label")?.textContent).toBe("Eingebettete Seite");
      const none = draw({ ...page, url: "" });
      expect(find(none.root, ".weft-iframe-card")).toBeNull();
      expect(find(none.root, ".weft-iframe-placeholder")).not.toBeNull();
    });
  }

  if (mode === "play" || mode === "edit") {
    it("is the page in a frame of the width it is given, as high as the block's shape makes it", () => {
      const { root } = draw();
      const frame = find(root, "iframe") as HTMLIFrameElement;
      expect(frame.getAttribute("src")).toBe("https://example.org/x");
      expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
      expect(frame.style.width).toBe("400px");
      expect(frame.style.height).toBe("200px");
      expect(frame.getAttribute("title")).toBe("Eingebettete Seite: example.org");
      // (The width the module has none of: the one a module saved before it existed gets.)
      expect((find(draw({ ...page, forcedViewportWidth: undefined }).root, "iframe") as HTMLElement).style.width).toBe("768px");
    });

    it(mode === "play" ? "gives the page what it asks for (allow)" : "gives it nothing: the author's canvas is not where a page may ask for the camera", () => {
      const frame = find(draw().root, "iframe") as HTMLIFrameElement;
      expect(frame.getAttribute("allow")).toBe(mode === "play" ? "fullscreen" : null);
    });

    it("shows the code and the address with a QR code - and a click on the address is the page only where it is used", () => {
      const props = { ...page, qrCode: true, presentationUrl: "https://example.org/ergebnis" };
      const { root } = draw(props);
      expect(find(root, ".weft-qr-code")?.innerHTML).toContain("code");
      const link = find(root, ".weft-qr-link") as HTMLElement;
      expect(link.textContent).toBe("https://example.org/x");
      expect(find(root, "iframe")).toBeNull();
      fire(link, "click");
      if (mode === "play") {
        expect(find(root, ".weft-qr-gate")).toBeNull();
        expect(find(root, "iframe")?.getAttribute("src")).toBe("https://example.org/ergebnis");
      } else {
        expect(find(root, ".weft-qr-gate")).not.toBeNull();
        expect(find(root, "iframe")).toBeNull();
      }
    });

    it("marks the place of a code that cannot be drawn - in the editor; in the player there is none", () => {
      const { root } = draw({ ...page, qrCode: true, qrSvg: null, url: "" });
      expect(find(root, ".weft-qr-code") !== null).toBe(mode === "edit");
      expect(find(root, ".weft-qr-code.is-empty") !== null).toBe(mode === "edit");
      expect(find(root, ".weft-qr-link")?.textContent).toBe("(keine Adresse)");
    });
  }
});

// ---- the link ---------------------------------------------------------------------------------------------------------------------------

describe("where a link leads", () => {
  it("is a page, a mail address or a phone number - and nothing else", () => {
    expect(linkHref("https://example.org/a")).toBe("https://example.org/a");
    expect(linkHref(" http://example.org ")).toBe("http://example.org");
    expect(linkHref("mailto:a@example.org")).toBe("mailto:a@example.org");
    expect(linkHref("tel:+4912345")).toBe("tel:+4912345");
    for (const url of ["", "https://", "javascript:alert(1)", "data:text/html,x", "example.org", "ftp://example.org", undefined]) expect(linkHref(url as string)).toBe("");
  });
});

describe.each(MODES)("a link drawn for %s", (mode) => {
  const props = { href: "https://example.org/seite", label: "Zur Seite" };
  const open = vi.fn();
  const context = (withOpen = false) => ({ mode, icon: ICONS.globe, ...(withOpen ? { open } : {}) });

  it("is drawn, can be drawn again with other words, and goes away - with words, with the symbol alone and with an address that leads nowhere", () => {
    for (const shown of [props, { ...props, label: "" }, { href: "", label: "Tot" }]) {
      const root = element();
      const instance = renderLink(root, shown, context());
      expect(root.childNodes.length).toBeGreaterThan(0);
      expect(find(root, ".weft-link-icon")?.innerHTML).toContain("globe");
      expect((find(root, ".weft-link-text") as HTMLElement).hidden).toBe(!shown.label);
      instance.update({ ...shown, label: "Andere Worte" });
      expect(find(root, ".weft-link-text")?.textContent).toBe("Andere Worte");
      instance.destroy();
      expect(root.childNodes.length).toBe(0);
    }
  });

  if (mode === "play") {
    it("is a link: it leads to the address, a page in a new tab, a mail address to the program that sends it", () => {
      const root = element();
      renderLink(root, props, context());
      const link = find(root, ".weft-link") as HTMLElement;
      expect(link.tagName).toBe("A");
      expect(link.getAttribute("href")).toBe("https://example.org/seite");
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(link.getAttribute("aria-label")).toBeNull();
      const mail = element();
      renderLink(mail, { href: "mailto:a@example.org", label: "" }, context());
      expect(find(mail, ".weft-link")?.getAttribute("target")).toBeNull();
      // (A link that is only a symbol is named by where it leads.)
      expect(find(mail, ".weft-link")?.getAttribute("aria-label")).toBe("mailto:a@example.org");
    });

    it("hands the address to the window around it where the page cannot open a tab", () => {
      const root = element();
      renderLink(root, props, context(true));
      const click = new window.Event("click", { bubbles: true, cancelable: true });
      find(root, ".weft-link")?.dispatchEvent(click);
      expect(open).toHaveBeenCalledWith("https://example.org/seite");
      expect(click.defaultPrevented).toBe(true);
    });

    it("is no link where the address leads nowhere", () => {
      const root = element();
      renderLink(root, { href: "", label: "Tot" }, context());
      expect(find(root, ".weft-link")?.tagName).toBe("SPAN");
      expect(find(root, "a")).toBeNull();
    });
  } else {
    it("is only a picture of a link: nothing to click", () => {
      const root = element();
      renderLink(root, props, context(true));
      const link = find(root, ".weft-link") as HTMLElement;
      expect(link.tagName).toBe("SPAN");
      expect(find(root, "a")).toBeNull();
      expect(link.getAttribute("href")).toBeNull();
    });

    it(mode === "print" ? "has the address as a link of the PDF where it stands" : "has no link in the PDF to make", () => {
      const link = find((() => { const root = element(); renderLink(root, props, context()); return root; })(), ".weft-link") as HTMLElement;
      expect(link.getAttribute("data-pdf-link")).toBe(mode === "print" ? "https://example.org/seite" : null);
    });
  }
});

// ---- the progress bar -------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a progress bar drawn for %s", (mode) => {
  const props = { value: 40, moveMs: 0, color: "#16a34a", trackColor: "#e5e7eb", rounded: true, label: "punkte" };
  const fillOf = (root: Element) => find(root, ".weft-progress-fill") as HTMLElement;

  it("is drawn with its colours and as full as it says, can be drawn again, and goes away", () => {
    const root = element();
    const instance = renderProgress(root, props, { mode });
    expect(fillOf(root).style.width).toBe("40%");
    expect(fillOf(root).style.background).toBe("#16a34a");
    expect(find(root, ".weft-progress-track")?.className).toContain("is-rounded");
    instance.update({ ...props, rounded: false });
    expect(find(root, ".weft-progress-track")?.className).not.toContain("is-rounded");
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it("jumps on the first drawing and moves to another value as long as it is told (0: it jumps)", () => {
    const root = element();
    const instance = renderProgress(root, { ...props, moveMs: 800 }, { mode });
    expect(fillOf(root).style.transition).toBe("none");
    instance.update({ ...props, value: 90, moveMs: 800 });
    expect(fillOf(root).style.width).toBe("90%");
    expect(fillOf(root).style.transition).toContain("800ms");
    instance.update({ ...props, value: 10, moveMs: 0 });
    expect(fillOf(root).style.width).toBe("10%");
    expect(fillOf(root).style.transition).toBe("none");
  });

  it(mode === "play" ? "is a progress bar for assistive technology, and says its value" : "is only a picture: it is not a progress bar to anything", () => {
    const root = element();
    const instance = renderProgress(root, props, { mode });
    instance.update({ ...props, value: 62.4 });
    expect(root.getAttribute("role")).toBe(mode === "play" ? "progressbar" : null);
    expect(root.getAttribute("aria-valuenow")).toBe(mode === "play" ? "62" : null);
    expect(root.getAttribute("aria-label")).toBe(mode === "play" ? "punkte" : null);
  });

  it("has the colours the player gives a bar that has none", () => {
    const root = element();
    renderProgress(root, { ...props, color: "", trackColor: "", rounded: undefined as unknown as boolean }, { mode });
    expect(fillOf(root).style.background).toBe("#3b82f6");
    expect(find(root, ".weft-progress-track")?.className).toContain("is-rounded");
  });
});

// ---- the language switch ----------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a language switch drawn for %s", (mode) => {
  const props = { languages: ["de_DE", "en_GB", "fr_FR"], labels: { de_DE: "Deutsch", en_GB: "English", fr_FR: "Français" }, current: "en_GB" };
  const context = () => ({ mode, text, setLanguage: vi.fn() });

  if (mode === "play") {
    it("is a drop-down of the languages, each by its own name, showing the one in use", () => {
      const root = element();
      renderLanguage(root, props, context());
      const select = find(root, ".weft-language-select") as HTMLSelectElement;
      expect(select.tagName).toBe("SELECT");
      expect([...select.querySelectorAll("option")].map((option) => option.textContent)).toEqual(["Deutsch", "English", "Français"]);
      expect(select.value).toBe("en_GB");
      expect(select.getAttribute("aria-label")).toBe("Sprache");
    });

    it("shows the new language when it is told, and is named in it", () => {
      const root = element();
      const instance = renderLanguage(root, props, context());
      WORDS.language = "Language";
      instance.update({ ...props, current: "fr_FR" });
      expect((find(root, ".weft-language-select") as HTMLSelectElement).value).toBe("fr_FR");
      expect(find(root, ".weft-language-select")?.getAttribute("aria-label")).toBe("Language");
      WORDS.language = "Sprache";
      instance.destroy();
      expect(root.childNodes.length).toBe(0);
    });

    it("picks a language: what is picked is the place's to do", () => {
      const root = element();
      const ctx = context();
      renderLanguage(root, props, ctx);
      const select = find(root, ".weft-language-select") as HTMLSelectElement;
      select.value = "fr_FR";
      fire(select, "change");
      expect(ctx.setLanguage).toHaveBeenCalledWith("fr_FR");
    });

    it("has no options where the module has no languages", () => {
      const root = element();
      renderLanguage(root, { languages: [], labels: {}, current: "" }, context());
      expect(find(root, "option")).toBeNull();
    });
  } else if (mode === "edit") {
    it("is a picture of a drop-down - no native one, which does not scale with the slide - with the name of the language shown and an arrow", () => {
      const root = element();
      const ctx = context();
      const instance = renderLanguage(root, props, ctx);
      expect(find(root, "select")).toBeNull();
      expect(find(root, "option")).toBeNull();
      expect(find(root, ".weft-language-select.is-picture")).not.toBeNull();
      expect(find(root, ".weft-language-select-name")?.textContent).toBe("English");
      expect(find(root, ".weft-language-select-arrow")?.getAttribute("aria-hidden")).toBe("true");
      instance.update({ ...props, current: "fr_FR" });
      expect(find(root, ".weft-language-select-name")?.textContent).toBe("Français");
      instance.destroy();
      expect(root.childNodes.length).toBe(0);
      expect(ctx.setLanguage).not.toHaveBeenCalled();
    });

    it("has a globe where the module has no languages any more", () => {
      const root = element();
      renderLanguage(root, { languages: [], labels: {}, current: "" }, context());
      expect(find(root, ".weft-language-select-name")?.textContent).toBe("\uD83C\uDF10");
    });
  } else {
    it("is a grey box with a globe: a drop-down means nothing here", () => {
      const root = element();
      const instance = renderLanguage(root, props, context());
      expect(find(root, "select")).toBeNull();
      expect(find(root, ".weft-language-placeholder")?.textContent).toBe("\uD83C\uDF10");
      instance.update({ ...props, current: "de_DE" });
      instance.destroy();
      expect(root.childNodes.length).toBe(0);
    });
  }
});

// ---- the checker ------------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a checker drawn for %s", (mode) => {
  const props = { id: "c1", text: "Ich bin einverstanden.\nWirklich." };
  const context = () => ({ mode, text, icons: ICONS, applyVariables: vi.fn(), fill: vi.fn(), submit: vi.fn(), announce: vi.fn() });

  it("is drawn with its words (their line breaks are kept), can be drawn again with other words, and goes away", () => {
    const root = element();
    const ctx = context();
    const instance = renderChecker(root, props, ctx);
    expect(find(root, ".weft-checker-text")?.textContent).toBe("Ich bin einverstanden.\nWirklich.");
    expect(find(root, ".weft-quiz-option-checkbox-icon-unchecked")?.innerHTML).toContain("unchecked");
    expect(find(root, ".weft-quiz-submit")?.textContent).toBe("Abschicken");
    // (The values of variables are put in where they exist: in the player.)
    expect(ctx.applyVariables).toHaveBeenCalledTimes(1);
    instance.update({ ...props, text: "Anderes" });
    expect(find(root, ".weft-checker-text")?.textContent).toBe("Anderes");
    expect(ctx.applyVariables).toHaveBeenCalledTimes(2);
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it("is drawn in a place that has no variables", () => {
    const root = element();
    renderChecker(root, props, { mode, text, icons: ICONS, fill: vi.fn(), submit: vi.fn(), announce: vi.fn() });
    expect(find(root, ".weft-checker-text")?.textContent).toBe("Ich bin einverstanden.\nWirklich.");
  });

  if (mode === "play") {
    it("is ticked and submitted: what follows is the place's to do, the box is locked and the thanks stand in the place of the button", () => {
      const root = element();
      const ctx = context();
      renderChecker(root, props, ctx);
      const input = find(root, ".weft-quiz-option-input") as HTMLInputElement;
      const button = find(root, ".weft-quiz-submit") as HTMLButtonElement;
      const feedback = find(root, ".weft-quiz-feedback") as HTMLElement;
      expect(feedback.hidden).toBe(true);
      input.checked = true;
      fire(input, "change");
      fire(input, "change");
      expect(ctx.fill).toHaveBeenCalledTimes(1);
      fire(button, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ ticked: true });
      expect(ctx.announce).toHaveBeenCalledWith("Danke!");
      expect(feedback.hidden).toBe(false);
      expect(button.hidden).toBe(true);
      expect(input.disabled).toBe(true);
      // (Once is enough.)
      fire(button, "click");
      expect(ctx.submit).toHaveBeenCalledTimes(1);
    });

    it("can be submitted without the tick - that is the other outcome", () => {
      const root = element();
      const ctx = context();
      renderChecker(root, props, ctx);
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ ticked: false });
    });

    it("is thanked in the language that is shown, after it was changed", () => {
      const root = element();
      const instance = renderChecker(root, props, context());
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      WORDS.thanks = "Thanks!";
      WORDS.submit = "Submit";
      instance.update(props);
      expect(find(root, ".weft-quiz-feedback-title")?.textContent).toBe("Thanks!");
      expect(find(root, ".weft-quiz-submit")?.textContent).toBe("Submit");
      WORDS.thanks = "Danke!";
      WORDS.submit = "Abschicken";
    });
  } else {
    it("is only a picture: nothing can be ticked or submitted", () => {
      const root = element();
      const ctx = context();
      renderChecker(root, props, ctx);
      const input = find(root, ".weft-quiz-option-input") as HTMLInputElement;
      const button = find(root, ".weft-quiz-submit") as HTMLButtonElement;
      expect(input.tabIndex).toBe(-1);
      expect(button.tabIndex).toBe(-1);
      fire(input, "change");
      fire(button, "click");
      expect(ctx.fill).not.toHaveBeenCalled();
      expect(ctx.submit).not.toHaveBeenCalled();
      expect((find(root, ".weft-quiz-feedback") as HTMLElement).hidden).toBe(true);
    });
  }
});

// ---- the button -------------------------------------------------------------------------------------------------------------------------

describe("the look of a button", () => {
  it("is written as CSS only for what the author set - the stylesheet has the rest", () => {
    expect(buttonLookStyle(undefined)).toBe("");
    expect(buttonLookStyle({})).toBe("");
    expect(buttonLookStyle({ background: "#ff0000" })).toBe("background:#ff0000;");
    expect(buttonLookStyle({ background: null as unknown as string })).toBe("background:transparent;");
    expect(buttonLookStyle({ radius: 1.5 })).toBe("border-radius:1.5cqw;");
    expect(buttonLookStyle({ borderWidth: 0 })).toBe("border:none;");
    expect(buttonLookStyle({ borderWidth: 0.4, borderColor: "#00f" })).toBe("border:0.4cqw solid #00f;--slide-cut-line:#00f;--slide-cut-line-width:0.4cqw;");
    // (A border width without a colour has the button's own colour; a colour alone has no width: none.)
    expect(buttonLookStyle({ borderWidth: 0.2 })).toContain("solid var(--slide-button-bg)");
    expect(buttonLookStyle({ borderColor: "#00f" })).toBe("border:none;");
  });
});

describe.each(MODES)("a button drawn for %s", (mode) => {
  const props = { html: "<p>Los <b>geht's</b></p>", look: "background:#ff0000;" };
  const context = () => ({ mode, text, applyVariables: vi.fn() });

  it("is drawn with its formatted label and its look, can be drawn again, and goes away", () => {
    const root = element();
    const ctx = context();
    const instance = renderButton(root, props, ctx);
    expect(instance.button.className).toContain("weft-block-button-el");
    expect(instance.button.innerHTML).toBe("<p>Los <b>geht's</b></p>");
    expect(instance.button.getAttribute("style")).toContain("background");
    expect(ctx.applyVariables).toHaveBeenCalledTimes(1);
    instance.update({ ...props, html: "<p>Go</p>", look: "" });
    expect(instance.button.innerHTML).toBe("<p>Go</p>");
    expect(ctx.applyVariables).toHaveBeenCalledTimes(2);
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it("says the player's own word where the label has no words", () => {
    const root = element();
    const instance = renderButton(root, { html: "", look: "" }, context());
    expect(instance.button.textContent).toBe("Weiter");
    WORDS.next = "Next";
    instance.update({ html: "", look: "" });
    expect(instance.button.textContent).toBe("Next");
    WORDS.next = "Weiter";
  });

  it("is drawn in a place that has no variables", () => {
    const root = element();
    const instance = renderButton(root, props, { mode, text });
    expect(instance.button.textContent).toBe("Los geht's");
  });

  it(mode === "play" ? "is a real button, which the player adds its listeners to" : "is only a picture, drawn as a div: nothing to focus or press (and html2canvas draws its words)", () => {
    const root = element();
    const instance = renderButton(root, props, context());
    expect(instance.button.tagName).toBe(mode === "play" ? "BUTTON" : "DIV");
    expect(instance.button.getAttribute("type")).toBe(mode === "play" ? "button" : null);
    expect(instance.button.className).toBe(mode === "play" ? "weft-block-button-el" : "weft-block-button-el is-picture");
  });
});

// ---- the text ---------------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a text drawn for %s", (mode) => {
  const props = { html: "<p>Hallo <b>Welt</b></p>", scrollable: true, box: undefined as undefined | Record<string, unknown> };
  const BOX = { fill: "#ffffff", fillOpacity: 0.5, borderColor: "#000000", borderOpacity: 1, borderWidth: 0.2, radius: 1, padding: 2, blur: true };
  const context = () => ({ mode, applyVariables: vi.fn() });

  it("makes the element it is given the text (its words, no box), can be drawn again, and gives it back", () => {
    const root = element();
    root.setAttribute("style", "left:10%;");
    const ctx = context();
    const instance = renderText(root, props as never, ctx);
    expect(root.className).toContain("weft-block-text");
    expect(root.innerHTML).toBe("<p>Hallo <b>Welt</b></p>");
    expect(root.getAttribute("style")).toContain("left:10%");
    expect(ctx.applyVariables).toHaveBeenCalledTimes(1);
    instance.update({ ...props, html: "<p>Hi</p>" } as never);
    expect(root.innerHTML).toBe("<p>Hi</p>");
    expect(ctx.applyVariables).toHaveBeenCalledTimes(2);
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
    expect(root.className).toBe("");
    expect(root.getAttribute("style")).toContain("left:10%");
  });

  it("is drawn in a place that has no variables", () => {
    const root = element();
    renderText(root, props as never, { mode });
    expect(root.textContent).toBe("Hallo Welt");
  });

  it(mode === "play" ? "scrolls where the author wanted it" : "does not scroll: it is only a picture", () => {
    const scrolling = element();
    renderText(scrolling, props as never, context());
    expect(scrolling.classList.contains("is-scrollable")).toBe(mode === "play");
    const fixed = element();
    renderText(fixed, { ...props, scrollable: false } as never, context());
    expect(fixed.classList.contains("is-scrollable")).toBe(false);
  });

  it("has its box on the element itself, with the blur of what is behind it", () => {
    const root = element();
    root.setAttribute("style", "left:10%;");
    renderText(root, { ...props, box: BOX } as never, context());
    const style = root.getAttribute("style") ?? "";
    expect(style).toContain("left:10%");
    expect(style).toContain("color-mix(in srgb,#ffffff 50%,transparent)");
    expect(style).toContain("border-radius:1cqw");
    expect(style).toContain("backdrop-filter:blur(2cqw)");
    expect(style.endsWith(textBoxStyle(BOX as never))).toBe(true);
  });

  it(mode === "play" ? "takes no clicks where it has no words (and no box)" : "is a picture, which takes no clicks anyway", () => {
    const empty = element();
    renderText(empty, { ...props, html: "<p><br></p>" } as never, context());
    expect(empty.classList.contains("is-empty")).toBe(mode === "play");
    const boxed = element();
    renderText(boxed, { ...props, html: "", box: BOX } as never, context());
    expect(boxed.classList.contains("is-empty")).toBe(false);
    const pictured = element();
    renderText(pictured, { ...props, html: '<img src="x.png">' } as never, context());
    expect(pictured.classList.contains("is-empty")).toBe(false);
  });
});

describe("the box of a text", () => {
  it("is nothing without one, and only what is set", () => {
    expect(textBoxStyle(undefined)).toBe("");
    const css = textBoxStyle({ fillOpacity: 0, borderOpacity: 0, borderWidth: 0, radius: 0, padding: 0 } as never);
    expect(css).toBe("box-sizing:border-box;border-radius:0cqw;padding:0cqw;");
  });
});

// ---- the list ---------------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a list drawn for %s", (mode) => {
  const props = {
    items: [
      { id: "a", html: "<p>Eins</p>" },
      { id: "b", html: "<p>Zwei <b>fett</b></p>" },
      { id: "c", html: "<p>Drei</p>" },
    ],
    marker: "dot",
    markerColor: "#ff0000",
    markerSrc: null as string | null,
    markerSize: undefined as number | undefined,
    spacing: 1.5,
  };
  const context = () => ({ mode, applyVariables: vi.fn() });
  const markers = (root: Element) => [...root.querySelectorAll(".weft-list-marker")];

  it("is drawn with its points, each with its mark, the space between them, and can be drawn again and go away", () => {
    const root = element();
    const ctx = context();
    const instance = renderList(root, props as never, ctx);
    const list = find(root, ".weft-list") as HTMLElement;
    expect(list.getAttribute("role")).toBe("list");
    expect(list.getAttribute("style")).toContain("gap:1.5cqw");
    expect([...root.querySelectorAll(".weft-list-item-text")].map((node) => node.innerHTML)).toEqual(["<p>Eins</p>", "<p>Zwei <b>fett</b></p>", "<p>Drei</p>"]);
    expect(markers(root).map((marker) => marker.className)).toEqual(["weft-list-marker is-dot", "weft-list-marker is-dot", "weft-list-marker is-dot"]);
    expect(ctx.applyVariables).toHaveBeenCalledTimes(3);
    expect(Object.keys(instance.rows)).toEqual(["a", "b", "c"]);
    expect(instance.rows.b.getAttribute("role")).toBe("listitem");
    instance.update({ ...props, items: props.items.map((item) => ({ ...item, html: `<p>${item.id}!</p>` })) } as never);
    expect([...root.querySelectorAll(".weft-list-item-text")].map((node) => node.textContent)).toEqual(["a!", "b!", "c!"]);
    expect(ctx.applyVariables).toHaveBeenCalledTimes(6);
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it("is drawn in a place that has no variables", () => {
    const root = element();
    renderList(root, props as never, { mode });
    expect(root.textContent).toBe("EinsZwei fettDrei");
  });

  it("has the colour of a dot, a dash and a number only where it looks like a colour", () => {
    const colour = (marker: string, markerColor: string | null) => {
      const root = element();
      renderList(root, { ...props, marker, markerColor } as never, context());
      return (markers(root)[0] as HTMLElement).getAttribute("style");
    };
    expect(colour("dot", "#ff0000")).toContain("color");
    expect(colour("dash", "#f00")).toContain("color");
    expect(colour("number", "red; background: url(x)")).toBeNull();
    expect(colour("dot", null)).toBeNull();
    expect(colour("image", "#ff0000")).toBeNull();
  });

  it("numbers its points, and draws the author's picture at the size they chose", () => {
    const numbered = element();
    renderList(numbered, { ...props, marker: "number" } as never, context());
    expect(markers(numbered).map((marker) => marker.textContent)).toEqual(["1.", "2.", "3."]);
    const pictured = element();
    renderList(pictured, { ...props, marker: "image", markerSrc: "data:image/png;base64,AAAA", markerSize: 2 } as never, context());
    const picture = find(pictured, ".weft-list-marker.is-image img") as HTMLElement;
    expect(picture.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(picture.getAttribute("style")).toBe("height:2em;vertical-align:-0.680em;");
    // (Without a file there is no picture - nor a dot.)
    const empty = element();
    renderList(empty, { ...props, marker: "image", markerSrc: null } as never, context());
    expect(empty.querySelectorAll("img").length).toBe(0);
  });

  it("is drawn with no space where it has none set, and as an empty list where it has no points", () => {
    const root = element();
    renderList(root, { ...props, spacing: undefined, items: [] } as never, context());
    expect((find(root, ".weft-list") as HTMLElement).getAttribute("style")).toContain("gap:0cqw");
    expect(root.querySelectorAll(".weft-list-item").length).toBe(0);
  });
});

describe("the marks of a list's points", () => {
  // (There is no layout here: the size of a letter is told by the element it stands in - a heading is twice the size of a paragraph.)
  const sizes = { current: { H1: 22, P: 11, SPAN: 11, DIV: 11 } as Record<string, number> };
  const stubbed = () => {
    vi.stubGlobal("getComputedStyle", (node: Element) => ({ fontSize: `${sizes.current[node.tagName] ?? 11}px` }));
    if (!("NodeFilter" in globalThis)) vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
  };
  const props = (marker: string, firstHtml: string) => ({
    items: [
      { id: "a", html: firstHtml },
      { id: "b", html: "<p>Zwei</p>" },
    ],
    marker,
    markerSrc: marker === "image" ? "data:image/png;base64,AAAA" : null,
    spacing: 1,
  });
  const sizeOfMarks = (root: Element) => [...root.querySelectorAll(".weft-list-marker")].map((marker) => (marker as HTMLElement).style.fontSize);
  const attached = () => {
    const root = element();
    document.body.appendChild(root);
    return root;
  };

  it("is as large as the first character of its point - at once where the list is on the page", () => {
    stubbed();
    const root = attached();
    renderList(root, props("dot", "<h1>Gross</h1>") as never, { mode: "play" });
    expect(sizeOfMarks(root)).toEqual(["2em", ""]);
    root.remove();
    vi.unstubAllGlobals();
  });

  it("is made again when the words change", () => {
    stubbed();
    const root = attached();
    const instance = renderList(root, props("number", "<h1>Gross</h1>") as never, { mode: "play" });
    instance.update(props("number", "<p>Klein</p>") as never);
    expect(sizeOfMarks(root)).toEqual(["", ""]);
    instance.update(props("number", "<h1>Gross</h1>") as never);
    expect(sizeOfMarks(root)).toEqual(["2em", ""]);
    root.remove();
    vi.unstubAllGlobals();
  });

  it("is the same size for every picture, whatever the first character looks like", () => {
    stubbed();
    const root = attached();
    renderList(root, props("image", "<h1>Gross</h1>") as never, { mode: "play" });
    expect(sizeOfMarks(root)).toEqual(["", ""]);
    root.remove();
    vi.unstubAllGlobals();
  });

  it("is fitted again once the fonts have come (the page is put on the screen right after the list is drawn) - and no more once it is gone", () => {
    vi.useFakeTimers();
    stubbed();
    const root = attached();
    // (Drawn while the heading still has the size of a paragraph: the font is not there yet.)
    sizes.current = { H1: 11, P: 11, SPAN: 11, DIV: 11 };
    const instance = renderList(root, props("dot", "<h1>Gross</h1>") as never, { mode: "play" });
    expect(sizeOfMarks(root)).toEqual(["", ""]);
    sizes.current = { H1: 22, P: 11, SPAN: 11, DIV: 11 };
    vi.advanceTimersByTime(400);
    expect(sizeOfMarks(root)).toEqual(["2em", ""]);
    // A list that has gone is not looked at again.
    const gone = renderList(attached(), props("dot", "<h1>Gross</h1>") as never, { mode: "play" });
    const calls = vi.fn(() => ({ fontSize: "11px" }));
    vi.stubGlobal("getComputedStyle", calls);
    gone.destroy();
    vi.advanceTimersByTime(400);
    expect(calls).not.toHaveBeenCalled();
    instance.destroy();
    root.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    sizes.current = { H1: 22, P: 11, SPAN: 11, DIV: 11 };
  });
});

// ---- the gap text -----------------------------------------------------------------------------------------------------------------------

describe("how an answer of a gap text is judged", () => {
  it("is right when it is one of the answers - spaces never count, capital letters only when asked for", () => {
    expect(clozeIsRight("berlin", ["Berlin"], false, 0)).toBe(true);
    expect(clozeIsRight("berlin", ["Berlin"], true, 0)).toBe(false);
    expect(clozeIsRight(" New  York ", ["NewYork"], false, 0)).toBe(true);
    expect(clozeIsRight("Pariz", ["Paris", "Pariz"], true, 0)).toBe(true);
    expect(clozeIsRight("", ["Berlin"], false, 0)).toBe(false);
  });

  it("puts up with as many wrong characters as the tolerance says - and with none in a very short answer", () => {
    expect(clozeIsRight("Berlim", ["Berlin"], false, 1)).toBe(true);
    expect(clozeIsRight("Berlmm", ["Berlin"], false, 1)).toBe(false);
    expect(clozeIsRight("Berlmm", ["Berlin"], false, 2)).toBe(true);
    // (An answer of two characters with one allowed slip: "Ra" is another word, not a typo of "Ro" - one of three is.)
    expect(clozeIsRight("Ra", ["Ro"], false, 1)).toBe(false);
    expect(clozeIsRight("Ram", ["Rom"], false, 1)).toBe(true);
    expect(clozeIsRight("Ro ", ["Ro"], false, 1)).toBe(true);
  });
});

describe.each(MODES)("a gap text drawn for %s", (mode) => {
  const props = { html: "<p>Die Hauptstadt ist [[Berlin]] und [[Paris|Pariz]].</p>", caseSensitive: false, tolerance: 0 };
  const context = () => ({ mode, text, textWith, icons: ICONS, applyVariables: vi.fn(), fill: vi.fn(), submit: vi.fn(), announce: vi.fn() });
  const inputs = (root: Element) => [...root.querySelectorAll(".weft-cloze-input")] as HTMLInputElement[];
  const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    fire(input, "input");
  };

  it("is drawn with a field for every blank (as wide as its longest answer, named for whoever cannot see it), the button, can be drawn again, and goes away", () => {
    const root = element();
    const ctx = context();
    const instance = renderCloze(root, props, ctx);
    expect(root.textContent).toContain("Die Hauptstadt ist ");
    expect(root.textContent).not.toContain("[[");
    expect(inputs(root).map((input) => input.getAttribute("aria-label"))).toEqual(["Lücke 1 von 2", "Lücke 2 von 2"]);
    expect(inputs(root).map((input) => input.getAttribute("style"))).toEqual(["width:8ch;", "width:7ch;"]);
    expect(find(root, ".weft-quiz-submit")?.textContent).toBe("Abschicken");
    expect((find(root, ".weft-quiz-feedback") as HTMLElement).hidden).toBe(true);
    expect(ctx.applyVariables).toHaveBeenCalledTimes(1);
    instance.update({ ...props, html: "<p>[[eins]] Neu</p>" });
    expect(inputs(root).length).toBe(1);
    expect(root.textContent).toContain("Neu");
    expect(ctx.applyVariables).toHaveBeenCalledTimes(2);
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it("is drawn in a place that has no variables, and without blanks it is just its words", () => {
    const root = element();
    renderCloze(root, { ...props, html: "<p>Nichts</p>" }, { mode, text, textWith, icons: ICONS, fill: vi.fn(), submit: vi.fn(), announce: vi.fn() });
    expect(inputs(root).length).toBe(0);
    expect(root.textContent).toContain("Nichts");
  });

  it("does not take a marker with formatting in the middle of it for a blank", () => {
    const root = element();
    renderCloze(root, { ...props, html: "<p>[[Ber<b>lin</b>]] und [[ok]]</p>" }, context());
    expect(inputs(root).length).toBe(1);
  });

  if (mode === "play") {
    it("tells the first letter typed once, and keeps what was typed when the language changes", () => {
      const root = element();
      const ctx = context();
      const instance = renderCloze(root, props, ctx);
      type(inputs(root)[0], "Ber");
      type(inputs(root)[0], "Berl");
      expect(ctx.fill).toHaveBeenCalledTimes(1);
      instance.update({ ...props, html: "<p>Anders [[Berlin]] und [[Paris]]</p>" });
      expect(inputs(root)[0].value).toBe("Berl");
    });

    it("judges every blank when it is submitted, marks them, tells the place what was right, and thanks the right answer", () => {
      const root = element();
      const ctx = context();
      renderCloze(root, props, ctx);
      type(inputs(root)[0], "berlin");
      type(inputs(root)[1], "Pariz");
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ blanks: [{ key: "Berlin", right: true }, { key: "Paris|Pariz", right: true }], allRight: true });
      expect(inputs(root).map((input) => input.className)).toEqual(["weft-cloze-input is-correct", "weft-cloze-input is-correct"]);
      expect(inputs(root).every((input) => input.disabled)).toBe(true);
      expect([...root.querySelectorAll(".weft-cloze-mark")].map((mark) => mark.textContent)).toEqual(["✓", "✓"]);
      const feedback = find(root, ".weft-quiz-feedback") as HTMLElement;
      expect(feedback.hidden).toBe(false);
      expect(feedback.className).toBe("weft-quiz-feedback is-correct");
      expect(feedback.textContent).toBe("Richtig");
      expect(find(root, ".weft-quiz-feedback-icon")?.innerHTML).toContain("ok");
      expect((find(root, ".weft-quiz-submit") as HTMLButtonElement).hidden).toBe(true);
      expect(ctx.announce).toHaveBeenCalledWith("Richtig");
    });

    it("is wrong when one blank is - and says which", () => {
      const root = element();
      const ctx = context();
      renderCloze(root, props, ctx);
      type(inputs(root)[0], "Berlin");
      type(inputs(root)[1], "Rom");
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ blanks: [{ key: "Berlin", right: true }, { key: "Paris|Pariz", right: false }], allRight: false });
      expect(inputs(root)[1].getAttribute("aria-invalid")).toBe("true");
      expect(inputs(root)[1].className).toBe("weft-cloze-input is-incorrect");
      expect((find(root, ".weft-quiz-feedback") as HTMLElement).className).toBe("weft-quiz-feedback is-incorrect");
      expect(find(root, ".weft-quiz-feedback")?.textContent).toBe("Falsch");
    });

    it("is not right without any blank - there is nothing that was answered", () => {
      const root = element();
      const ctx = context();
      renderCloze(root, { ...props, html: "<p>Nichts</p>" }, ctx);
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ blanks: [], allRight: false });
    });

    it("holds an empty answer wrong, and judges by the case and the tolerance it is given", () => {
      const strict = element();
      const ctx = context();
      renderCloze(strict, { ...props, caseSensitive: true }, ctx);
      type(inputs(strict)[0], "berlin");
      fire(find(strict, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ blanks: [{ key: "Berlin", right: false }, { key: "Paris|Pariz", right: false }], allRight: false });
      const loose = element();
      const ctx2 = context();
      renderCloze(loose, { ...props, tolerance: 1 }, ctx2);
      type(inputs(loose)[0], "Berlim");
      type(inputs(loose)[1], "Parix");
      fire(find(loose, ".weft-quiz-submit") as Element, "click");
      expect(ctx2.submit).toHaveBeenCalledWith({ blanks: [{ key: "Berlin", right: true }, { key: "Paris|Pariz", right: true }], allRight: true });
    });

    it("is not changed by another language once it was submitted - only the word of the feedback is", () => {
      const root = element();
      const instance = renderCloze(root, props, context());
      type(inputs(root)[0], "Berlin");
      type(inputs(root)[1], "Paris");
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      WORDS.correct = "Correct";
      instance.update({ ...props, html: "<p>Andere Wörter [[x]]</p>" });
      expect(find(root, ".weft-quiz-feedback")?.textContent).toBe("Correct");
      expect(inputs(root).length).toBe(2);
      expect(inputs(root)[0].value).toBe("Berlin");
      WORDS.correct = "Richtig";
    });
  } else {
    it("is only a picture of the empty fields and the button: nothing to write in or press", () => {
      const root = element();
      const ctx = context();
      renderCloze(root, props, ctx);
      expect(inputs(root).every((input) => input.readOnly && input.getAttribute("tabindex") === "-1")).toBe(true);
      const button = find(root, ".weft-quiz-submit") as HTMLButtonElement;
      expect(button.getAttribute("tabindex")).toBe("-1");
      type(inputs(root)[0], "x");
      fire(button, "click");
      expect(ctx.fill).not.toHaveBeenCalled();
      expect(ctx.submit).not.toHaveBeenCalled();
      expect((find(root, ".weft-cloze") as HTMLElement).className).toBe("weft-cloze is-picture");
    });
  }
});

// ---- the quiz ---------------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a quiz drawn for %s", (mode) => {
  const props = {
    id: "q1",
    question: "<p>Welche sind <b>richtig</b>?</p>",
    options: [
      { id: "a", html: "<p>Eins</p>" },
      { id: "b", html: "<p>Zwei</p>" },
      { id: "c", html: "<p>Drei</p>" },
    ],
    correctOptionIds: ["a", "c"],
    open: false,
    explanation: "Weil\nso.",
    marked: ["a", "c"],
  };
  const context = () => ({ mode, text, icons: ICONS, applyVariables: vi.fn(), fill: vi.fn(), submit: vi.fn(), announce: vi.fn() });
  const boxes = (root: Element) => [...root.querySelectorAll(".weft-quiz-option-input")] as HTMLInputElement[];
  const tick = (input: HTMLInputElement, on = true) => {
    input.checked = on;
    fire(input, "change");
  };

  it("is drawn with its question, an answer card with two boxes each, the button, can be drawn again, and goes away", () => {
    const root = element();
    const ctx = context();
    const instance = renderQuiz(root, props, ctx);
    expect(find(root, ".weft-quiz-question")?.innerHTML).toBe("<p>Welche sind <b>richtig</b>?</p>");
    expect(find(root, ".weft-quiz-question")?.id).toBe("weft-question-q1");
    expect(find(root, ".weft-quiz-options")?.getAttribute("aria-labelledby")).toBe("weft-question-q1");
    expect([...root.querySelectorAll(".weft-quiz-option-text")].map((node) => node.textContent)).toEqual(["Eins", "Zwei", "Drei"]);
    expect(boxes(root).map((box) => box.getAttribute("value"))).toEqual(["a", "b", "c"]);
    expect(boxes(root).every((box) => box.getAttribute("name") === "opt-q1")).toBe(true);
    expect(root.querySelectorAll(".weft-quiz-option-checkbox-icon-unchecked").length).toBe(3);
    expect(find(root, ".weft-quiz-option-checkbox-icon-checked")?.innerHTML).toContain("checked");
    expect(find(root, ".weft-quiz-submit")?.textContent).toBe("Abschicken");
    expect((find(root, ".weft-quiz-feedback") as HTMLElement).hidden).toBe(true);
    expect((find(root, ".weft-quiz-explanation") as HTMLElement).hidden).toBe(true);
    expect(ctx.applyVariables).toHaveBeenCalledTimes(4);
    instance.update({ ...props, question: "<p>Neu</p>", options: [{ id: "a", html: "<p>Nur</p>" }, ...props.options.slice(1)] });
    expect(find(root, ".weft-quiz-question")?.textContent).toBe("Neu");
    expect(root.querySelectorAll(".weft-quiz-option-text")[0].textContent).toBe("Nur");
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it("has round buttons of one group where only one answer can be picked - but not for an open question", () => {
    const types = (extra: object) => {
      const root = element();
      renderQuiz(root, { ...props, ...extra }, context());
      return boxes(root).map((box) => box.getAttribute("type"));
    };
    expect(types({})).toEqual(["checkbox", "checkbox", "checkbox"]);
    expect(types({ single: false })).toEqual(["checkbox", "checkbox", "checkbox"]);
    expect(types({ single: true })).toEqual(["radio", "radio", "radio"]);
    expect(types({ single: true, open: true })).toEqual(["checkbox", "checkbox", "checkbox"]);
    const root = element();
    renderQuiz(root, { ...props, single: true }, context());
    expect(boxes(root).every((box) => box.getAttribute("name") === "opt-q1")).toBe(true);
  });

  it("shows the submit button as it is where it is only a picture, even for a required task", () => {
    const root = element();
    const instance = renderQuiz(root, { ...props, required: true }, context());
    const button = find(root, ".weft-quiz-submit") as HTMLButtonElement;
    expect(!!button.disabled).toBe(mode === "play");
    // (Nor when it is drawn again.)
    instance.update({ ...props, required: true });
    expect(!!button.disabled).toBe(mode === "play");
  });

  it("has round icons where only one answer can be picked - when the place gives them, else the boxes'", () => {
    const icons = { ...ICONS, radioUnchecked: "radio-off", radioChecked: "radio-on" };
    const iconsOf = (extra: object, set: typeof icons | typeof ICONS) => {
      const root = element();
      renderQuiz(root, { ...props, ...extra }, { ...context(), icons: set });
      return [[...root.querySelectorAll(".weft-quiz-option-checkbox-icon-unchecked")], [...root.querySelectorAll(".weft-quiz-option-checkbox-icon-checked")]].map((nodes) => [...new Set(nodes.map((node) => node.innerHTML.replace(/<svg id=["']([a-z-]+)["'][^>]*>(<\/svg>)?/, "$1")))]);
    };
    expect(iconsOf({ single: true }, icons)).toEqual([["radio-off"], ["radio-on"]]);
    expect(iconsOf({}, icons)).toEqual([["unchecked"], ["checked"]]);
    expect(iconsOf({ single: true }, ICONS)).toEqual([["unchecked"], ["checked"]]);
    expect(iconsOf({ single: true, open: true }, icons)).toEqual([["unchecked"], ["checked"]]);
  });

  it("keeps the place of an answer a script took away, empty and not to be picked - and gives it back", () => {
    const root = element();
    const instance = renderQuiz(root, { ...props, hiddenOptionIds: ["b"] }, context());
    const labels = () => [...root.querySelectorAll(".weft-quiz-option")] as HTMLElement[];
    expect(labels().map((label) => label.style.visibility)).toEqual(["", "hidden", ""]);
    expect(labels().map((label) => label.getAttribute("aria-hidden"))).toEqual([null, "true", null]);
    expect(boxes(root).map((box) => box.disabled)).toEqual([false, true, false]);
    expect(labels().length).toBe(3);
    instance.update({ ...props, hiddenOptionIds: ["a", "c"] });
    expect(labels().map((label) => label.style.visibility)).toEqual(["hidden", "", "hidden"]);
    expect(boxes(root).map((box) => box.disabled)).toEqual([true, false, true]);
    instance.update({ ...props, hiddenOptionIds: [] });
    expect(labels().map((label) => label.style.visibility)).toEqual(["", "", ""]);
    expect(labels().map((label) => label.getAttribute("aria-hidden"))).toEqual([null, null, null]);
    expect(boxes(root).every((box) => !box.disabled)).toBe(true);
  });

  if (mode === "play") {
    describe("as a required task", () => {
      const submitButton = (root: Element) => find(root, ".weft-quiz-submit") as HTMLButtonElement;
      const pick = (root: Element, index: number, on = true) => {
        const input = boxes(root)[index];
        input.checked = on;
        fire(input, "change");
      };

      it("cannot be submitted before an answer is picked: the button waits, is free once one is picked, and waits again when it is taken back", () => {
        const root = element();
        renderQuiz(root, { ...props, required: true }, context());
        expect(!!submitButton(root).disabled).toBe(true);
        pick(root, 1);
        expect(!!submitButton(root).disabled).toBe(false);
        pick(root, 1, false);
        expect(!!submitButton(root).disabled).toBe(true);
        pick(root, 0);
        pick(root, 2);
        expect(!!submitButton(root).disabled).toBe(false);
      });

      it("is submitted as any quiz once one is picked", () => {
        const root = element();
        const ctx = context();
        renderQuiz(root, { ...props, required: true }, ctx);
        expect(!!submitButton(root).disabled).toBe(true);
        pick(root, 0);
        pick(root, 2);
        fire(submitButton(root), "click");
        expect(ctx.submit).toHaveBeenCalledWith({ ticked: ["a", "c"], correct: true });
      });

      it("is not held where it is not required, or where nothing can be picked (no answers, all taken away)", () => {
        const waiting = (extra: object) => {
          const root = element();
          renderQuiz(root, { ...props, ...extra }, context());
          return !!submitButton(root).disabled;
        };
        expect(waiting({})).toBe(false);
        expect(waiting({ required: false })).toBe(false);
        expect(waiting({ required: true })).toBe(true);
        expect(waiting({ required: true, options: [], correctOptionIds: [] })).toBe(false);
        expect(waiting({ required: true, hiddenOptionIds: ["a", "b", "c"] })).toBe(false);
      });

      it("waits again when the answer that was picked is taken away by a script", () => {
        const root = element();
        const instance = renderQuiz(root, { ...props, required: true }, context());
        pick(root, 0);
        expect(!!submitButton(root).disabled).toBe(false);
        instance.update({ ...props, required: true, hiddenOptionIds: ["a"] });
        expect(!!submitButton(root).disabled).toBe(true);
        pick(root, 1);
        expect(!!submitButton(root).disabled).toBe(false);
      });

      it("holds a round-button quiz and an open question the same way", () => {
        for (const extra of [{ single: true }, { open: true, correctOptionIds: [] }]) {
          const root = element();
          renderQuiz(root, { ...props, ...extra, required: true }, context());
          expect(!!submitButton(root).disabled).toBe(true);
          pick(root, 0);
          expect(!!submitButton(root).disabled).toBe(false);
        }
      });
    });

    it("takes an answer back that is ticked when a script takes it away, and does not count it", () => {
      const root = element();
      const ctx = context();
      const instance = renderQuiz(root, props, ctx);
      tick(boxes(root)[0]);
      tick(boxes(root)[2]);
      instance.update({ ...props, hiddenOptionIds: ["c"] });
      expect(boxes(root).map((box) => !!box.checked)).toEqual([true, false, false]);
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ ticked: ["a"], correct: false });
      // (An answer taken away after the submit stays locked; one given back stays locked too.)
      instance.update({ ...props, hiddenOptionIds: [] });
      expect(boxes(root).every((box) => box.disabled)).toBe(true);
    });
  }

  it("is drawn in a place that has no variables", () => {
    const root = element();
    renderQuiz(root, props, { mode, text, icons: ICONS, fill: vi.fn(), submit: vi.fn(), announce: vi.fn() });
    expect(find(root, ".weft-quiz-question")?.textContent).toBe("Welche sind richtig?");
  });

  if (mode === "play") {
    it("tells the first answer ticked once", () => {
      const root = element();
      const ctx = context();
      renderQuiz(root, props, ctx);
      tick(boxes(root)[0]);
      tick(boxes(root)[1]);
      expect(ctx.fill).toHaveBeenCalledTimes(1);
    });

    it("is right when exactly the right answers are ticked: the place is told what was ticked, the answers are locked, the feedback replaces the button", () => {
      const root = element();
      const ctx = context();
      renderQuiz(root, props, ctx);
      tick(boxes(root)[2]);
      tick(boxes(root)[0]);
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ ticked: ["a", "c"], correct: true });
      expect(boxes(root).every((box) => box.disabled)).toBe(true);
      const feedback = find(root, ".weft-quiz-feedback") as HTMLElement;
      expect(feedback.hidden).toBe(false);
      expect(feedback.className).toBe("weft-quiz-feedback is-correct");
      expect(find(root, ".weft-quiz-feedback-title")?.textContent).toBe("Richtig");
      expect(find(root, ".weft-quiz-feedback-icon")?.innerHTML).toContain("ok");
      expect((find(root, ".weft-quiz-submit") as HTMLButtonElement).hidden).toBe(true);
      const explanation = find(root, ".weft-quiz-explanation") as HTMLElement;
      expect(explanation.hidden).toBe(false);
      expect(explanation.textContent).toBe("Weil\nso.");
      expect(ctx.announce).toHaveBeenCalledWith("Richtig");
    });

    it("is wrong when as many answers are ticked as are right, but not the right ones", () => {
      const root = element();
      const ctx = context();
      renderQuiz(root, props, ctx);
      tick(boxes(root)[0]);
      tick(boxes(root)[1]);
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ ticked: ["a", "b"], correct: false });
    });

    it("is wrong with a right answer missing, with one too many - and with nothing ticked", () => {
      const submitted = (ticks: number[]) => {
        const root = element();
        const ctx = context();
        renderQuiz(root, props, ctx);
        ticks.forEach((index) => tick(boxes(root)[index]));
        fire(find(root, ".weft-quiz-submit") as Element, "click");
        return { ctx, root };
      };
      expect(submitted([0]).ctx.submit).toHaveBeenCalledWith({ ticked: ["a"], correct: false });
      expect(submitted([0, 1, 2]).ctx.submit).toHaveBeenCalledWith({ ticked: ["a", "b", "c"], correct: false });
      const none = submitted([]);
      expect(none.ctx.submit).toHaveBeenCalledWith({ ticked: [], correct: false });
      expect((find(none.root, ".weft-quiz-feedback") as HTMLElement).className).toBe("weft-quiz-feedback is-incorrect");
      expect(find(none.root, ".weft-quiz-feedback-title")?.textContent).toBe("Falsch");
    });

    it("is thanked, not judged, when it is an open question - whatever is ticked", () => {
      const root = element();
      const ctx = context();
      renderQuiz(root, { ...props, open: true, correctOptionIds: [] }, ctx);
      tick(boxes(root)[1]);
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ ticked: ["b"], correct: true });
      expect((find(root, ".weft-quiz-feedback") as HTMLElement).className).toBe("weft-quiz-feedback is-thanks");
      expect(find(root, ".weft-quiz-feedback-title")?.textContent).toBe("Danke!");
    });

    it("shows no explanation where there is none", () => {
      const root = element();
      renderQuiz(root, { ...props, explanation: "" }, context());
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect((find(root, ".weft-quiz-explanation") as HTMLElement).hidden).toBe(true);
    });

    it("keeps what was ticked and submitted when the language changes - and tells the feedback and the explanation in the new one", () => {
      const root = element();
      const instance = renderQuiz(root, props, context());
      tick(boxes(root)[0]);
      tick(boxes(root)[2]);
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      WORDS.correct = "Correct";
      instance.update({ ...props, question: "<p>English?</p>", explanation: "Because." });
      expect(find(root, ".weft-quiz-feedback-title")?.textContent).toBe("Correct");
      expect(find(root, ".weft-quiz-explanation")?.textContent).toBe("Because.");
      expect(find(root, ".weft-quiz-question")?.textContent).toBe("English?");
      expect(boxes(root).map((box) => !!box.checked)).toEqual([true, false, true]);
      WORDS.correct = "Richtig";
    });

    it("is changed in the language before it is submitted: the words only", () => {
      const root = element();
      const instance = renderQuiz(root, props, context());
      tick(boxes(root)[1]);
      instance.update({ ...props, question: "<p>Anders</p>" });
      expect((find(root, ".weft-quiz-explanation") as HTMLElement).hidden).toBe(true);
      expect(boxes(root).map((box) => !!box.checked)).toEqual([false, true, false]);
    });
  } else {
    it("is only a picture: the answers it was told stand ticked, nothing can be ticked or pressed", () => {
      const root = element();
      const ctx = context();
      renderQuiz(root, props, ctx);
      expect(boxes(root).map((box) => box.hasAttribute("checked"))).toEqual([true, false, true]);
      expect(boxes(root).every((box) => box.getAttribute("tabindex") === "-1")).toBe(true);
      const button = find(root, ".weft-quiz-submit") as HTMLButtonElement;
      expect(button.getAttribute("tabindex")).toBe("-1");
      fire(button, "click");
      tick(boxes(root)[1]);
      expect(ctx.fill).not.toHaveBeenCalled();
      expect(ctx.submit).not.toHaveBeenCalled();
    });

    it("stands with no answer ticked where it was told none (a PDF does not give the answers away)", () => {
      const root = element();
      renderQuiz(root, { ...props, marked: [] }, context());
      expect(boxes(root).some((box) => box.hasAttribute("checked"))).toBe(false);
    });
  }
});

// ---- the revealer -----------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a revealer drawn for %s", (mode) => {
  const props = {
    id: "r1",
    size: 4.5,
    x: 20,
    iconSvg: "<svg id='icon'></svg>",
    signColor: "#ffffff",
    color: "#3b82f6",
    title: "Titel",
    body: "Text\nmit Zeilen",
    imageSrc: "data:image/png;base64,AAAA" as string | null,
    imageAlt: "Ein Bild",
    windowStyle: "dark" as "dark" | "light",
    button: { text: "Mehr" } as { text: string } | null,
    open: false,
  };
  const context = () => ({ mode, text, opened: vi.fn(), announce: vi.fn() });
  const panel = (root: Element) => find(root, ".weft-revealer-panel") as HTMLElement;

  it("is drawn as the icon and a window that is shut, takes the size of the icon, can be drawn again, and gives the place back", () => {
    const root = element();
    root.setAttribute("style", "left:20%;");
    const instance = renderRevealer(root, props, context());
    expect(root.className).toContain("weft-block-revealer");
    expect(root.getAttribute("style")).toContain("width:4.5cqw");
    expect(root.getAttribute("style")).toContain("height:4.5cqw");
    expect(find(root, ".weft-revealer-icon svg")?.getAttribute("id")).toBe("icon");
    expect(panel(root).hidden).toBe(true);
    expect(panel(root).className).toContain("is-dark");
    expect(find(root, ".weft-revealer-title")?.textContent).toBe("Titel");
    expect(find(root, ".weft-revealer-text")?.textContent).toBe("Text\nmit Zeilen");
    expect(find(root, ".weft-revealer-image")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(find(root, ".weft-revealer-image")?.getAttribute("alt")).toBe("Ein Bild");
    expect(find(root, ".weft-revealer-button")?.textContent).toBe("Mehr");
    expect((find(root, ".weft-revealer-button") as HTMLElement).getAttribute("style")).toContain("background");
    expect(instance.button).toBe(find(root, ".weft-revealer-button"));
    instance.update({ ...props, title: "Neu", body: "", imageAlt: "Anders", button: { text: "Los" } });
    expect(find(root, ".weft-revealer-title")?.textContent).toBe("Neu");
    expect((find(root, ".weft-revealer-text") as HTMLElement).hidden).toBe(true);
    expect(find(root, ".weft-revealer-image")?.getAttribute("alt")).toBe("Anders");
    expect(find(root, ".weft-revealer-button")?.textContent).toBe("Los");
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
    expect(root.className).toBe("");
    expect(root.getAttribute("style")).toContain("left:20%");
    expect(root.getAttribute("style")).not.toContain("cqw");
  });

  it("has no picture and no button where it was told none, and the light window where it was told so", () => {
    const root = element();
    renderRevealer(root, { ...props, imageSrc: null, button: null, windowStyle: "light" }, context());
    expect(find(root, ".weft-revealer-image")).toBeNull();
    expect(find(root, ".weft-revealer-button")).toBeNull();
    expect(find(root, ".weft-revealer-actions")).toBeNull();
    expect(panel(root).className).toContain("is-light");
  });

  it("shows the heading beside the shut icon where it is told to, on a plate in the window's colours", () => {
    const without = element();
    renderRevealer(without, props, context());
    expect(find(without, ".weft-revealer-label")).toBeNull();
    const root = element();
    const instance = renderRevealer(root, { ...props, windowStyle: "light", showTitle: true }, context());
    const label = find(root, ".weft-revealer-label") as HTMLElement;
    expect(label.textContent).toBe("Titel");
    expect(label.className).toContain("is-light");
    expect(label.getAttribute("aria-hidden")).toBe("true");
    instance.update({ ...props, showTitle: true, title: "Title" });
    expect(label.textContent).toBe("Title");
    instance.update({ ...props, showTitle: true, title: " " });
    expect(label.hidden).toBe(true);
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it("turns the plate with the heading to the left of the icon only where it would leave the slide", () => {
    // The icon is 45 pixels wide (4.5cqw), the plate 200 pixels: 20cqw.
    const original = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, "offsetWidth");
    Object.defineProperty(window.HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains("weft-revealer-label") ? 200 : 45;
      },
    });
    const label = (x: number) => {
      const root = element();
      renderRevealer(root, { ...props, x, showTitle: true }, context());
      return find(root, ".weft-revealer-label") as HTMLElement;
    };
    const far = label(60);
    const near = label(90);
    if (original) Object.defineProperty(window.HTMLElement.prototype, "offsetWidth", original);
    else delete (window.HTMLElement.prototype as unknown as Record<string, unknown>).offsetWidth;
    expect(far.classList.contains("is-right")).toBe(false);
    expect(near.classList.contains("is-right")).toBe(true);
  });

  it("puts the window to the left of the icon near the right edge of the slide - and only there", () => {
    const near = element();
    renderRevealer(near, { ...props, x: 92, open: true }, context());
    const far = element();
    renderRevealer(far, { ...props, x: 20, open: true }, context());
    if (mode === "play") {
      (find(near, ".weft-revealer-icon") as HTMLElement).click();
      (find(far, ".weft-revealer-icon") as HTMLElement).click();
    }
    expect(panel(near).classList.contains("is-right")).toBe(true);
    expect(panel(far).classList.contains("is-right")).toBe(false);
  });

  if (mode === "play") {
    it("is a button that opens the window and tells the place, and closes it again", () => {
      const root = element();
      const ctx = context();
      renderRevealer(root, props, ctx);
      const icon = find(root, ".weft-revealer-icon") as HTMLButtonElement;
      expect(icon.tagName).toBe("BUTTON");
      expect(icon.getAttribute("aria-expanded")).toBe("false");
      expect(icon.getAttribute("aria-controls")).toBe("weft-revealer-r1");
      expect(icon.getAttribute("aria-label")).toBe("Öffnen: Titel");
      expect(panel(root).id).toBe("weft-revealer-r1");
      expect(panel(root).getAttribute("role")).toBe("region");
      expect(panel(root).getAttribute("aria-label")).toBe("Titel");
      expect(find(root, ".weft-revealer-close")?.getAttribute("aria-label")).toBe("Schließen");
      icon.click();
      expect(panel(root).hidden).toBe(false);
      expect(icon.getAttribute("aria-expanded")).toBe("true");
      expect(root.classList.contains("is-open")).toBe(true);
      expect(ctx.opened).toHaveBeenCalledTimes(1);
      expect(ctx.announce).toHaveBeenCalledWith("Titel. Text\nmit Zeilen");
      icon.click();
      expect(panel(root).hidden).toBe(true);
      expect(root.classList.contains("is-open")).toBe(false);
      expect(ctx.opened).toHaveBeenCalledTimes(1);
    });

    it("is opened by a click on the heading beside the icon as well", () => {
      const root = element();
      const ctx = context();
      renderRevealer(root, { ...props, showTitle: true }, ctx);
      (find(root, ".weft-revealer-label") as HTMLElement).click();
      expect(panel(root).hidden).toBe(false);
      expect(ctx.opened).toHaveBeenCalledTimes(1);
    });

    it("is closed by its x and by Escape, and opened by a trigger without the place being told it was a click", () => {
      const root = element();
      const ctx = context();
      const instance = renderRevealer(root, props, ctx);
      instance.open();
      expect(panel(root).hidden).toBe(false);
      expect(ctx.opened).not.toHaveBeenCalled();
      (find(root, ".weft-revealer-close") as HTMLElement).click();
      expect(panel(root).hidden).toBe(true);
      instance.open();
      fire(root, "keydown");
      expect(panel(root).hidden).toBe(false);
      const escape = new window.Event("keydown", { bubbles: true, cancelable: true });
      Object.assign(escape, { key: "Escape" });
      root.dispatchEvent(escape);
      expect(panel(root).hidden).toBe(true);
      instance.open();
      instance.close();
      expect(panel(root).hidden).toBe(true);
    });

    it("keeps the window open and in the language that is shown when the words change", () => {
      const root = element();
      const instance = renderRevealer(root, props, context());
      instance.open();
      instance.update({ ...props, title: "Title" });
      expect(panel(root).hidden).toBe(false);
      expect(find(root, ".weft-revealer-icon")?.getAttribute("aria-label")).toBe("Öffnen: Title");
    });
  } else {
    it("is only a picture: the icon is not a button, nothing can be focused, and the window stands open only where it was told to", () => {
      const root = element();
      const ctx = context();
      renderRevealer(root, props, ctx);
      const icon = find(root, ".weft-revealer-icon") as HTMLElement;
      expect(icon.tagName).toBe("DIV");
      expect(icon.className).toContain("is-picture");
      expect(icon.getAttribute("aria-expanded")).toBeNull();
      expect(panel(root).hidden).toBe(true);
      expect(panel(root).className).toContain("is-picture");
      icon.click();
      expect(ctx.opened).not.toHaveBeenCalled();
      expect(panel(root).hidden).toBe(true);
      const shown = element();
      renderRevealer(shown, { ...props, open: true }, context());
      expect(panel(shown).hidden).toBe(false);
      expect(shown.classList.contains("is-open")).toBe(true);
      expect(find(shown, ".weft-revealer-close")?.getAttribute("tabindex")).toBe("-1");
      expect(find(shown, ".weft-revealer-button")?.getAttribute("tabindex")).toBe("-1");
    });
  }
});

describe("the window of a revealer, which has to stay on the slide", () => {
  const props = { id: "r2", size: 4.5, x: 20, iconSvg: "<svg></svg>", signColor: "#fff", color: "#3b82f6", title: "T", body: "B", imageSrc: null, imageAlt: "", windowStyle: "dark" as const, button: null, open: true };
  const rect = (bottom: number) => () => ({ left: 0, top: 0, right: 0, width: 0, height: 0, x: 0, y: 0, bottom, toJSON: () => ({}) });

  it("is moved up as far as it needs to when it would leave the slide at the bottom - on the canvas, where the slide is around the block", () => {
    const stage = element();
    stage.className = "weft-stage-edit";
    document.body.appendChild(stage);
    const root = element();
    stage.appendChild(root);
    stage.getBoundingClientRect = rect(100) as never;
    const originalPanel = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, "getBoundingClientRect");
    Object.defineProperty(window.HTMLElement.prototype, "getBoundingClientRect", { configurable: true, value: rect(139) });
    stage.getBoundingClientRect = rect(100) as never;
    renderRevealer(root, props, { mode: "edit", text, opened: vi.fn(), announce: vi.fn() });
    expect((find(root, ".weft-revealer-panel") as HTMLElement).getAttribute("style")).toContain("top:calc(-1.4cqw - 39px)");
    if (originalPanel) Object.defineProperty(window.HTMLElement.prototype, "getBoundingClientRect", originalPanel);
    else delete (window.HTMLElement.prototype as unknown as Record<string, unknown>).getBoundingClientRect;
    stage.remove();
  });

  it("stays where it is when it fits", () => {
    const stage = element();
    stage.className = "weft-stage-edit";
    document.body.appendChild(stage);
    const root = element();
    stage.appendChild(root);
    renderRevealer(root, props, { mode: "edit", text, opened: vi.fn(), announce: vi.fn() });
    expect((find(root, ".weft-revealer-panel") as HTMLElement).getAttribute("style") ?? "").not.toContain("calc");
    stage.remove();
  });
});

// ---- the matching -----------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a matching drawn for %s", (mode) => {
  const card = (id: string, text: string, x: number, y: number, kind: "text" | "image" = "text", src = "") => ({ id, kind, text, src, x, y });
  const props = () => ({
    id: "m1",
    sources: [card("s0", "Hund", 3, 4), card("s1", "Katze", 3, 32), card("s2", "Auto", 3, 60)],
    targets: [card("t0", "Tier A", 55, 4), card("t1", "Tier B", 55, 44)],
    pairs: { s0: "t0", s1: "t1" } as Record<string, string>,
    sourceSize: { width: 34, height: 20 },
    targetSize: { width: 40, height: 36 },
    shuffle: false,
  });
  const context = () => ({ mode, text, icons: ICONS, applyVariables: vi.fn(), fill: vi.fn(), submit: vi.fn(), announce: vi.fn(), enlarge: vi.fn() });
  const cardOf = (root: Element, id: string) => find(root, `[data-weft-source="${id}"], [data-weft-target="${id}"]`) as HTMLElement;
  const click = (el: Element, detail = 0) => el.dispatchEvent(Object.assign(new window.Event("click", { bubbles: true, cancelable: true }), { detail }));
  const key = (el: Element, keyName: string) => el.dispatchEvent(Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: keyName }));

  it("is drawn with its cards where they stand, a dock in every target, a dashed place for every source, and the button; can be drawn again and goes away", () => {
    const root = element();
    const ctx = context();
    const instance = renderMatching(root, props(), ctx);
    expect(root.querySelectorAll(".weft-matching-source").length).toBe(3);
    expect(root.querySelectorAll(".weft-matching-target").length).toBe(2);
    expect(cardOf(root, "s1").getAttribute("style")).toContain("left:3%");
    expect(cardOf(root, "s1").getAttribute("style")).toContain("top:32%");
    expect(cardOf(root, "s1").getAttribute("style")).toContain("width:34%");
    expect(cardOf(root, "s1").getAttribute("style")).toContain("height:20%");
    // (A target grows with what is put on it: it has a least height, not a height.)
    expect(cardOf(root, "t0").getAttribute("style")).toContain("min-height:36%");
    expect(cardOf(root, "t0").querySelector(".weft-matching-body .weft-matching-text")?.textContent).toBe("Tier A");
    expect(cardOf(root, "t0").querySelector(".weft-matching-dock")).not.toBeNull();
    expect(root.querySelectorAll(".weft-matching-slot").length).toBe(3);
    expect((find(root, ".weft-matching-slot") as HTMLElement).hidden).toBe(true);
    expect(find(root, ".weft-quiz-submit")?.textContent).toBe("Abschicken");
    expect(ctx.applyVariables).toHaveBeenCalledTimes(5);
    instance.update({ ...props(), sources: props().sources.map((c) => ({ ...c, text: c.text + "!" })) });
    expect(cardOf(root, "s0").textContent).toBe("Hund!");
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it("draws a picture card with its frame, its description and its address - and none where it has no picture yet", () => {
    const root = element();
    const p = props();
    p.sources[0] = card("s0", "Ein Hund", 3, 4, "image", "data:image/png;base64,AAAA");
    p.sources[1] = card("s1", "Noch keins", 3, 32, "image", "");
    renderMatching(root, p, context());
    const image = cardOf(root, "s0").querySelector(".weft-matching-frame .weft-matching-image") as HTMLElement;
    expect(image.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(image.getAttribute("alt")).toBe("Ein Hund");
    expect(cardOf(root, "s0").className).toContain("is-image");
    expect(cardOf(root, "s0").getAttribute("aria-label")).toBe("Ein Hund");
    // (A picture leaves the silhouette of its frame where it stood.)
    expect(root.querySelectorAll(".weft-matching-slot.is-image .weft-matching-frame").length).toBe(2);
  });

  it("is drawn in a place that has no variables", () => {
    const root = element();
    renderMatching(root, props(), { mode, text, icons: ICONS, fill: vi.fn(), submit: vi.fn(), announce: vi.fn(), enlarge: vi.fn() });
    expect(cardOf(root, "s2").textContent).toBe("Auto");
  });

  it("makes its cards buttons where it is played and plain boxes where it is only a picture", () => {
    const root = element();
    renderMatching(root, props(), context());
    expect(cardOf(root, "s0").tagName).toBe(mode === "play" ? "BUTTON" : "DIV");
    expect(cardOf(root, "t0").tagName).toBe(mode === "play" ? "BUTTON" : "DIV");
  });

  if (mode === "play") {
    it("has its cards swapped at random between the places of their list where it was told to - the cards of each list among themselves", () => {
      const root = element();
      const draws = [0.9, 0.1, 0.9, 0.1];
      const random = vi.spyOn(Math, "random").mockImplementation(() => draws.shift() ?? 0);
      renderMatching(root, { ...props(), shuffle: true }, context());
      random.mockRestore();
      const places = (id: string) => [cardOf(root, id).style.left, cardOf(root, id).style.top].join("/");
      const sources = ["s0", "s1", "s2"].map(places).sort();
      expect(sources).toEqual(["3%/32%", "3%/4%", "3%/60%"].sort());
      expect(["s0", "s1", "s2"].map(places)).not.toEqual(["3%/4%", "3%/32%", "3%/60%"]);
      expect(["t0", "t1"].map(places).sort()).toEqual(["55%/4%", "55%/44%"].sort());
    });

    it("has a card picked up by a click and put on a target by another: it stands in the dock, leaves its place, and the place's first assignment is told once", () => {
      const root = element();
      const ctx = context();
      renderMatching(root, props(), ctx);
      click(cardOf(root, "s0"));
      expect(cardOf(root, "s0").classList.contains("is-picked")).toBe(true);
      expect(find(root, ".weft-matching-area")?.classList.contains("has-picked")).toBe(true);
      expect(ctx.announce).toHaveBeenCalledWith("Aufgenommen");
      click(cardOf(root, "t1"));
      expect(cardOf(root, "t1").querySelector(".weft-matching-dock")?.contains(cardOf(root, "s0"))).toBe(true);
      expect(cardOf(root, "s0").classList.contains("is-docked")).toBe(true);
      expect(cardOf(root, "s0").classList.contains("is-picked")).toBe(false);
      expect(cardOf(root, "s0").getAttribute("style") ?? "").not.toContain("left:3%");
      expect((find(root, ".weft-matching-slot") as HTMLElement).hidden).toBe(false);
      expect(ctx.announce).toHaveBeenCalledWith("Abgelegt");
      click(cardOf(root, "s1"));
      click(cardOf(root, "t0"));
      expect(ctx.fill).toHaveBeenCalledTimes(1);
    });

    it("has a picked card put down again by a second click and by Escape, and a card in a target taken out of it by Delete - back where it stood", () => {
      const root = element();
      renderMatching(root, props(), context());
      click(cardOf(root, "s0"));
      click(cardOf(root, "s0"));
      expect(cardOf(root, "s0").classList.contains("is-picked")).toBe(false);
      click(cardOf(root, "s1"));
      key(cardOf(root, "s1"), "Escape");
      expect(cardOf(root, "s1").classList.contains("is-picked")).toBe(false);
      click(cardOf(root, "s0"));
      click(cardOf(root, "t0"));
      key(cardOf(root, "s0"), "Delete");
      expect(cardOf(root, "s0").classList.contains("is-docked")).toBe(false);
      expect(find(root, ".weft-matching-area")?.contains(cardOf(root, "s0"))).toBe(true);
      expect(cardOf(root, "s0").getAttribute("style")).toContain("left:3%");
      expect((find(root, ".weft-matching-slot") as HTMLElement).hidden).toBe(true);
    });

    it("has a card dragged onto a target - and, let go anywhere else, a card that stood in one taken out again", () => {
      const root = element();
      document.body.appendChild(root);
      const ctx = context();
      renderMatching(root, props(), ctx);
      const pointer = (type: string, x: number, y: number) => Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), { clientX: x, clientY: y, button: 0 });
      let over: Element | null = cardOf(root, "t0");
      const original = document.elementFromPoint;
      (document as unknown as { elementFromPoint: unknown }).elementFromPoint = () => over;
      const s0 = cardOf(root, "s0");
      s0.dispatchEvent(pointer("pointerdown", 10, 10));
      window.dispatchEvent(pointer("pointermove", 11, 11));
      expect(find(root, ".is-ghost")).toBeNull();
      window.dispatchEvent(pointer("pointermove", 40, 40));
      expect(find(root, ".is-ghost")).not.toBeNull();
      expect(s0.classList.contains("is-dragging")).toBe(true);
      expect(cardOf(root, "t0").classList.contains("is-over")).toBe(true);
      window.dispatchEvent(pointer("pointerup", 40, 40));
      expect(find(root, ".is-ghost")).toBeNull();
      expect(s0.classList.contains("is-dragging")).toBe(false);
      expect(cardOf(root, "t0").querySelector(".weft-matching-dock")?.contains(s0)).toBe(true);
      expect(ctx.fill).toHaveBeenCalledTimes(1);
      // (The click that follows a drag is not a pick.)
      click(s0);
      expect(s0.classList.contains("is-picked")).toBe(false);
      // Let go over nothing: out of the target again.
      over = null;
      s0.dispatchEvent(pointer("pointerdown", 10, 10));
      window.dispatchEvent(pointer("pointermove", 60, 60));
      window.dispatchEvent(pointer("pointerup", 60, 60));
      expect(s0.classList.contains("is-docked")).toBe(false);
      // (The click that follows this drag is not a pick either - the card stands in the area, where a click would pick it up.)
      click(s0);
      expect(s0.classList.contains("is-picked")).toBe(false);
      (document as unknown as { elementFromPoint: unknown }).elementFromPoint = original;
      root.remove();
    });

    it("gives the frame of a picture the shape of the picture once it has loaded - the dashed place it leaves too", () => {
      const root = element();
      const p = props();
      p.sources[0] = card("s0", "Ein Hund", 3, 4, "image", "data:image/png;base64,AAAA");
      renderMatching(root, p, context());
      const image = cardOf(root, "s0").querySelector(".weft-matching-image") as HTMLElement;
      Object.defineProperty(image, "naturalWidth", { value: 80 });
      Object.defineProperty(image, "naturalHeight", { value: 50 });
      fire(image, "load");
      const frames = [...root.querySelectorAll(".weft-matching-frame")] as HTMLElement[];
      expect(frames.length).toBe(2);
      expect(frames.every((frame) => (frame.getAttribute("style") ?? "").includes("--ratio:1.6"))).toBe(true);
    });

    it("enlarges a picture on a target only for a click of the mouse - a key (Enter) drops what was picked instead", () => {
      const root = element();
      const ctx = context();
      const p = props();
      p.targets[1] = card("t1", "Ein Haus", 55, 44, "image", "data:image/png;base64,BBBB");
      renderMatching(root, p, ctx);
      click(cardOf(root, "t1"), 0);
      expect(ctx.enlarge).not.toHaveBeenCalled();
      click(cardOf(root, "t1"), 1);
      expect(ctx.enlarge).toHaveBeenCalledWith("data:image/png;base64,BBBB", "Ein Haus");
    });

    it("has a pointer that is not the main one (or that is taken away) not move anything: no drag from another button, nothing put where a drag is cancelled", () => {
      const root = element();
      document.body.appendChild(root);
      const ctx = context();
      renderMatching(root, props(), ctx);
      const pointer = (type: string, x: number, y: number, button = 0) => Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), { clientX: x, clientY: y, button });
      const original = document.elementFromPoint;
      (document as unknown as { elementFromPoint: unknown }).elementFromPoint = () => cardOf(root, "t0");
      const s0 = cardOf(root, "s0");
      s0.dispatchEvent(pointer("pointerdown", 10, 10, 2));
      window.dispatchEvent(pointer("pointermove", 50, 50));
      expect(find(root, ".is-ghost")).toBeNull();
      s0.dispatchEvent(pointer("pointerdown", 10, 10));
      window.dispatchEvent(pointer("pointermove", 50, 50));
      expect(find(root, ".is-ghost")).not.toBeNull();
      window.dispatchEvent(pointer("pointercancel", 50, 50));
      expect(find(root, ".is-ghost")).toBeNull();
      expect(s0.classList.contains("is-docked")).toBe(false);
      expect(ctx.fill).not.toHaveBeenCalled();
      (document as unknown as { elementFromPoint: unknown }).elementFromPoint = original;
      root.remove();
    });

    it("is wrong with a card that has a partner on another target - and with no pairs at all everything is a decoy", () => {
      const wrong = element();
      const ctx = context();
      renderMatching(wrong, props(), ctx);
      click(cardOf(wrong, "s0"));
      click(cardOf(wrong, "t1"));
      click(cardOf(wrong, "s1"));
      click(cardOf(wrong, "t1"));
      fire(find(wrong, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({
        results: [
          { id: "s0", status: "wrong", rightId: "t0" },
          { id: "s1", status: "correct", rightId: "t1" },
          { id: "s2", status: "ok", rightId: undefined },
        ],
        allRight: false,
      });
      const bare = element();
      const ctx2 = context();
      renderMatching(bare, { ...props(), pairs: undefined }, ctx2);
      fire(find(bare, ".weft-quiz-submit") as Element, "click");
      expect(ctx2.submit).toHaveBeenCalledWith({ results: ["s0", "s1", "s2"].map((id) => ({ id, status: "ok", rightId: undefined })), allRight: true });
    });

    it("judges every card when it is submitted: right on its target, wrong on another (or a decoy anywhere), missed, or a decoy left alone", () => {
      const root = element();
      const ctx = context();
      renderMatching(root, props(), ctx);
      click(cardOf(root, "s0"));
      click(cardOf(root, "t0"));
      click(cardOf(root, "s2"));
      click(cardOf(root, "t1"));
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({
        results: [
          { id: "s0", status: "correct", rightId: "t0" },
          { id: "s1", status: "missed", rightId: "t1" },
          { id: "s2", status: "wrong", rightId: undefined },
        ],
        allRight: false,
      });
      expect(cardOf(root, "s0").classList.contains("is-correct")).toBe(true);
      expect(cardOf(root, "s1").classList.contains("is-missed")).toBe(true);
      expect(cardOf(root, "s2").classList.contains("is-wrong")).toBe(true);
      expect(cardOf(root, "s0").querySelector(".weft-matching-mark")).not.toBeNull();
      expect(cardOf(root, "s1").querySelector(".weft-matching-mark")).toBeNull();
      // Where it belonged, for whoever cannot see the colours.
      expect(cardOf(root, "s1").getAttribute("title")).toBe("Tier B");
      expect(cardOf(root, "s2").getAttribute("title")).toBeNull();
      expect(find(root, ".weft-matching")?.classList.contains("is-locked")).toBe(true);
      expect((find(root, ".weft-quiz-submit") as HTMLButtonElement).hidden).toBe(true);
      const feedback = find(root, ".weft-quiz-feedback") as HTMLElement;
      expect(feedback.hidden).toBe(false);
      expect(feedback.className).toBe("weft-quiz-feedback is-incorrect");
      expect(find(root, ".weft-quiz-feedback-title")?.textContent).toBe("Falsch");
      expect(ctx.announce).toHaveBeenCalledWith("Falsch");
      // (Once is enough, and nothing can be picked any more.)
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledTimes(1);
      click(cardOf(root, "s1"));
      expect(cardOf(root, "s1").classList.contains("is-picked")).toBe(false);
    });

    it("is right when every card with a partner is on it and a decoy is left alone - and a decoy is 'ok'", () => {
      const root = element();
      const ctx = context();
      renderMatching(root, props(), ctx);
      click(cardOf(root, "s0"));
      click(cardOf(root, "t0"));
      click(cardOf(root, "s1"));
      click(cardOf(root, "t1"));
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({
        results: [
          { id: "s0", status: "correct", rightId: "t0" },
          { id: "s1", status: "correct", rightId: "t1" },
          { id: "s2", status: "ok", rightId: undefined },
        ],
        allRight: true,
      });
      expect(cardOf(root, "s2").classList.contains("is-ok")).toBe(true);
      expect((find(root, ".weft-quiz-feedback") as HTMLElement).className).toBe("weft-quiz-feedback is-correct");
      expect(find(root, ".weft-quiz-feedback-title")?.textContent).toBe("Richtig");
    });

    it("enlarges a picture with a click of the mouse (not with a key) and with z - on a target as on a source", () => {
      const root = element();
      const ctx = context();
      const p = props();
      p.sources[0] = card("s0", "Ein Hund", 3, 4, "image", "data:image/png;base64,AAAA");
      p.targets[1] = card("t1", "Ein Haus", 55, 44, "image", "data:image/png;base64,BBBB");
      renderMatching(root, p, ctx);
      click(cardOf(root, "s0"), 0);
      expect(ctx.enlarge).not.toHaveBeenCalled();
      expect(cardOf(root, "s0").classList.contains("is-picked")).toBe(true);
      click(cardOf(root, "s0"), 0);
      click(cardOf(root, "s0"), 1);
      expect(ctx.enlarge).toHaveBeenCalledWith("data:image/png;base64,AAAA", "Ein Hund");
      key(cardOf(root, "t1"), "z");
      expect(ctx.enlarge).toHaveBeenCalledWith("data:image/png;base64,BBBB", "Ein Haus");
      // (A text card is not enlarged.)
      key(cardOf(root, "t0"), "z");
      expect(ctx.enlarge).toHaveBeenCalledTimes(2);
    });

    it("keeps what was put where when the words change - and the other way round, the words of a card marked after the submit are drawn again", () => {
      const root = element();
      const instance = renderMatching(root, props(), context());
      click(cardOf(root, "s0"));
      click(cardOf(root, "t0"));
      WORDS.correct = "Correct";
      instance.update({ ...props(), sources: props().sources.map((c) => ({ ...c, text: "EN " + c.text })) });
      expect(cardOf(root, "s0").textContent).toBe("EN Hund");
      expect(cardOf(root, "t0").querySelector(".weft-matching-dock")?.contains(cardOf(root, "s0"))).toBe(true);
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      instance.update(props());
      expect(find(root, ".weft-quiz-feedback-title")?.textContent).toBe("Falsch");
      WORDS.correct = "Richtig";
    });
  } else {
    it("is only a picture: the cards are not buttons and nothing can be picked, dragged or pressed - and they stand where the author put them, whatever `shuffle` says", () => {
      const root = element();
      const ctx = context();
      const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
      renderMatching(root, { ...props(), shuffle: true }, ctx);
      random.mockRestore();
      expect(cardOf(root, "s0").tagName).toBe("DIV");
      expect(cardOf(root, "s0").getAttribute("style")).toContain("top:4%");
      expect(cardOf(root, "s1").getAttribute("style")).toContain("top:32%");
      click(cardOf(root, "s0"));
      click(cardOf(root, "t0"));
      expect(cardOf(root, "s0").classList.contains("is-picked")).toBe(false);
      expect(cardOf(root, "s0").classList.contains("is-docked")).toBe(false);
      const button = find(root, ".weft-quiz-submit") as HTMLButtonElement;
      expect(button.getAttribute("tabindex")).toBe("-1");
      fire(button, "click");
      expect(ctx.submit).not.toHaveBeenCalled();
      expect(ctx.fill).not.toHaveBeenCalled();
    });
  }
});

// ---- the sorting puzzle -----------------------------------------------------------------------------------------------------------------

describe("what a sorting puzzle works out", () => {
  it("shuffles the objects - all of them, and never into the right order", () => {
    const ids = ["a", "b", "c", "d"];
    for (let i = 0; i < 40; i++) {
      const shuffled = sortShuffled(ids);
      expect([...shuffled].sort()).toEqual(ids);
      expect(shuffled).not.toEqual(ids);
    }
    expect(sortShuffled(["a"])).toEqual(["a"]);
    expect(sortShuffled([])).toEqual([]);
    // (Even when luck would give the right order back: it is moved.)
    const random = vi.spyOn(Math, "random").mockReturnValue(0.999999);
    expect(sortShuffled(ids)).not.toEqual(ids);
    random.mockRestore();
  });

  it("counts a mistake as the fewest moves that make the order right - and says which objects stay", () => {
    expect(sortMistakes([0, 1, 2, 3])).toEqual({ moves: 0, stays: { 0: true, 1: true, 2: true, 3: true } });
    expect(sortMistakes([1, 0, 2, 3]).moves).toBe(1);
    expect(sortMistakes([3, 2, 1, 0]).moves).toBe(3);
    expect(sortMistakes([1, 2, 3, 0]).moves).toBe(1);
    expect(Object.keys(sortMistakes([1, 2, 3, 0]).stays)).toEqual(["0", "1", "2"]);
    expect(sortMistakes([]).moves).toBe(0);
  });

  it("lays the objects out on one line while they fit at the size they were given, else on as many as it takes, filled evenly", () => {
    const block = (count: number, along: number, orientation: "vertical" | "horizontal" = "vertical") => ({ orientation, itemSize: orientation === "vertical" ? { width: 50, height: along } : { width: along, height: 20 }, items: new Array(count).fill(0) });
    expect(sortLayout(block(4, 20))).toEqual({ lines: 1, per: 4 });
    expect(sortLayout(block(5, 20))).toEqual({ lines: 1, per: 5 });
    expect(sortLayout(block(6, 20))).toEqual({ lines: 2, per: 3 });
    expect(sortLayout(block(9, 25))).toEqual({ lines: 3, per: 3 });
    expect(sortLayout(block(9, 20, "horizontal"))).toEqual({ lines: 2, per: 5 });
    expect(sortLayout(block(0, 20))).toEqual({ lines: 1, per: 1 });
    expect(sortLayout(block(3, 150))).toEqual({ lines: 3, per: 1 });
    // (Eleven at an eleventh of the line fit on it, though 100 / (100 / 11) comes out a hair below eleven.)
    expect(sortLayout(block(11, 100 / 11))).toEqual({ lines: 1, per: 11 });
  });

  it("puts a dragged object after every other one whose middle the pointer has passed - on the line whose middle is nearest across", () => {
    const column = [10, 30, 50].map((along) => ({ along, cross: 5 }));
    expect(sortDropIndex(3, column, 0, 0, 5)).toBe(0);
    expect(sortDropIndex(3, column, 0, 35, 5)).toBe(1);
    expect(sortDropIndex(3, column, 0, 99, 5)).toBe(2);
    expect(sortDropIndex(3, column, 2, 0, 5)).toBe(0);
    // Two lines of two: the pointer is on the second one.
    const lanes = [
      { along: 10, cross: 5 },
      { along: 30, cross: 5 },
      { along: 10, cross: 25 },
      { along: 30, cross: 25 },
    ];
    expect(sortDropIndex(2, lanes, 0, 0, 24)).toBe(1);
    expect(sortDropIndex(2, lanes, 0, 20, 24)).toBe(2);
    expect(sortDropIndex(2, lanes, 0, 99, 24)).toBe(3);
    // (Exactly between two lines it is the first.)
    expect(sortDropIndex(2, lanes, 3, 99, 15)).toBe(2);
  });
});

describe.each(MODES)("a sorting puzzle drawn for %s", (mode) => {
  const item = (id: string, text: string, kind: "text" | "image" = "text", src = "") => ({ id, kind, text, src });
  const props = (extra: Record<string, unknown> = {}) => ({
    id: "p1",
    items: [item("a", "Erstens"), item("b", "Zweitens"), item("c", "Drittens"), item("d", "Viertens")],
    orientation: "vertical" as "vertical" | "horizontal",
    itemSize: { width: 40, height: 16 },
    startLabel: "Früh",
    endLabel: "Spät",
    ...extra,
  });
  const context = () => ({ mode, text, textWith, icons: ICONS, applyVariables: vi.fn(), reducedMotion: () => true, fill: vi.fn(), submit: vi.fn(), announce: vi.fn(), enlarge: vi.fn() });
  const order = (root: Element) => [...root.querySelectorAll(".weft-sort-item:not(.is-ghost)")].map((card) => card.getAttribute("data-weft-item"));
  const cardOf = (root: Element, id: string) => find(root, `[data-weft-item="${id}"]`) as HTMLElement;
  const click = (el: Element, detail = 0) => el.dispatchEvent(Object.assign(new window.Event("click", { bubbles: true, cancelable: true }), { detail }));
  const key = (el: Element, keyName: string) => el.dispatchEvent(Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: keyName }));
  const setOrder = (root: Element, ids: string[]) => {
    const list = find(root, ".weft-sort-list") as HTMLElement;
    ids.forEach((id) => list.appendChild(cardOf(root, id)));
  };

  it("is drawn with its objects on a line, the words at its ends, the button; can be drawn again and goes away", () => {
    const root = element();
    const ctx = context();
    const instance = renderSort(root, props(), ctx);
    expect(find(root, ".weft-sort")?.className).toBe("weft-sort is-vertical has-start has-end");
    expect(find(root, ".weft-sort")?.getAttribute("style")).toContain("--sort-lines:1");
    expect(find(root, ".weft-sort")?.getAttribute("style")).toContain("--sort-per:4");
    expect([...root.querySelectorAll(".weft-sort-text")].map((node) => node.textContent).sort()).toEqual(["Drittens", "Erstens", "Viertens", "Zweitens"]);
    expect(find(root, ".weft-sort-end.is-start")?.textContent).toBe("Früh");
    expect(find(root, ".weft-sort-end.is-end")?.textContent).toBe("Spät");
    expect(find(root, ".weft-quiz-submit")?.textContent).toBe("Abschicken");
    expect(cardOf(root, "a").getAttribute("style")).toContain("width:40%");
    expect(cardOf(root, "a").getAttribute("style")).toContain("height:16%");
    expect(ctx.applyVariables).toHaveBeenCalledTimes(6);
    instance.update(props({ items: props().items.map((i) => ({ ...i, text: i.text + "!" })), startLabel: "", endLabel: "Ende" }));
    expect(cardOf(root, "a").textContent).toBe("Erstens!");
    expect((find(root, ".weft-sort-end.is-start") as HTMLElement).hidden).toBe(true);
    expect(find(root, ".weft-sort")?.className).toBe("weft-sort is-vertical has-end");
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it("is drawn in a place that has no variables", () => {
    const root = element();
    renderSort(root, props(), { mode, text, textWith, icons: ICONS, fill: vi.fn(), submit: vi.fn(), announce: vi.fn(), enlarge: vi.fn() });
    expect(cardOf(root, "c").textContent).toBe("Drittens");
  });

  it("has a line of its own for every row of a horizontal puzzle that does not fit on one - and room for the pictures", () => {
    const root = element();
    const many = Array.from({ length: 6 }, (_, i) => item("x" + i, "Teil " + i));
    many[2] = item("x2", "Bild", "image", "data:image/png;base64,AAAA");
    renderSort(root, props({ items: many, orientation: "horizontal", itemSize: { width: 40, height: 20 } }), context());
    expect(find(root, ".weft-sort")?.className).toContain("is-horizontal is-multi");
    expect(root.querySelectorAll(".weft-sort-lane").length).toBe(3);
    expect(find(root, ".weft-sort")?.getAttribute("style")).toContain("--sort-lines:3");
    expect(find(root, ".weft-sort")?.getAttribute("style")).toContain("--sort-per:2");
    // (On several lines an object has the room of its place on the line; a picture on a horizontal line twice the height.)
    expect(cardOf(root, "x0").getAttribute("style")).toContain("width:80%");
    expect(cardOf(root, "x0").getAttribute("style")).toContain("height:20%");
    expect(cardOf(root, "x2").getAttribute("style")).toContain("height:40%");
    expect(cardOf(root, "x2").querySelector("img")?.getAttribute("alt")).toBe("Bild");
    expect(cardOf(root, "x2").querySelector(".weft-matching-frame .weft-matching-image")?.getAttribute("src")).toBe("data:image/png;base64,AAAA");
  });

  if (mode === "play") {
    it("starts with the objects mixed up - never in the right order", () => {
      for (let i = 0; i < 10; i++) {
        const root = element();
        renderSort(root, props(), context());
        expect([...order(root)].sort()).toEqual(["a", "b", "c", "d"]);
        expect(order(root)).not.toEqual(["a", "b", "c", "d"]);
        expect(cardOf(root, "a").tagName).toBe("BUTTON");
      }
    });

    it("has an object picked up with a key and moved along the line with the arrow keys - and the first move told once", () => {
      const root = element();
      const ctx = context();
      renderSort(root, props(), ctx);
      setOrder(root, ["a", "b", "c", "d"]);
      const a = cardOf(root, "a");
      click(a);
      expect(a.classList.contains("is-picked")).toBe(true);
      expect(ctx.announce).toHaveBeenCalledWith("Aufgenommen");
      // (A card that is not the picked one does not move.)
      key(cardOf(root, "b"), "ArrowDown");
      expect(order(root)).toEqual(["a", "b", "c", "d"]);
      key(a, "ArrowDown");
      expect(order(root)).toEqual(["b", "a", "c", "d"]);
      expect(ctx.announce).toHaveBeenCalledWith("Verschoben: 2 von 4");
      key(a, "ArrowRight");
      key(a, "ArrowDown");
      expect(order(root)).toEqual(["b", "c", "d", "a"]);
      // (At the end it stays, and nothing is told - the page is still told not to turn.)
      const told = ctx.announce.mock.calls.length;
      expect(key(a, "ArrowDown")).toBe(false);
      expect(order(root)).toEqual(["b", "c", "d", "a"]);
      expect(ctx.announce.mock.calls.length).toBe(told);
      key(a, "ArrowUp");
      key(a, "ArrowLeft");
      expect(order(root)).toEqual(["b", "a", "c", "d"]);
      expect(ctx.fill).toHaveBeenCalledTimes(1);
      click(a);
      expect(a.classList.contains("is-picked")).toBe(false);
    });

    it("has Escape put a picked object back where it was picked up", () => {
      const root = element();
      const ctx = context();
      renderSort(root, props(), ctx);
      setOrder(root, ["a", "b", "c", "d"]);
      const b = cardOf(root, "b");
      click(b);
      key(b, "ArrowDown");
      key(b, "ArrowDown");
      expect(order(root)).toEqual(["a", "c", "d", "b"]);
      key(b, "Escape");
      expect(order(root)).toEqual(["a", "b", "c", "d"]);
      expect(b.classList.contains("is-picked")).toBe(false);
    });

    it("moves a whole line across on several lines - and along it with the other arrow keys", () => {
      const root = element();
      const many = Array.from({ length: 6 }, (_, i) => item("x" + i, "Teil " + i));
      renderSort(root, props({ items: many, itemSize: { width: 40, height: 30 } }), context());
      setOrder(root, ["x0", "x1", "x2", "x3", "x4", "x5"]);
      expect(find(root, ".weft-sort")?.getAttribute("style")).toContain("--sort-per:3");
      const first = cardOf(root, "x0");
      expect(first.getAttribute("style")).toContain("height:90%");
      click(first);
      // (Vertical lines: down is one along the line, right is a line further - three objects.)
      key(first, "ArrowRight");
      expect(order(root)).toEqual(["x1", "x2", "x3", "x0", "x4", "x5"]);
      key(first, "ArrowDown");
      expect(order(root)).toEqual(["x1", "x2", "x3", "x4", "x0", "x5"]);
      key(first, "ArrowLeft");
      expect(order(root)).toEqual(["x1", "x0", "x2", "x3", "x4", "x5"]);
    });

    it("has an object dragged to another place: the others make room, the first move is told, and a click after the drag is no pick", () => {
      const root = element();
      document.body.appendChild(root);
      const ctx = context();
      // (The objects come mixed up at random; the order the drag ends in must not happen to be that one - the move would then not be a change. With no luck in
      // it they stand b, c, d, a.)
      const random = vi.spyOn(Math, "random").mockReturnValue(0.99);
      renderSort(root, props(), ctx);
      random.mockRestore();
      setOrder(root, ["a", "b", "c", "d"]);
      // (There is no layout here: the middle of every object is given.)
      const place = () => order(root).forEach((id, index) => {
        const card = cardOf(root, id);
        Object.defineProperty(card, "offsetTop", { configurable: true, value: index * 20 });
        Object.defineProperty(card, "offsetHeight", { configurable: true, value: 20 });
        Object.defineProperty(card, "offsetLeft", { configurable: true, value: 0 });
        Object.defineProperty(card, "offsetWidth", { configurable: true, value: 10 });
      });
      place();
      const pointer = (type: string, x: number, y: number) => Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), { clientX: x, clientY: y, button: 0 });
      const a = cardOf(root, "a");
      a.dispatchEvent(pointer("pointerdown", 5, 10));
      window.dispatchEvent(pointer("pointermove", 6, 12));
      expect(find(root, ".is-ghost")).toBeNull();
      window.dispatchEvent(pointer("pointermove", 5, 55));
      expect(find(root, ".is-ghost")).not.toBeNull();
      expect(a.classList.contains("is-dragging")).toBe(true);
      expect(order(root)).toEqual(["b", "c", "a", "d"]);
      window.dispatchEvent(pointer("pointerup", 5, 55));
      expect(find(root, ".is-ghost")).toBeNull();
      expect(a.classList.contains("is-dragging")).toBe(false);
      expect(ctx.fill).toHaveBeenCalledTimes(1);
      click(a);
      expect(a.classList.contains("is-picked")).toBe(false);
      // (A pointer that is cancelled leaves the drag as it is, without a ghost.)
      place();
      a.dispatchEvent(pointer("pointerdown", 5, 50));
      window.dispatchEvent(pointer("pointermove", 5, 80));
      window.dispatchEvent(pointer("pointercancel", 5, 80));
      expect(find(root, ".is-ghost")).toBeNull();
      // A drag that ends where it began changes nothing and tells nothing.
      const calm = element();
      document.body.appendChild(calm);
      const ctx3 = context();
      renderSort(calm, props(), ctx3);
      const first = order(calm)[0];
      order(calm).forEach((id, index) => {
        const card = cardOf(calm, id);
        Object.defineProperty(card, "offsetTop", { configurable: true, value: index * 20 });
        Object.defineProperty(card, "offsetHeight", { configurable: true, value: 20 });
        Object.defineProperty(card, "offsetLeft", { configurable: true, value: 0 });
        Object.defineProperty(card, "offsetWidth", { configurable: true, value: 10 });
      });
      const before = order(calm);
      cardOf(calm, first).dispatchEvent(pointer("pointerdown", 5, 10));
      window.dispatchEvent(pointer("pointermove", 5, 20));
      expect(find(calm, ".is-ghost")).not.toBeNull();
      window.dispatchEvent(pointer("pointerup", 5, 20));
      expect(order(calm)).toEqual(before);
      expect(ctx3.fill).not.toHaveBeenCalled();
      // Once submitted nothing is dragged.
      fire(find(calm, ".weft-quiz-submit") as Element, "click");
      cardOf(calm, first).dispatchEvent(pointer("pointerdown", 5, 10));
      window.dispatchEvent(pointer("pointermove", 5, 60));
      expect(find(calm, ".is-ghost")).toBeNull();
      calm.remove();
      // Another button does not drag.
      a.dispatchEvent(Object.assign(pointer("pointerdown", 5, 50), { button: 2 }));
      window.dispatchEvent(pointer("pointermove", 5, 10));
      expect(find(root, ".is-ghost")).toBeNull();
      root.remove();
    });

    it("judges the order when it is submitted: the objects that need no move are right, the others wrong - and the place is told how many moves it takes", () => {
      const root = element();
      const ctx = context();
      renderSort(root, props(), ctx);
      setOrder(root, ["b", "a", "c", "d"]);
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ moves: 1, allRight: false });
      expect(cardOf(root, "b").classList.contains("is-correct")).toBe(true);
      expect(cardOf(root, "a").classList.contains("is-wrong")).toBe(true);
      expect(cardOf(root, "c").classList.contains("is-correct")).toBe(true);
      expect(cardOf(root, "a").querySelector(".weft-matching-mark")).not.toBeNull();
      expect(find(root, ".weft-sort")?.classList.contains("is-locked")).toBe(true);
      expect((find(root, ".weft-quiz-submit") as HTMLButtonElement).hidden).toBe(true);
      expect(find(root, ".weft-quiz-feedback")?.className).toBe("weft-quiz-feedback is-incorrect");
      expect(find(root, ".weft-quiz-feedback-title")?.textContent).toBe("Falsch");
      expect(ctx.announce).toHaveBeenCalledWith("Falsch");
      // (Once is enough, and nothing can be picked or moved any more.)
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledTimes(1);
      click(cardOf(root, "a"));
      expect(cardOf(root, "a").classList.contains("is-picked")).toBe(false);
    });

    it("is right in the right order, and a reversed one is as many moves wrong as it has objects but one", () => {
      const right = element();
      const ctx = context();
      renderSort(right, props(), ctx);
      setOrder(right, ["a", "b", "c", "d"]);
      fire(find(right, ".weft-quiz-submit") as Element, "click");
      expect(ctx.submit).toHaveBeenCalledWith({ moves: 0, allRight: true });
      expect(find(right, ".weft-quiz-feedback")?.className).toBe("weft-quiz-feedback is-correct");
      expect(find(right, ".weft-quiz-feedback-title")?.textContent).toBe("Richtig");
      const reversed = element();
      const ctx2 = context();
      renderSort(reversed, props(), ctx2);
      setOrder(reversed, ["d", "c", "b", "a"]);
      fire(find(reversed, ".weft-quiz-submit") as Element, "click");
      expect(ctx2.submit).toHaveBeenCalledWith({ moves: 3, allRight: false });
    });

    it("enlarges a picture with a click of the mouse (not a key) and with z", () => {
      const root = element();
      const ctx = context();
      renderSort(root, props({ items: [item("a", "Ein Hund", "image", "data:image/png;base64,AAAA"), item("b", "Text")] }), ctx);
      setOrder(root, ["a", "b"]);
      click(cardOf(root, "a"), 0);
      expect(ctx.enlarge).not.toHaveBeenCalled();
      expect(cardOf(root, "a").classList.contains("is-picked")).toBe(true);
      click(cardOf(root, "a"), 1);
      expect(ctx.enlarge).toHaveBeenCalledWith("data:image/png;base64,AAAA", "Ein Hund");
      key(cardOf(root, "a"), "z");
      expect(ctx.enlarge).toHaveBeenCalledTimes(2);
      key(cardOf(root, "b"), "z");
      expect(ctx.enlarge).toHaveBeenCalledTimes(2);
      key(cardOf(root, "a"), "+");
      expect(ctx.enlarge).toHaveBeenCalledTimes(3);
      // (A text is not enlarged by a click of the mouse - and does not get picked up by one either; a picture that has no file yet is not enlarged.)
      click(cardOf(root, "b"), 1);
      expect(cardOf(root, "b").classList.contains("is-picked")).toBe(false);
      expect(ctx.enlarge).toHaveBeenCalledTimes(3);
      const empty = element();
      const ctx2 = context();
      renderSort(empty, props({ items: [item("a", "Noch kein Bild", "image", ""), item("b", "Text")] }), ctx2);
      click(cardOf(empty, "a"), 1);
      key(cardOf(empty, "a"), "z");
      expect(ctx2.enlarge).not.toHaveBeenCalled();
    });

    it("keeps the order and what was submitted when the words change", () => {
      const root = element();
      const instance = renderSort(root, props(), context());
      setOrder(root, ["c", "a", "d", "b"]);
      fire(find(root, ".weft-quiz-submit") as Element, "click");
      WORDS.incorrect = "Wrong";
      WORDS.submit = "Submit";
      instance.update(props({ items: props().items.map((i) => ({ ...i, text: "EN " + i.text })) }));
      expect(order(root)).toEqual(["c", "a", "d", "b"]);
      expect(cardOf(root, "c").textContent).toBe("EN Drittens");
      expect(find(root, ".weft-quiz-feedback-title")?.textContent).toBe("Wrong");
      expect(find(root, ".weft-quiz-submit")?.textContent).toBe("Submit");
      WORDS.incorrect = "Falsch";
      WORDS.submit = "Abschicken";
    });
  } else {
    it("is only a picture: the objects stand in their right order whatever luck says, are not buttons, and nothing can be picked or pressed", () => {
      const root = element();
      const ctx = context();
      const random = vi.spyOn(Math, "random").mockReturnValue(0.1);
      renderSort(root, props(), ctx);
      random.mockRestore();
      expect(order(root)).toEqual(["a", "b", "c", "d"]);
      expect(cardOf(root, "a").tagName).toBe("DIV");
      click(cardOf(root, "a"));
      key(cardOf(root, "a"), "ArrowDown");
      expect(cardOf(root, "a").classList.contains("is-picked")).toBe(false);
      expect(order(root)).toEqual(["a", "b", "c", "d"]);
      const button = find(root, ".weft-quiz-submit") as HTMLButtonElement;
      expect(button.getAttribute("tabindex")).toBe("-1");
      fire(button, "click");
      expect(ctx.submit).not.toHaveBeenCalled();
      expect(ctx.fill).not.toHaveBeenCalled();
    });
  }
});


// ---- the shape ------------------------------------------------------------------------------------------------------------------------

describe("what a shape works out", () => {
  const round = (points: [number, number][]) => points.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);

  it("puts the first point of a polygon at the top and the others clockwise on the circle - at least three", () => {
    expect(round(shapePolygonPoints(4))).toEqual([[50, 0], [100, 50], [50, 100], [0, 50]]);
    expect(shapePolygonPoints(3).length).toBe(3);
    expect(shapePolygonPoints(2).length).toBe(3);
    expect(shapePolygonPoints(0).length).toBe(3);
    expect(shapePolygonPoints(5.6).length).toBe(6);
    expect(shapePolygonPoints(20).length).toBe(20);
  });

  it("makes a star from twice as many points as it has tips, the inner ones at a share of the radius (held between none and all)", () => {
    expect(round(shapeStarPoints(4, 50))).toEqual([[50, 0], [67.678, 32.322], [100, 50], [67.678, 67.678], [50, 100], [32.322, 67.678], [0, 50], [32.322, 32.322]]);
    expect(shapeStarPoints(2, 50).length).toBe(6);
    expect(round(shapeStarPoints(3, 0)).filter((_, i) => i % 2 === 1)).toEqual([[50, 50], [50, 50], [50, 50]]);
    expect(round(shapeStarPoints(3, -20)).filter((_, i) => i % 2 === 1)).toEqual([[50, 50], [50, 50], [50, 50]]);
    expect(round(shapeStarPoints(3, 100)).filter((_, i) => i % 2 === 1)[0]).toEqual([93.301, 25]);
    expect(round(shapeStarPoints(3, 250)).filter((_, i) => i % 2 === 1)[0]).toEqual([93.301, 25]);
  });

  it("draws the corners of a rectangle as circles however the box is stretched: the axis that is the shorter side keeps the radius", () => {
    const radii = (r: number) => ({ topLeft: r, topRight: r, bottomRight: r, bottomLeft: r });
    expect(shapeRoundedRectPath(radii(10), 1)).toBe("M 10 0 L 90 0 A 10 10 0 0 1 100 10 L 100 90 A 10 10 0 0 1 90 100 L 10 100 A 10 10 0 0 1 0 90 L 0 10 A 10 10 0 0 1 10 0 Z");
    // (Twice as wide as high: along the width the corner takes half the units.)
    expect(shapeRoundedRectPath(radii(10), 2)).toBe("M 5 0 L 95 0 A 5 10 0 0 1 100 10 L 100 90 A 5 10 0 0 1 95 100 L 5 100 A 5 10 0 0 1 0 90 L 0 10 A 5 10 0 0 1 5 0 Z");
    // (Twice as high as wide: along the height.)
    expect(shapeRoundedRectPath(radii(10), 0.5)).toBe("M 10 0 L 90 0 A 10 5 0 0 1 100 5 L 100 95 A 10 5 0 0 1 90 100 L 10 100 A 10 5 0 0 1 0 95 L 0 5 A 10 5 0 0 1 10 0 Z");
    // (Every corner has its own, between none and half.)
    expect(shapeRoundedRectPath({ topLeft: 0, topRight: 80, bottomRight: -5, bottomLeft: 30 }, 1)).toBe("M 0 0 L 50 0 A 50 50 0 0 1 100 50 L 100 100 A 0 0 0 0 1 100 100 L 30 100 A 30 30 0 0 1 0 70 L 0 0 A 0 0 0 0 1 0 0 Z");
  });

  it("gives a gradient an id of its own for each block", () => {
    expect(shapeGradientId("abc")).toBe("weft-shape-fill-abc");
  });
});

describe("the markup of a shape", () => {
  const shape = (extra: Record<string, unknown> = {}) => ({
    id: "s1",
    shapeKind: "rectangle",
    cornerRadii: { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 },
    sides: 6,
    starPoints: 5,
    starInnerRadius: 45,
    fill: { type: "solid", color: "#4f8cff", opacity: 1 },
    stroke: { enabled: false, color: "#18181b", width: 0.3, style: "solid", opacity: 1 },
    shadow: { enabled: false, color: "#000000", opacity: 0.35, blur: 1.5, offsetX: 0, offsetY: 0.8 },
    position: { width: 40, height: 40 },
    ...extra,
  });
  const gradient = (kind: string) => ({ type: "gradient", color: "#ff0000", opacity: 1, gradient: { kind, angle: 45, stops: [{ id: "a", offset: 0, color: "#ff0000", opacity: 1 }, { id: "b", offset: 100, color: "#0000ff", opacity: 0.5 }] } });
  const SVG = '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" style="width:100%;height:100%;display:block;overflow:visible;">';
  const markup = (block: object, aspect = 1, px?: number, bleed?: number) => shapeSvgMarkup(block as never, aspect, px, bleed);

  it("is one svg of a fixed square, stretched to the box and not clipped, with the shape in it", () => {
    expect(markup(shape())).toBe(`${SVG}<path d="${shapeRoundedRectPath({ topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 }, 1)}" fill="#4f8cff" fill-opacity="1"/></svg>`);
    expect(markup(shape({ shapeKind: "ellipse" }))).toBe(`${SVG}<ellipse cx="50" cy="50" rx="50" ry="50" fill="#4f8cff" fill-opacity="1"/></svg>`);
    expect(markup(shape({ shapeKind: "polygon", sides: 3 }))).toBe(`${SVG}<polygon points="${shapePolygonPoints(3).map((p) => p.join(",")).join(" ")}" fill="#4f8cff" fill-opacity="1"/></svg>`);
    expect(markup(shape({ shapeKind: "star", starPoints: 4, starInnerRadius: 50 }))).toBe(`${SVG}<polygon points="${shapeStarPoints(4, 50).map((p) => p.join(",")).join(" ")}" fill="#4f8cff" fill-opacity="1"/></svg>`);
  });

  it("works out the corners of a rectangle from the true shape of its box: its percent of the slide's width and of its height", () => {
    const wide = markup(shape({ position: { width: 40, height: 20 }, cornerRadii: { topLeft: 10, topRight: 10, bottomRight: 10, bottomLeft: 10 } }), 1);
    expect(wide).toContain(shapeRoundedRectPath({ topLeft: 10, topRight: 10, bottomRight: 10, bottomLeft: 10 }, 2));
    const slide = markup(shape({ position: { width: 40, height: 40 }, cornerRadii: { topLeft: 10, topRight: 10, bottomRight: 10, bottomLeft: 10 } }), 16 / 9);
    expect(slide).toContain(shapeRoundedRectPath({ topLeft: 10, topRight: 10, bottomRight: 10, bottomLeft: 10 }, 16 / 9));
    // (A box without a height is square.)
    expect(markup(shape({ position: { width: 40, height: 0 }, cornerRadii: { topLeft: 10, topRight: 10, bottomRight: 10, bottomLeft: 10 } }), 2)).toContain(shapeRoundedRectPath({ topLeft: 10, topRight: 10, bottomRight: 10, bottomLeft: 10 }, 1));
  });

  it("fills with nothing, a colour (its opacity) or a gradient: linear (turned around the middle) or radial", () => {
    expect(markup(shape({ fill: { type: "none" } }))).toContain('fill="none"/>');
    expect(markup(shape({ fill: { type: "none" } }))).not.toContain("fill-opacity");
    expect(markup(shape({ fill: { type: "solid", color: "#112233", opacity: 0.4 } }))).toContain('fill="#112233" fill-opacity="0.4"/>');
    const linear = markup(shape({ fill: gradient("linear") }));
    expect(linear).toContain('fill="url(#weft-shape-fill-s1)"/>');
    expect(linear).not.toContain("fill-opacity");
    expect(linear).toContain('<defs><linearGradient id="weft-shape-fill-s1" x1="0%" y1="0%" x2="100%" y2="0%" gradientTransform="rotate(45 0.5 0.5)"><stop offset="0%" stop-color="#ff0000" stop-opacity="1"/><stop offset="100%" stop-color="#0000ff" stop-opacity="0.5"/></linearGradient></defs>');
    expect(markup(shape({ fill: gradient("radial") }))).toContain('<defs><radialGradient id="weft-shape-fill-s1" cx="50%" cy="50%" r="50%"><stop offset="0%"');
    expect(markup(shape())).not.toContain("<defs>");
  });

  it("outlines with the stroke's colour, opacity and width (in cqw, not scaling with the shape): solid, dashed or dotted - by the stroke's own width", () => {
    const stroked = (style: string, width = 0.5) => markup(shape({ stroke: { enabled: true, color: "#abcdef", width, style, opacity: 0.7 } }));
    expect(stroked("solid")).toContain(' stroke="#abcdef" stroke-opacity="0.7" style="stroke-width:0.5cqw;vector-effect:non-scaling-stroke;"/>');
    expect(stroked("dashed")).toContain('style="stroke-width:0.5cqw;vector-effect:non-scaling-stroke;stroke-dasharray:1.25cqw 0.75cqw;stroke-linecap:butt;"/>');
    expect(stroked("dotted")).toContain('style="stroke-width:0.5cqw;vector-effect:non-scaling-stroke;stroke-dasharray:0.01cqw 1cqw;stroke-linecap:round;"/>');
    expect(stroked("dashed", 1)).toContain("stroke-dasharray:2.5cqw 1.5cqw;");
    expect(markup(shape())).not.toContain("stroke");
  });

  it("casts a shadow with a CSS filter on the svg (offsets, blur in cqw, the colour with its opacity) - and none when it is off", () => {
    const shadowed = markup(shape({ shadow: { enabled: true, color: "#ff8000", opacity: 0.5, blur: 2, offsetX: -1, offsetY: 0.5 } }));
    expect(shadowed).toContain("overflow:visible;filter:drop-shadow(-1cqw 0.5cqw 2cqw rgba(255, 128, 0, 0.5));");
    expect(shadowed).not.toContain("<filter");
    // (A colour that is not six hex digits is written as it is.)
    expect(markup(shape({ shadow: { enabled: true, color: "red", opacity: 0.5, blur: 2, offsetX: 0, offsetY: 0 } }))).toContain("drop-shadow(0cqw 0cqw 2cqw red)");
    expect(markup(shape())).not.toContain("filter");
  });

  it("is drawn on its own for the PDF: lengths in px, the shadow an SVG filter, and room around the shape for it", () => {
    const block = shape({ stroke: { enabled: true, color: "#000000", width: 0.4, style: "dashed", opacity: 1 }, shadow: { enabled: true, color: "#000000", opacity: 0.4, blur: 2, offsetX: 1, offsetY: 0.5 }, position: { width: 40, height: 20 } });
    const print = markup(block, 2, 10, 3);
    expect(print).toContain('style="stroke-width:4px;vector-effect:non-scaling-stroke;stroke-dasharray:10px 6px;stroke-linecap:butt;"');
    expect(print).not.toContain("cqw");
    expect(print).not.toContain("drop-shadow");
    // (The block is 40 cqw wide and 10 cqw high: 3 cqw of room is 7.5 units across and 30 down.)
    expect(print).toContain('viewBox="-7.5 -30 115 160"');
    expect(print).toContain(' filter="url(#weft-shape-shadow-s1)"/>');
    expect(print).toContain('<defs><filter id="weft-shape-shadow-s1" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB"><feDropShadow dx="2.5" dy="5" stdDeviation="2.5 10" flood-color="#000000" flood-opacity="0.4"/></filter></defs>');
    // (A cqw is not always a whole number of px: it is rounded to a thousandth.)
    const fine = markup(block, 2, 12.5, 3);
    expect(fine).toContain("stroke-width:5px;");
    expect(fine).toContain("stroke-dasharray:12.5px 7.5px;");
    expect(markup(shape({ stroke: { enabled: true, color: "#000000", width: 0.3333, style: "solid", opacity: 1 } }), 1, 7.77)).toContain("stroke-width:2.59px;");
    // (A block without a width or height cannot be divided by: the room is worked out without it.)
    const flat0 = markup({ ...block, position: { width: 0, height: 0 } }, 2, 10, 3);
    expect(flat0).not.toMatch(/Infinity|NaN/);
    expect(flat0).toContain('viewBox="-30000 -30000 60100 60100"');
    // (A shadow that is off needs no room, and a block that is not drawn on its own is not drawn like this.)
    const flat = markup(shape(), 1, 10, 3);
    expect(flat).toContain('viewBox="0 0 100 100"');
    expect(flat).not.toContain("<filter");
    expect(markup(block, 2)).not.toContain("<filter");
    expect(markup(block, 2, 10)).toContain('viewBox="0 0 100 100"');
    // (Both a gradient and a shadow share the one defs.)
    const both = markup({ ...block, fill: gradient("linear") } as never, 2, 10, 3);
    expect(both.match(/<defs>/g)?.length).toBe(1);
    expect(both).toContain("</linearGradient><filter");
  });
});

// (What a DOM makes of markup: its own spelling of it.)
const parsed = (markup: string) => {
  const reference = element();
  reference.innerHTML = markup;
  return reference.innerHTML;
};

describe.each(MODES)("a shape drawn for %s", (mode) => {
  const block = {
    id: "s1",
    shapeKind: "ellipse",
    cornerRadii: { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 },
    sides: 6,
    starPoints: 5,
    starInnerRadius: 45,
    fill: { type: "solid", color: "#336699", opacity: 1 },
    stroke: { enabled: false, color: "#000000", width: 0.3, style: "solid", opacity: 1 },
    shadow: { enabled: false, color: "#000000", opacity: 0.35, blur: 1.5, offsetX: 0, offsetY: 0.8 },
    position: { width: 30, height: 30 },
  };

  it("is drawn the same way wherever it is, can be drawn again and goes away", () => {
    const root = element();
    const instance = renderShape(root, { block: block as never, slideAspect: 16 / 9 }, { mode });
    expect(root.innerHTML).toBe(parsed(shapeSvgMarkup(block as never, 16 / 9)));
    expect(find(root, "svg ellipse")?.getAttribute("fill")).toBe("#336699");
    instance.update({ block: { ...block, shapeKind: "polygon", fill: { type: "solid", color: "#ff0000", opacity: 1 } } as never, slideAspect: 16 / 9 });
    expect(find(root, "svg ellipse")).toBeNull();
    expect(find(root, "svg polygon")?.getAttribute("fill")).toBe("#ff0000");
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it("is drawn on its own when the place says how long a cqw is", () => {
    const root = element();
    const shadowed = { ...block, shadow: { ...block.shadow, enabled: true } };
    renderShape(root, { block: shadowed as never, slideAspect: 2 }, { mode, pxPerCqw: 12, bleedCqw: 2 });
    expect(root.innerHTML).toBe(parsed(shapeSvgMarkup(shadowed as never, 2, 12, 2)));
    expect(root.innerHTML).toContain("<filter");
  });
});

// ---- the arrow ------------------------------------------------------------------------------------------------------------------------

describe("what an arrow works out", () => {
  const arrow = (extra: Record<string, unknown> = {}) => ({
    id: "a1",
    position: { x: 10, y: 10, width: 40, height: 20 },
    points: [{ x: 0, y: 50 }, { x: 100, y: 50 }],
    arrowStyle: "plain",
    color: "#112233",
    width: 0.8,
    startHead: false,
    endHead: true,
    ...extra,
  });

  it("draws one svg that is not clipped, in the colour of the arrow - the head only where there is one", () => {
    const withHead = arrowSvgMarkup(arrow() as never, 2);
    expect(withHead.startsWith("<svg")).toBe(true);
    expect(withHead.endsWith("</svg>")).toBe(true);
    expect(withHead).toContain("#112233");
    const without = arrowSvgMarkup(arrow({ endHead: false }) as never, 2);
    expect(without).not.toBe(withHead);
    expect(without.length).toBeLessThan(withHead.length);
    expect(arrowSvgMarkup(arrow({ endHead: true, startHead: true }) as never, 2).length).toBeGreaterThan(withHead.length);
    // (A colour that is not a hex colour is the default's.)
    expect(arrowSvgMarkup(arrow({ color: "javascript:red" }) as never, 2)).toContain("#18181b");
    expect(arrowSvgMarkup(arrow({ color: "javascript:red" }) as never, 2)).not.toContain("javascript");
  });

  it("is drawn in each of its three styles, and the hand-drawn one the same every time for the same block - another for another block", () => {
    const plain = arrowSvgMarkup(arrow() as never, 2);
    const sketch = arrowSvgMarkup(arrow({ arrowStyle: "sketch" }) as never, 2);
    const ornate = arrowSvgMarkup(arrow({ arrowStyle: "ornate" }) as never, 2);
    expect(new Set([plain, sketch, ornate]).size).toBe(3);
    expect(arrowSvgMarkup(arrow({ arrowStyle: "sketch" }) as never, 2)).toBe(sketch);
    expect(arrowSvgMarkup(arrow({ arrowStyle: "sketch", id: "a2" }) as never, 2)).not.toBe(sketch);
    expect(arrowSvgMarkup(arrow({ id: "a2" }) as never, 2)).toBe(plain);
  });

  it("keeps the middle of a straight line halfway - and finds as many middles as there are segments", () => {
    expect(arrowCurveMiddles([{ x: 0, y: 0 }, { x: 100, y: 0 }]).map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([[50, 0]]);
    expect(arrowCurveMiddles([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }]).length).toBe(2);
    expect(arrowSegmentMiddles(arrow({ points: [{ x: 0, y: 50 }, { x: 100, y: 50 }] }) as never, 2).map((p) => [Math.round(p.x), Math.round(p.y)])).toEqual([[50, 50]]);
    expect(arrowSegmentMiddles(arrow({ points: [{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 0 }] }) as never, 2).length).toBe(2);
  });

  it("finds points that are evenly spaced along the curve: a count and one more of them, from end to end", () => {
    const even = arrowEvenPoints([{ x: 0, y: 0 }, { x: 100, y: 0 }], 4);
    expect(even.length).toBe(5);
    expect(even.map((p) => Math.round(p.x))).toEqual([0, 25, 50, 75, 100]);
    expect(even.every((p) => Math.round(p.y) === 0)).toBe(true);
  });
});

describe.each(MODES)("an arrow drawn for %s", (mode) => {
  const block = { id: "a1", position: { x: 10, y: 10, width: 40, height: 20 }, points: [{ x: 0, y: 80 }, { x: 45, y: 25 }, { x: 100, y: 50 }], arrowStyle: "plain", color: "#18181b", width: 0.8, startHead: false, endHead: true };

  it("is drawn the same way wherever it is, can be drawn again and goes away", () => {
    const root = element();
    const instance = renderArrow(root, { block: block as never, boxAspect: 2 }, { mode });
    expect(root.innerHTML).toBe(parsed(arrowSvgMarkup(block as never, 2)));
    expect(find(root, "svg")).not.toBeNull();
    instance.update({ block: { ...block, color: "#ff0000" } as never, boxAspect: 2 });
    expect(root.innerHTML).toContain("#ff0000");
    expect(root.innerHTML).not.toContain("#18181b");
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });
});


// ---- the code -------------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a code block drawn for %s", (mode) => {
  const props = (extra: Record<string, unknown> = {}) => ({ html: '<span class="hljs-keyword">let</span> x = 1;', theme: "monokai", fontSize: 13, transparentBackground: false, ...extra });
  const context = () => ({ mode, text: (key: string) => (key === "enterCode" ? "Code eingeben" : "") });

  it("is a box of the theme's colours with the highlighted text in a pre - at a size that scales with the slide", () => {
    const root = element();
    renderCode(root, props(), context());
    const box = find(root, ".weft-code") as HTMLElement;
    expect(box.getAttribute("class")).toBe("weft-code weft-code-theme-monokai");
    expect(box.getAttribute("style")).toBe("font-size:1.354cqw;");
    // (One element per line; the text in them is the code's own.)
    expect(find(root, ".weft-code > .weft-code-pre")?.innerHTML).toBe('<span class="weft-code-line" data-n="1"><span class="hljs-keyword">let</span> x = 1;</span>');
    expect(root.childNodes.length).toBe(1);
  });

  it("works the size out from px on a slide 960 wide, rounded to a thousandth", () => {
    for (const [px, cqw] of [[9.6, "1cqw"], [10, "1.042cqw"], [20, "2.083cqw"], [16, "1.667cqw"], [0, "0cqw"]] as [number, string][]) {
      const root = element();
      renderCode(root, props({ fontSize: px }), context());
      expect(find(root, ".weft-code")?.getAttribute("style"), String(px)).toBe(`font-size:${cqw};`);
    }
  });

  it("can have no background of its own", () => {
    const root = element();
    renderCode(root, props({ transparentBackground: true }), context());
    expect(find(root, ".weft-code")?.getAttribute("class")).toBe("weft-code weft-code-theme-monokai weft-code-transparent");
  });

  it("is drawn again with other code, another theme and size - and goes away", () => {
    const root = element();
    const instance = renderCode(root, props(), context());
    instance.update(props({ html: "<b>y</b>", theme: "nord", fontSize: 19.2, transparentBackground: true }));
    expect(find(root, ".weft-code")?.getAttribute("class")).toBe("weft-code weft-code-theme-nord weft-code-transparent");
    expect(find(root, ".weft-code")?.getAttribute("style")).toBe("font-size:2cqw;");
    expect(find(root, ".weft-code-pre")?.innerHTML).toBe('<span class="weft-code-line" data-n="1"><b>y</b></span>');
    expect(root.querySelectorAll(".weft-code").length).toBe(1);
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it(mode === "play" ? "shows nothing for a block without code" : "says what an empty block is for - and no more once it has code", () => {
    const root = element();
    const instance = renderCode(root, props({ html: "" }), context());
    if (mode === "play") {
      expect(find(root, ".weft-code-pre")?.innerHTML).toBe("");
      expect(find(root, ".weft-code-empty")).toBeNull();
    } else {
      expect(find(root, ".weft-code-pre > .weft-code-empty")?.textContent).toBe("Code eingeben");
      instance.update(props());
      expect(find(root, ".weft-code-empty")).toBeNull();
      instance.update(props({ html: "" }));
      expect(root.querySelectorAll(".weft-code-empty").length).toBe(1);
    }
  });

  it("is drawn in a place that has no words of its own", () => {
    const root = element();
    renderCode(root, props({ html: "" }), { mode });
    expect(find(root, ".weft-code-empty")).toBeNull();
    expect(find(root, ".weft-code-pre")?.textContent).toBe("");
  });

  it("can number its lines: the width of the column is told to the stylesheet, and the numbers are no part of the text", () => {
    const root = element();
    const instance = renderCode(root, props({ html: Array.from({ length: 12 }, (_, i) => `l${i}`).join("\n"), lineNumbers: true }), context());
    const box = find(root, ".weft-code") as HTMLElement;
    expect(box.getAttribute("class")).toBe("weft-code weft-code-theme-monokai weft-code-numbered");
    expect(box.getAttribute("style")).toContain("--weft-code-digits");
    expect(box.style.getPropertyValue("--weft-code-digits")).toBe("2");
    expect(root.querySelectorAll(".weft-code-line").length).toBe(12);
    expect(find(root, ".weft-code-line:nth-child(12)")?.getAttribute("data-n")).toBe("12");
    expect(find(root, ".weft-code-pre")?.textContent).toBe(Array.from({ length: 12 }, (_, i) => `l${i}`).join("\n"));
    instance.update(props({ lineNumbers: false }));
    expect(find(root, ".weft-code")?.getAttribute("class")).toBe("weft-code weft-code-theme-monokai");
  });

  it("highlights lines (an Aktionseffekt): the others fade, it stays through a redraw, and none takes it away", () => {
    const root = element();
    const instance = renderCode(root, props({ html: "a\nb\nc\nd" }), context());
    const box = find(root, ".weft-code") as HTMLElement;
    const marked = () => [...root.querySelectorAll(".weft-code-hl")].map((line) => line.getAttribute("data-n"));
    expect(box.classList.contains("weft-code-dim")).toBe(false);
    instance.highlight([2, 3], 400);
    expect(marked()).toEqual(["2", "3"]);
    expect(box.classList.contains("weft-code-dim")).toBe(true);
    expect(box.getAttribute("style")).toContain("--weft-code-fade:");
    instance.update(props({ html: "a\nb\nc\nd", fontSize: 20 }));
    expect(marked()).toEqual(["2", "3"]);
    expect(box.classList.contains("weft-code-dim")).toBe(true);
    instance.highlight([4], 0);
    expect(marked()).toEqual(["4"]);
    instance.highlight([], 400);
    expect(marked()).toEqual([]);
    expect(box.classList.contains("weft-code-dim")).toBe(false);
    // (Lines the code does not have are ignored, and so are nonsense numbers.)
    instance.highlight([0, -1, 99, 1], 100);
    expect(marked()).toEqual(["1"]);
  });
});

describe("the lines of a piece of highlighted code", () => {
  it("are one element each, with the line break at the end of each but the last", () => {
    expect(splitCodeLines("a\nb")).toBe('<span class="weft-code-line" data-n="1">a\n</span><span class="weft-code-line" data-n="2">b</span>');
    expect(splitCodeLines("")).toBe('<span class="weft-code-line" data-n="1"></span>');
    // (A line break at the end is an empty last line, as in an editor.)
    expect(splitCodeLines("a\n")).toBe('<span class="weft-code-line" data-n="1">a\n</span><span class="weft-code-line" data-n="2"></span>');
  });

  it("close a highlighting span that runs on at the end of its line and open it again in the next", () => {
    const html = '<span class="hljs-comment">/* a\nb */</span> x';
    const lines = splitCodeLines(html);
    expect(lines).toBe(
      '<span class="weft-code-line" data-n="1"><span class="hljs-comment">/* a</span>\n</span>' +
        '<span class="weft-code-line" data-n="2"><span class="hljs-comment">b */</span> x</span>',
    );
    // (Whatever the elements are, the text is the very text.)
    const text = (markup: string) => markup.replace(/<[^>]*>/g, "");
    expect(text(lines)).toBe(text(html));
  });

  it("know the lines that are marked, and how many digits the numbers have", () => {
    expect(splitCodeLines("a\nb\nc", [2])).toContain('class="weft-code-line weft-code-hl" data-n="2"');
    expect(splitCodeLines("a\nb\nc", [2]).match(/weft-code-hl/g)?.length).toBe(1);
    expect(lineNumberDigits("a")).toBe(1);
    expect(lineNumberDigits(Array(9).fill("x").join("\n"))).toBe(1);
    expect(lineNumberDigits(Array(10).fill("x").join("\n"))).toBe(2);
    expect(lineNumberDigits(Array(100).fill("x").join("\n"))).toBe(3);
  });
});

// ---- the formula ----------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a formula drawn for %s", (mode) => {
  const props = (extra: Record<string, unknown> = {}) => ({ html: '<span class="katex">x</span>', color: "", ...extra });
  const context = () => ({ mode, text: (key: string) => (key === "enterFormula" ? "Formel eingeben" : "") });
  type Size = { clientWidth?: number; clientHeight?: number; offsetWidth?: number; offsetHeight?: number };
  const sizes = new Map<Element, Size>();
  const observers: { callback: () => void; observed: Element[]; disconnected: boolean }[] = [];

  beforeAll(() => {
    const proto = (window as unknown as { HTMLElement: { prototype: object } }).HTMLElement.prototype;
    for (const name of ["clientWidth", "clientHeight", "offsetWidth", "offsetHeight"] as const) {
      Object.defineProperty(proto, name, { configurable: true, get(this: Element) { return sizes.get(this)?.[name]; } });
    }
  });
  const observing = () => {
    observers.length = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        entry = { callback: () => {}, observed: [] as Element[], disconnected: false };
        constructor(callback: () => void) {
          this.entry.callback = callback;
          observers.push(this.entry);
        }
        observe(target: Element) {
          this.entry.observed.push(target);
        }
        disconnect() {
          this.entry.disconnected = true;
        }
      },
    );
  };

  it("is a box with the typeset formula in it, hidden until it is fitted", () => {
    observing();
    const root = element();
    renderTex(root, props(), context());
    expect(find(root, ".weft-tex > .weft-tex-inner")?.innerHTML).toBe('<span class="katex">x</span>');
    expect(find(root, ".weft-tex-inner")?.getAttribute("style")).toBeNull();
    expect(root.getAttribute("style")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("is scaled to fit its box - the whole formula, centred - at once where the box is laid out, and again when the box or the formula changes size", () => {
    observing();
    const root = element();
    renderTex(root, props(), context());
    const box = find(root, ".weft-tex") as HTMLElement;
    const inner = find(root, ".weft-tex-inner") as HTMLElement;
    // (Not laid out yet: nothing is fitted.)
    expect(inner.getAttribute("style")).toBeNull();
    expect(observers.length).toBe(1);
    expect(observers[0].observed).toEqual([box, inner]);
    sizes.set(box, { clientWidth: 200, clientHeight: 100 });
    sizes.set(inner, { offsetWidth: 100, offsetHeight: 100 });
    observers[0].callback();
    expect(inner.style.transform).toBe("translate(50px, 0px) scale(1)");
    expect(inner.style.visibility).toBe("inherit");
    // (Too wide for the box: scaled down by the width, centred downwards.)
    sizes.set(box, { clientWidth: 100, clientHeight: 100 });
    sizes.set(inner, { offsetWidth: 200, offsetHeight: 50 });
    observers[0].callback();
    expect(inner.style.transform).toBe("translate(0px, 37.5px) scale(0.5)");
    // (Too high: by the height.)
    sizes.set(inner, { offsetWidth: 50, offsetHeight: 400 });
    observers[0].callback();
    expect(inner.style.transform).toBe("translate(43.75px, 0px) scale(0.25)");
    // (A formula without size, or a box without, is left as it is.)
    sizes.set(inner, { offsetWidth: 0, offsetHeight: 10 });
    observers[0].callback();
    expect(inner.style.transform).toBe("translate(43.75px, 0px) scale(0.25)");
    sizes.set(inner, { offsetWidth: 10, offsetHeight: 10 });
    sizes.set(box, { clientWidth: 0, clientHeight: 100 });
    observers[0].callback();
    expect(inner.style.transform).toBe("translate(43.75px, 0px) scale(0.25)");
    vi.unstubAllGlobals();
    sizes.clear();
  });

  it("is fitted when it is drawn into a box that is laid out already", () => {
    observing();
    const root = element();
    // (The box is made by the function: its size is given as soon as it is there.)
    const create = document.createElement.bind(document);
    const made: Element[] = [];
    vi.spyOn(document, "createElement").mockImplementation(((tag: string) => {
      const created = create(tag);
      made.push(created);
      if (tag === "div" && made.filter((e) => e.tagName === "DIV").length === 1) sizes.set(created, { clientWidth: 300, clientHeight: 100 });
      if (tag === "div" && made.filter((e) => e.tagName === "DIV").length === 2) sizes.set(created, { offsetWidth: 150, offsetHeight: 50 });
      return created;
    }) as never);
    renderTex(root, props(), context());
    vi.restoreAllMocks();
    expect((find(root, ".weft-tex-inner") as HTMLElement).style.transform).toBe("translate(0px, 0px) scale(2)");
    vi.unstubAllGlobals();
    sizes.clear();
  });

  it("has the colour of the whole formula on what it is drawn into - and none, the block's own, when it has none", () => {
    observing();
    const root = element();
    const instance = renderTex(root, props({ color: "#ff3300" }), context());
    expect(root.style.color).toBe("#ff3300");
    instance.update(props({ color: "" }));
    expect(root.style.color).toBe("");
    instance.update(props({ color: "blue" }));
    expect(root.style.color).toBe("blue");
    vi.unstubAllGlobals();
  });

  it("is drawn again with another formula - the observer of the old one let go - and goes away", () => {
    observing();
    const root = element();
    const instance = renderTex(root, props(), context());
    instance.update(props({ html: "<b>y</b>" }));
    expect(find(root, ".weft-tex-inner")?.innerHTML).toBe("<b>y</b>");
    expect(root.querySelectorAll(".weft-tex").length).toBe(1);
    expect(observers.length).toBe(2);
    expect(observers[0].disconnected).toBe(true);
    expect(observers[1].disconnected).toBe(false);
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
    expect(observers[1].disconnected).toBe(true);
    vi.unstubAllGlobals();
  });

  it("is fitted when the window is resized in a place that has no observer - and not any more once it is gone", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const added: string[] = [];
    const removed: string[] = [];
    const target = window as unknown as Record<string, unknown>;
    // (linkedom's window has no listeners of its own: what the function asks of it is noted.)
    target.addEventListener = (type: string) => void added.push(type);
    target.removeEventListener = (type: string) => void removed.push(type);
    const root = element();
    const instance = renderTex(root, props(), context());
    expect(added).toEqual(["resize"]);
    expect(removed).toEqual([]);
    instance.destroy();
    expect(removed).toEqual(["resize"]);
    delete target.addEventListener;
    delete target.removeEventListener;
    vi.unstubAllGlobals();
  });

  it(mode === "play" ? "shows nothing for a block without a formula (the box is there, empty)" : "says what an empty block is for - and a formula again once it has one", () => {
    observing();
    const root = element();
    const instance = renderTex(root, props({ html: "" }), context());
    if (mode === "play") {
      expect(find(root, ".weft-tex-inner")?.innerHTML).toBe("");
      expect(find(root, ".weft-edit-block-placeholder")).toBeNull();
    } else {
      expect(find(root, ".weft-edit-block-placeholder")?.textContent).toBe("Formel eingeben");
      expect(find(root, ".weft-tex")).toBeNull();
      expect(observers.length).toBe(0);
      instance.update(props());
      expect(find(root, ".weft-edit-block-placeholder")).toBeNull();
      expect(find(root, ".weft-tex-inner")?.innerHTML).toBe('<span class="katex">x</span>');
    }
    vi.unstubAllGlobals();
  });

  it("is drawn in a place that has no words of its own", () => {
    observing();
    const root = element();
    renderTex(root, props({ html: "" }), { mode });
    expect(find(root, ".weft-edit-block-placeholder")).toBeNull();
    expect(find(root, ".weft-tex")).not.toBeNull();
    vi.unstubAllGlobals();
  });
});

// ---- the image slider ---------------------------------------------------------------------------------------------------------------------

describe("what an image slider works out", () => {
  const P = (x: number, y: number) => ({ x, y });
  const apply = (m: number[], p: { x: number; y: number }) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

  it("takes three points onto three points - shifted, turned, stretched", () => {
    const from = [P(0.25, 0.25), P(0.75, 0.25), P(0.5, 0.75)];
    const to = [P(0.1, 0.4), P(0.5, 0.35), P(0.3, 0.9)];
    const m = affineFromPoints(from, to) as number[];
    expect(m).not.toBeNull();
    from.forEach((p, i) => {
      const got = apply(m, p);
      expect(got.x).toBeCloseTo(to[i].x, 9);
      expect(got.y).toBeCloseTo(to[i].y, 9);
    });
  });

  it("is the identity where both sets of points are the same, and a pure shift/zoom where they are", () => {
    const from = [P(0, 0), P(1, 0), P(0, 1)];
    expect(affineFromPoints(from, from)?.map((v) => Math.round(v * 1e9) / 1e9)).toEqual([1, 0, 0, 1, 0, 0]);
    // twice as large, shifted by (5, 7)
    expect(affineFromPoints(from, [P(5, 7), P(7, 7), P(5, 9)])?.map((v) => Math.round(v * 1e9) / 1e9)).toEqual([2, 0, 0, 2, 5, 7]);
  });

  it("has no map where the points lie on one line", () => {
    expect(affineFromPoints([P(0, 0), P(0.5, 0.5), P(1, 1)], [P(0, 0), P(1, 0), P(0, 1)])).toBeNull();
    expect(affineFromPoints([P(0.2, 0.2), P(0.2, 0.2), P(0.9, 0.1)], [P(0, 0), P(1, 0), P(0, 1)])).toBeNull();
  });

  it("makes the CSS matrix of a picture of a size - none for points on a line, the default points where there are none", () => {
    expect(imageSliderTransform(undefined, undefined, 200, 100)).toBe("matrix(1,0,0,1,0,0)");
    expect(imageSliderTransform([P(0.1, 0.1), P(0.2, 0.2), P(0.3, 0.3)], undefined, 200, 100)).toBeNull();
    // (the points are fractions of the picture: 100 px wide, 100 px high -> 200 x 100 px of the frame)
    expect(imageSliderTransform([P(0, 0), P(1, 0), P(0, 1)], [P(0, 0), P(0.5, 0), P(0, 1)], 200, 100)).toBe("matrix(0.5,0,0,1,0,0)");
  });
});

describe("what an image slider works out with four points (the perspective)", () => {
  const P = (x: number, y: number) => ({ x, y });
  const square = [P(0, 0), P(100, 0), P(100, 100), P(0, 100)];
  const apply = (h: number[], p: { x: number; y: number }) => {
    const w = h[6] * p.x + h[7] * p.y + 1;
    return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
  };

  it("takes four points onto four points - a square onto a trapezoid", () => {
    const trapezoid = [P(20, 10), P(80, 10), P(110, 90), P(-10, 90)];
    const h = homographyFromPoints(square, trapezoid) as number[];
    expect(h).not.toBeNull();
    square.forEach((p, i) => {
      expect(apply(h, p).x).toBeCloseTo(trapezoid[i].x, 6);
      expect(apply(h, p).y).toBeCloseTo(trapezoid[i].y, 6);
    });
    // (In perspective: the middle of the square does not land in the middle of the four corners.)
    expect(apply(h, P(50, 50)).y).toBeLessThan(50);
  });

  it("has no map where three of the points lie on one line", () => {
    const line = [P(0, 0), P(50, 0), P(100, 0), P(0, 100)];
    expect(homographyFromPoints(line, square)).toBeNull();
    expect(homographyFromPoints(square, line)).toBeNull();
  });

  it("makes a CSS matrix3d that leaves a picture where it is for the same points, and none that would turn it inside out", () => {
    const m = imageSliderTransform(undefined, undefined, 200, 100, true) as string;
    expect(m.startsWith("matrix3d(")).toBe(true);
    const numbers = m.slice(9, -1).split(",").map((v) => Math.round(Number(v) * 1e9) / 1e9 + 0);
    expect(numbers).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    // (A small square in the middle of the picture stretched to a steep trapezoid: the corners of the picture would go behind the viewer.)
    const own = [P(0.45, 0.45), P(0.55, 0.45), P(0.55, 0.55), P(0.45, 0.55)];
    const steep = [P(0.49, 0.2), P(0.51, 0.2), P(0.9, 0.8), P(0.1, 0.8)];
    expect(imageSliderTransform(own, steep, 100, 100, true)).toBeNull();
  });

  it("completes the points of a picture: three chosen ones stay when a fourth is asked for", () => {
    const three = [P(0.1, 0.1), P(0.9, 0.1), P(0.9, 0.9)];
    expect(imageSliderPoints(three, 4)).toEqual([...three, P(0.25, 0.75)]);
    expect(imageSliderPoints(three, 3)).toBe(three);
    expect(imageSliderPoints([...three, P(0.1, 0.9)], 3)).toEqual(three);
  });
});

describe.each(MODES)("an image slider drawn for %s", (mode) => {
  const item = (id: string, src: string, label = "") => ({ id, src, label });
  const props = (items = [item("a", "a.png", "Alt"), item("b", "b.png", "Neu"), item("c", "c.png", "")]) => ({ items });
  const context = () => ({ mode, picture: (n: number, total: number) => `Bild ${n} von ${total}` });
  const key = (target: Element, name: string) => target.dispatchEvent(Object.assign(new window.Event("keydown", { bubbles: true, cancelable: true }), { key: name }));
  const clipOf = (root: Element, k: number) => root.querySelectorAll(".weft-imgslider-clip")[k].getAttribute("style") ?? "";

  it("is the first picture with every further one over it and a slider for each", () => {
    const root = element();
    renderImageSlider(root, props(), context());
    expect(root.querySelectorAll(".weft-imgslider-image").length).toBe(1);
    expect(find(root, ".weft-imgslider-image")?.getAttribute("src")).toBe("a.png");
    expect(root.querySelectorAll(".weft-imgslider-clip").length).toBe(2);
    expect(root.querySelectorAll(".weft-imgslider-row").length).toBe(2);
    expect(root.querySelectorAll('[role="slider"]').length).toBe(2);
    // (A slider is named by its caption, else by the number of the picture.)
    expect(root.querySelectorAll('[role="slider"]')[0].getAttribute("aria-label")).toBe("Neu");
    expect(root.querySelectorAll('[role="slider"]')[1].getAttribute("aria-label")).toBe("Bild 3 von 3");
  });

  it(mode === "thumbnail" || mode === "print" ? "shows half of every further picture (a picture of what the learner sees) and cannot be used" : "starts with nothing of the further pictures seen, and a key moves a slider", () => {
    const root = element();
    renderImageSlider(root, props(), context());
    const handle = root.querySelectorAll('[role="slider"]')[0];
    if (mode === "thumbnail" || mode === "print") {
      expect(clipOf(root, 0)).toContain("inset(0 50% 0 0)");
      expect(handle.getAttribute("aria-valuenow")).toBe("50");
      expect(handle.getAttribute("tabindex")).toBe("-1");
      key(handle, "ArrowRight");
      expect(clipOf(root, 0)).toContain("inset(0 50% 0 0)");
    } else {
      expect(clipOf(root, 0)).toContain("inset(0 100% 0 0)");
      expect(handle.getAttribute("aria-valuenow")).toBe("0");
      key(handle, "ArrowRight");
      expect(handle.getAttribute("aria-valuenow")).toBe("5");
      expect(clipOf(root, 0)).toContain("inset(0 95% 0 0)");
      // (The other slider is its own.)
      expect(clipOf(root, 1)).toContain("inset(0 100% 0 0)");
      key(handle, "End");
      expect(clipOf(root, 0)).toContain("inset(0 0% 0 0)");
      key(handle, "ArrowRight");
      expect(handle.getAttribute("aria-valuenow")).toBe("100");
      key(handle, "Home");
      expect(handle.getAttribute("aria-valuenow")).toBe("0");
    }
  });

  it("leaves out a picture without a file, keeps the sliders where they were when it is drawn again, and goes away", () => {
    const root = element();
    const instance = renderImageSlider(root, props([item("a", "a.png"), item("x", ""), item("b", "b.png", "Neu")]), context());
    expect(root.querySelectorAll(".weft-imgslider-row").length).toBe(1);
    if (mode === "play" || mode === "edit") key(root.querySelector('[role="slider"]') as Element, "End");
    instance.update(props([item("a", "a.png"), item("b", "b.png", "Neu"), item("c", "c.png")]));
    expect(root.querySelectorAll(".weft-imgslider-row").length).toBe(2);
    if (mode === "play" || mode === "edit") expect(clipOf(root, 0)).toContain("inset(0 0% 0 0)");
    instance.destroy();
  });

  it("is an empty box for fewer than one picture, and a plain picture for one", () => {
    const root = element();
    renderImageSlider(root, props([]), context());
    expect(root.querySelectorAll(".weft-imgslider-image").length).toBe(0);
    renderImageSlider(root, props([item("a", "a.png")]), context());
    expect(root.querySelectorAll(".weft-imgslider-image").length).toBe(1);
    expect(root.querySelectorAll(".weft-imgslider-row").length).toBe(0);
  });
});

// ---- the table --------------------------------------------------------------------------------------------------------------------------

describe.each(MODES)("a table drawn for %s", (mode) => {
  const columns = [{ id: "c1", width: 1, align: "left" as const }, { id: "c2", width: 3, align: "right" as const }];
  const cell = (id: string, row: string, column: string, html: string, extra = {}) => ({ id, row, column, html, ...extra });
  const props = {
    columns,
    rows: [{ id: "r1" }, { id: "r2" }, { id: "r3" }],
    cells: [
      cell("a", "r1", "c1", "Stoff"),
      cell("b", "r1", "c2", "Menge"),
      cell("c", "r2", "c1", "<b>Wasser</b>", { fill: "#103060" }),
      cell("d", "r2", "c2", "6"),
      cell("e", "r3", "c1", "zusammen", { colSpan: 2 }),
      cell("f", "r3", "c2", "verdeckt"),
    ],
    tableStyle: "stripes" as const,
    headerRow: true,
    headerColumn: true,
    fontSize: 2,
  };
  const context = () => ({ mode, applyVariables: vi.fn() });

  it("is drawn with its headings, widths, alignment, highlight and merged cell, drawn again and taken away", () => {
    const root = element();
    const instance = renderTable(root, props, context());
    const table = find(root, ".weft-table") as HTMLTableElement;
    expect(table.className).toContain("is-stripes");
    expect([...root.querySelectorAll("col")].map((col) => col.getAttribute("style"))).toEqual([expect.stringContaining("width:25"), expect.stringContaining("width:75")]);
    expect([...root.querySelectorAll("thead th")].map((th) => th.textContent)).toEqual(["Stoff", "Menge"]);
    const body = [...root.querySelectorAll("tbody tr")];
    expect(body[0].firstElementChild?.tagName).toBe("TH");
    expect(body[0].firstElementChild?.getAttribute("style")).toContain("#103060");
    expect(body[0].firstElementChild?.getAttribute("style")).toContain("#ffffff");
    expect(body[0].lastElementChild?.getAttribute("style")).toContain("right");
    expect(body[1].children).toHaveLength(1);
    expect(body[1].textContent).toBe("zusammen");
    instance.update({ ...props, headerRow: false, headerColumn: false });
    expect(root.querySelector("thead")).toBeNull();
    expect(root.querySelector("th")).toBeNull();
    instance.destroy();
    expect(root.childNodes.length).toBe(0);
  });

  it("hands every cell to whoever puts the values of variables in", () => {
    const ctx = context();
    renderTable(element(), props, ctx);
    expect(ctx.applyVariables).toHaveBeenCalledTimes(5);
  });
});

describe("the layout of a table", () => {
  it("cuts a merged cell off at the edge and never lets two lie on one another", () => {
    const layout = tableLayout({
      columns: [{ id: "1" }, { id: "2" }],
      rows: [{ id: "a" }, { id: "b" }],
      cells: [
        { id: "x", row: "a", column: "2", colSpan: 9, rowSpan: 9 },
        { id: "y", row: "b", column: "1", colSpan: 2 },
      ],
    } as never);
    expect(layout.map((row) => row.cells.map((p) => [p.column, p.colSpan, p.rowSpan]))).toEqual([[[0, 1, 1], [1, 1, 2]], [[0, 1, 1]]]);
    expect(tableHeaderRows(layout, true)).toBe(2);
    expect(tableHeaderRows(layout, false)).toBe(0);
  });

  it("writes black on light and white on dark", () => {
    expect([tableInk("#fde68a"), tableInk("#103060"), tableInk(undefined), tableInk("red")]).toEqual(["#000000", "#ffffff", "", ""]);
  });
});
