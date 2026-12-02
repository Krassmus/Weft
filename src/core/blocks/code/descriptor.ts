import { DEFAULT_CODE_THEME } from "../../code/codeThemes";
import type { CodeBlock } from "../../types";
import type { BlockDescriptor } from "../types";

/**
 * A piece of program code, highlighted (highlight.js): the code, the language it is in (or "auto"), the colours (`theme`) and the size of the type. The
 * words of it are not translated and nothing is put in for a {{placeholder}}: it is shown as it is. The player, the thumbnails and the PDF draw it
 * with one function (blocks/code/render.js) from the code highlighted ahead of time (buildRuntimeHtml.ts, which also embeds the theme's CSS); on the
 * canvas it is typed straight into the block (CodeView), over the highlighted copy. A code block has one Aktionseffekt of its own, "Hervorhebung"
 * (`highlight`): it highlights lines of the code (ActionEffect.lines), the others fade, and the code scrolls to them.
 */
export const codeBlock: BlockDescriptor<CodeBlock> = {
  kind: "code",
  version: 1,
  cliName: "Code",
  schemaDefinition: "CodeBlock",
  description: "Ein Stück Programmtext mit Syntaxfarben: der Text (`code`), die Sprache (`language`, eine Kennung von highlight.js oder \"auto\"), das Farbschema (`theme`), die Schriftgröße (`fontSize`), `transparentBackground` (ohne den Hintergrund des Schemas) und `lineNumbers` (Zeilennummern anzeigen). Als Aktionseffekt hat ein Code-Block die Hervorhebung: `{\"type\": \"highlight\", \"durationMs\": 400, \"lines\": [2, 3]}` in `actionEffects` hebt diese Zeilen (ab 1 gezählt) hervor, die anderen werden blasser, und der Code scrollt zu ihnen, wenn sie nicht zu sehen sind; ohne `lines` hebt der Effekt eine Hervorhebung wieder auf.",
  placement: { pageOnly: false, box: { x: 10, y: 30, width: 80, height: 40 } },
  fields: {
    code: { type: "text", shown: true },
    language: { type: "text", sample: "javascript" },
    theme: { type: "text", sample: DEFAULT_CODE_THEME },
    fontSize: { type: "number", min: 1 },
    transparentBackground: { type: "bool" },
    lineNumbers: { type: "bool" },
  },
  actionEffectTypes: ["highlight"],
  defaults: () => ({
    kind: "code",
    code: 'function greet(name) {\n  return "Hello, " + name + "!";\n}\n\nconsole.log(greet("Weft"));',
    language: "javascript",
    theme: DEFAULT_CODE_THEME,
    fontSize: 13,
  }),
  summary: (block) => `${block.language}: ${(block.code.split("\n")[0] ?? "").slice(0, 50)}`,
};
