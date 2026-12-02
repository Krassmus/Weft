/** What the block says: the code highlighted, as HTML, and how it looks. */
export interface CodeRenderProps {
  html: string;
  /** The id of a theme (core/code/codeThemes.ts). */
  theme: string;
  /** In px on a slide 960 px wide. */
  fontSize: number;
  transparentBackground?: boolean;
  /** Puts the number of each line at its left. */
  lineNumbers?: boolean;
}

/** What the place it is drawn in provides. */
export interface CodeRenderContext {
  mode: "play" | "edit" | "thumbnail" | "print";
  /** The editor's own words: "enterCode" (what a block without code says outside the player). */
  text?(key: "enterCode"): string;
}

/** Draws the code into `root`; `update` draws it again. */
export function renderCode(
  root: HTMLElement,
  props: CodeRenderProps,
  ctx: CodeRenderContext,
): {
  update(props: CodeRenderProps): void;
  /** The Aktionseffekt "Hervorhebung": `lines` (from 1; none takes it away) stay, the others fade, and the code scrolls to them if they are out of sight - in `durationMs`. */
  highlight(lines: number[] | null, durationMs: number): void;
  destroy(): void;
};

/** The highlighted code as one `<span class="weft-code-line" data-n="…">` per line; `marked` (from 1) get the class `weft-code-hl`. */
export function splitCodeLines(html: string, marked?: number[]): string;

/** How many digits the biggest line number of `code` has. */
export function lineNumberDigits(code: string): number;
