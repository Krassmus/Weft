import QRCode from "qrcode";
// The LMS client library (Stud.IP counterpart lives in its plugin) - embedded unchanged, ahead of the
// player, which talks to it (see syncLms in player.runtime.js).
import vanillaLmSource from "./VanillaLM.js?raw";
import { describedKinds, isInvisibleKind } from "../blocks/registry";
import { describeLicense, licenseOfModule } from "../license/licenses";
import arrowRenderSource from "../blocks/arrow/render.js?raw";
import shapeRenderSource from "../blocks/shape/render.js?raw";
import revealerGeometrySource from "./revealerGeometry.js?raw";
import accentContrastSource from "./accentContrast.js?raw";
import linkIconsSource from "./linkIcons.js?raw";
import imageGeometrySource from "./imageGeometry.js?raw";
import filesCryptoSource from "./filesCrypto.js?raw";
import solutionRenderSource from "../blocks/solution/render.js?raw";
import iframeRenderSource from "../blocks/iframe/render.js?raw";
import iframeCss from "../blocks/iframe/render.css?raw";
import linkRenderSource from "../blocks/link/render.js?raw";
import linkCss from "../blocks/link/render.css?raw";
import progressRenderSource from "../blocks/progress/render.js?raw";
import progressCss from "../blocks/progress/render.css?raw";
import languageRenderSource from "../blocks/language/render.js?raw";
import languageCss from "../blocks/language/render.css?raw";
import checkerRenderSource from "../blocks/checker/render.js?raw";
import checkerCss from "../blocks/checker/render.css?raw";
import buttonRenderSource from "../blocks/button/render.js?raw";
import buttonCss from "../blocks/button/render.css?raw";
import textRenderSource from "../blocks/text/render.js?raw";
import textCss from "../blocks/text/render.css?raw";
import listRenderSource from "../blocks/list/render.js?raw";
import listCss from "../blocks/list/render.css?raw";
import tableRenderSource from "../blocks/table/render.js?raw";
import tableCss from "../blocks/table/render.css?raw";
import clozeRenderSource from "../blocks/cloze/render.js?raw";
import clozeCss from "../blocks/cloze/render.css?raw";
import quizRenderSource from "../blocks/quiz/render.js?raw";
import revealerRenderSource from "../blocks/revealer/render.js?raw";
import revealerCss from "../blocks/revealer/render.css?raw";
import matchingRenderSource from "../blocks/matching/render.js?raw";
import matchingCss from "../blocks/matching/render.css?raw";
import sortRenderSource from "../blocks/sort/render.js?raw";
import sortCss from "../blocks/sort/render.css?raw";
import codeRenderSource from "../blocks/code/render.js?raw";
import codeCss from "../blocks/code/render.css?raw";
import imageSliderRenderSource from "../blocks/imageslider/render.js?raw";
import imageSliderCss from "../blocks/imageslider/render.css?raw";
import texRenderSource from "../blocks/tex/render.js?raw";
import texCss from "../blocks/tex/render.css?raw";
import timeMarksSource from "./timeMarks.js?raw";
import playerRuntimeSource from "./player.runtime.js?raw";
import quizCardCss from "./quizCard.css?raw";
import playerRuntimeCss from "./player.runtime.css?raw";
import stageThemeCss from "./stageTheme.css?raw";
import { toRuntimeModule } from "./runtimeModule";
import { parseExpression } from "../document/expressions";
import { autonymLabel } from "../i18n/languages";
import { playerStringsFor } from "../i18n/playerStrings";
import type { Expr } from "../document/expressions";
import { isComputedVariable } from "../document/variables";
import { buildCodeThemeCss } from "../code/codeThemes";
import { highlightCodeToHtml } from "../code/highlight";
import { buildKatexCss } from "../tex/katexCss";
import { renderTexToHtml } from "../tex/renderTex";
import type { Block, IframeBlock, TexBlock, WeftModule } from "../types";

/**
 * Produces the stand-alone index.html for a module: same function for the real HTML export
 * (assetUrls empty, images resolved as relative assets/<id>_<name> paths written into the zip)
 * and for the editor's live sandboxed-iframe preview (assetUrls pre-resolved to data: URIs,
 * since a sandboxed srcDoc iframe has an opaque origin and can't reach the app's blob: URLs).
 * fontFaceCss is built the same asymmetric way - see core/fonts/fontFaceCss.ts and its two
 * callers (pack.ts for export, buildInlineFontFaceCss.ts for both).
 *
 * startPageId is preview-only (pack.ts's own export call never passes one, so a real exported
 * module always starts from its actual beginning like a real learner would) - it's the page
 * "Abspielen" should open directly on, e.g. whichever slide was selected in the editor (see
 * Canvas.tsx/PresentationView.tsx). Kept out of the `module` object itself (a plain sibling
 * script tag instead, same as assetUrls/qrCodeSvgs) since it's a preview-session detail, not
 * document content - it has no business being part of WeftModule's own persisted shape.
 *
 * startLanguage is preview-only in the same way: the language the editor was showing, so "Abspielen"
 * starts in it. A real export never passes one - the player then picks the learner's browser language
 * (or the module's default).
 *
 * savesViaHost is preview-only as well: the page the module runs in saves the files it offers for download (see
 * PreviewFrame.tsx), since a sandboxed frame can't.
 */
export async function buildRuntimeHtml(
  module: WeftModule,
  assetUrls: Record<string, string> = {},
  fontFaceCss = "",
  startPageId: string | null = null,
  startLanguage: string | null = null,
  savesViaHost = false,
): Promise<string> {
  const qrCodeSvgs = await buildQrCodeSvgs(module);
  const texHtml = buildTexHtml(module);
  const hasTex = Object.keys(texHtml).length > 0;
  const { codeHtml, codeThemeIds } = buildCodeHtml(module);
  const computedExpressions = buildComputedExpressions(module);

  // Escaping every "<" keeps the embedded JSON from ever containing a literal "</script>",
  // while remaining valid JSON (< decodes back to "<" on JSON.parse).
  const moduleJson = JSON.stringify(toRuntimeModule(module)).replace(/</g, "\\u003c");
  const assetUrlsJson = JSON.stringify(assetUrls).replace(/</g, "\\u003c");
  const qrCodeSvgsJson = JSON.stringify(qrCodeSvgs).replace(/</g, "\\u003c");
  const texHtmlJson = JSON.stringify(texHtml).replace(/</g, "\\u003c");
  const codeHtmlJson = JSON.stringify(codeHtml).replace(/</g, "\\u003c");
  const computedJson = JSON.stringify(computedExpressions).replace(/</g, "\\u003c");
  // The kinds of block nothing of which is seen when a page is played (a logic block): the descriptors say.
  const invisibleKindsJson = JSON.stringify(describedKinds().filter(isInvisibleKind));
  const languageLabelsJson = JSON.stringify(Object.fromEntries(module.languages.map((l) => [l, autonymLabel(l)]))).replace(
    /</g,
    "\\u003c",
  );
  // The player's own fixed texts (see playerStrings.ts), for exactly the languages this module offers
  // ("" = a module without languages, which keeps its German).
  const uiStringsJson = JSON.stringify(
    Object.fromEntries((module.languages.length > 0 ? module.languages : [null]).map((l) => [l ?? "", playerStringsFor(l)])),
  ).replace(/</g, "\\u003c");
  const startLanguageJson = JSON.stringify(startLanguage).replace(/</g, "\\u003c");
  const startPageIdJson = JSON.stringify(startPageId).replace(/</g, "\\u003c");

  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(module.title)}</title>
${licenseHead(module)}
<style>${stageThemeCss}</style>
<style>${quizCardCss}</style>
<style>${iframeCss}</style>
<style>${linkCss}</style>
<style>${progressCss}</style>
<style>${languageCss}</style>
<style>${checkerCss}</style>
<style>${buttonCss}</style>
<style>${textCss}</style>
<style>${listCss}</style>
<style>${tableCss}</style>
<style>${clozeCss}</style>
<style>${revealerCss}</style>
<style>${matchingCss}</style>
<style>${sortCss}</style>
<style>${codeCss}</style>
<style>${imageSliderCss}</style>
<style>${texCss}</style>
<style>${playerRuntimeCss}</style>
<style>${fontFaceCss}</style>
${codeThemeIds.size > 0 ? `<style>${buildCodeThemeCss(codeThemeIds)}</style>\n` : ""}${hasTex ? `<style>${buildKatexCss()}</style>\n` : ""}</head>
<body>
<div id="weft-root"></div>
<script id="weft-data" type="application/json">${moduleJson}</script>
<script id="weft-asset-urls" type="application/json">${assetUrlsJson}</script>
<script id="weft-qr-codes" type="application/json">${qrCodeSvgsJson}</script>
<script id="weft-computed" type="application/json">${computedJson}</script>
<script id="weft-invisible-kinds" type="application/json">${invisibleKindsJson}</script>
<script id="weft-code-html" type="application/json">${codeHtmlJson}</script>
<script id="weft-tex-html" type="application/json">${texHtmlJson}</script>
<script id="weft-start-page" type="application/json">${startPageIdJson}</script>
<script id="weft-languages" type="application/json">${languageLabelsJson}</script>
<script id="weft-ui-strings" type="application/json">${uiStringsJson}</script>
<script id="weft-start-language" type="application/json">${startLanguageJson}</script>
<script id="weft-save-via-host" type="application/json">${savesViaHost ? "true" : "false"}</script>
<script>${vanillaLmSource.replace(/<\/script/gi, "<\\/script")}</script>
<script>${arrowRenderSource.replace(/^export /gm, "")}</script>
<script>${shapeRenderSource.replace(/^export /gm, "")}</script>
<script>${revealerGeometrySource.replace(/^export /gm, "")}</script>
<script>${accentContrastSource.replace(/^export /gm, "")}</script>
<script>${linkIconsSource.replace(/^export /gm, "")}</script>
<script>${imageGeometrySource.replace(/^export /gm, "")}</script>
<script>${timeMarksSource.replace(/^export /gm, "")}</script>
<script>${filesCryptoSource.replace(/^export /gm, "")}</script>
<script>${solutionRenderSource.replace(/^export /gm, "")}</script>
<script>${iframeRenderSource.replace(/^export /gm, "")}</script>
<script>${linkRenderSource.replace(/^export /gm, "")}</script>
<script>${progressRenderSource.replace(/^export /gm, "")}</script>
<script>${languageRenderSource.replace(/^export /gm, "")}</script>
<script>${checkerRenderSource.replace(/^export /gm, "")}</script>
<script>${buttonRenderSource.replace(/^export /gm, "")}</script>
<script>${textRenderSource.replace(/^export /gm, "")}</script>
<script>${listRenderSource.replace(/^export /gm, "")}</script>
<script>${tableRenderSource.replace(/^export /gm, "")}</script>
<script>${clozeRenderSource.replace(/^export /gm, "")}</script>
<script>${quizRenderSource.replace(/^export /gm, "")}</script>
<script>${revealerRenderSource.replace(/^export /gm, "")}</script>
<script>${matchingRenderSource.replace(/^export /gm, "")}</script>
<script>${sortRenderSource.replace(/^export /gm, "")}</script>
<script>${codeRenderSource.replace(/^export /gm, "")}</script>
<script>${imageSliderRenderSource.replace(/^export /gm, "")}</script>
<script>${texRenderSource.replace(/^export /gm, "")}</script>
<script>${playerRuntimeSource}</script>
</body>
</html>
`;
}

/** The syntax tree of every computed variable's formula, keyed by variable id - parsed here once so
 * the player only has to evaluate trees (its evalExpression), never to know the language itself. A
 * formula that doesn't parse is `null`: the variable then reads as false. */
function buildComputedExpressions(module: WeftModule): Record<string, Expr | null> {
  const trees: Record<string, Expr | null> = {};
  for (const variable of module.variables) {
    if (!isComputedVariable(variable)) continue;
    const parsed = parseExpression(variable.expression ?? "");
    trees[variable.id] = parsed.ok ? parsed.expr : null;
  }
  return trees;
}

/** Every code block (page or layout), keyed by block id, highlighted to HTML here once - plus which
 * themes are in use, so only their CSS gets embedded. Like TeX, the player itself never runs the
 * highlighter. */
function buildCodeHtml(module: WeftModule): { codeHtml: Record<string, string>; codeThemeIds: Set<string> } {
  const blocks: Block[] = [
    ...Object.values(module.pages).flatMap((page) => Object.values(page.blocks)),
    ...Object.values(module.layouts).flatMap((layout) => Object.values(layout.blocks)),
  ];
  const codeHtml: Record<string, string> = {};
  const codeThemeIds = new Set<string>();
  for (const block of blocks) {
    if (block.kind !== "code") continue;
    codeHtml[block.id] = highlightCodeToHtml(block.code, block.language);
    codeThemeIds.add(block.theme);
  }
  return { codeHtml, codeThemeIds };
}

/** Every TeX block (page or layout), keyed by block id, typeset to KaTeX HTML - done here once so the
 * player never needs KaTeX itself, only its stylesheet (embedded just when this is non-empty). */
function buildTexHtml(module: WeftModule): Record<string, string> {
  const blocks: TexBlock[] = [];
  for (const page of Object.values(module.pages)) {
    for (const block of Object.values(page.blocks)) if (block.kind === "tex" && block.tex.trim()) blocks.push(block);
  }
  for (const layout of Object.values(module.layouts)) {
    for (const block of Object.values(layout.blocks)) if (block.kind === "tex" && block.tex.trim()) blocks.push(block);
  }
  return Object.fromEntries(blocks.map((block) => [block.id, renderTexToHtml(block.tex)]));
}

/** Every iframe block (page or layout) with QR mode on, keyed by block id, rendered to an inline SVG string. */
async function buildQrCodeSvgs(module: WeftModule): Promise<Record<string, string>> {
  const blocks: IframeBlock[] = [];
  for (const page of Object.values(module.pages)) {
    for (const block of Object.values(page.blocks)) if (block.kind === "iframe" && block.qrCode && block.url) blocks.push(block);
  }
  for (const layout of Object.values(module.layouts)) {
    for (const block of Object.values(layout.blocks)) if (block.kind === "iframe" && block.qrCode && block.url) blocks.push(block);
  }

  const entries = await Promise.all(
    blocks.map(async (block): Promise<[string, string] | null> => {
      try {
        const svg = await QRCode.toString(block.url, { type: "svg", margin: 1 });
        return [block.id, svg];
      } catch {
        return null;
      }
    }),
  );

  return Object.fromEntries(entries.filter((entry): entry is [string, string] => entry !== null));
}

/** The licence of the module for whoever (or whatever program) reads the page: `<meta name="license">` with its name and, for a Creative Commons one, `<link rel="license">` to its text. */
function licenseHead(module: WeftModule): string {
  const license = describeLicense(licenseOfModule(module));
  const link = license.url ? `\n<link rel="license" href="${escapeHtml(license.url)}" />` : "";
  return `<meta name="license" content="${escapeHtml(license.spdx)}" />${link}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
