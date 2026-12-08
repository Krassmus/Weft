import { atoms, realTitle } from "./atoms";
import { box } from "./builder";
import type { Box, Builder, Draft } from "./builder";
import { flow } from "./flow";
import { escapeHtml, plain } from "./html";
import { list, nodeOf, num, obj, str, typeName } from "./package";
import type { Params } from "./package";

/**
 * A branching scenario: pages that lead to each other by their buttons. Every content becomes one or more pages, a branching question a page with one
 * button for each way; all ways end on the one last page. The pages are left by their buttons only (no Weiter by key or tap).
 */

/** Where a button leads: the number of a content, or the end (any number below 0). */
interface Way {
  page: Draft;
  at: Box;
  label: string;
  target: number | Draft;
}

const END = -1;

function intro(b: Builder, page: Draft, title: string, subtitle: string, image: unknown, alt: string): void {
  let y = 8;
  if (title) {
    b.text(page, box(8, y, 84, 12), `<h2>${escapeHtml(title)}</h2>`, { size: 2.6, align: "center" });
    y += 14;
  }
  const asset = b.asset(image, "image");
  if (asset) {
    b.image(page, box(20, y, 60, 40), asset, alt);
    y += 42;
  }
  if (subtitle) b.text(page, box(10, y, 80, Math.max(8, 82 - y)), subtitle, { size: 2.2, align: "center" });
}

export function branching(b: Builder, params: Params): void {
  const scenario = obj(params.branchingScenario);
  const content = list(scenario.content).map(obj);
  const start = obj(scenario.startScreen);
  const ending = obj(list(scenario.endScreens)[0]);
  const ways: Way[] = [];
  const firstPage: Draft[] = [];
  const feedbacks: { page: Draft; feedback: Params; target: number }[] = [];
  const button = (page: Draft, label: string, target: number | Draft) => ways.push({ page, at: box(66, 86, 28, 9), label, target });

  const startTitle = plain(str(start.startScreenTitle));
  const startText = str(start.startScreenSubtitle);
  if (startTitle || plain(startText) || start.startScreenImage) {
    const page = b.newPage();
    intro(b, page, startTitle, startText, start.startScreenImage, plain(str(start.startScreenAltText)));
    button(page, b.labels.start, 0);
  }

  /** A way over a page that says something about the choice made; without anything to say, straight on. */
  const over = (feedback: Params, target: number): number | Draft => {
    if (!plain(str(feedback.title)) && !plain(str(feedback.subtitle)) && !feedback.image) return target;
    const page = b.newPage();
    feedbacks.push({ page, feedback, target });
    return page;
  };

  content.forEach((entry, index) => {
    const node = nodeOf(entry.type);
    const next = num(entry.nextContentId, index + 1);
    if (node && typeName(node.library) === "BranchingQuestion") {
      const question = obj(node.params.branchingQuestion);
      const page = b.newPage();
      firstPage[index] = page;
      const height = Math.min(30, b.textHeight(str(question.question), 84, 2.6) + 4);
      b.text(page, box(8, 8, 84, height), str(question.question), { size: 2.6, align: "center" });
      const alternatives = list(question.alternatives).map(obj);
      const room = 92 - (height + 12);
      const step = Math.min(13, room / Math.max(1, alternatives.length));
      alternatives.forEach((alternative, i) => {
        const target = num(alternative.nextContentId, END);
        ways.push({ page, at: box(18, height + 12 + i * step, 64, step - 2), label: plain(str(alternative.text)).replace(/\n/g, " "), target: over(obj(alternative.feedback), target) });
      });
      return;
    }
    const own = node ? atoms(b, node) : [];
    if (own[0] && entry.showContentTitle === true) own[0] = { ...own[0], title: realTitle(node!) || own[0].title };
    const pages = flow(b, own, { bottom: 83 });
    if (pages.length === 0) pages.push(b.newPage());
    firstPage[index] = pages[0];
    pages.forEach((page, i) => {
      if (i < pages.length - 1) button(page, b.labels.next, pages[i + 1]);
      else button(page, plain(str(entry.proceedButtonText)) || b.labels.next, next < 0 ? over(obj(entry.feedback), END) : next);
    });
  });

  for (const { page, feedback, target } of feedbacks) {
    intro(b, page, plain(str(feedback.title)), str(feedback.subtitle), feedback.image, "");
    button(page, b.labels.next, target);
  }

  const last = b.newPage();
  intro(b, last, plain(str(ending.endScreenTitle)) || b.labels.end, str(ending.endScreenSubtitle), ending.endScreenImage, "");

  for (const page of b.pages) {
    page.noWeiter = true;
    if (page !== last) delete page.timeline.triggers["t:end"];
  }
  for (const way of ways) {
    const target = typeof way.target === "number" ? (way.target < 0 ? last : (firstPage[way.target] ?? last)) : way.target;
    way.page.add({ kind: "button", position: way.at, text: way.label || b.labels.next, action: "goto", targetPageId: target.id });
  }
  // (The last page leads out of the module.)
  last.add({ kind: "button", position: box(66, 86, 28, 9), text: b.labels.next, action: "advance" });
}
