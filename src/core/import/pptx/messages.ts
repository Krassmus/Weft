import { tr } from "../../i18n/tr";
import type { TranslationKey } from "../../i18n/translations";
import type { ImportIssueCode, ImportLabels, ImportReport } from "./convert";

/** The import's words in the language Weft speaks - for the app and the command line tool alike. */
export function pptxLabels(): ImportLabels {
  return {
    title: tr("ui.pptx_label_title"),
    layout: tr("ui.default"),
    chart: tr("ui.pptx_label_chart"),
    smartart: tr("ui.pptx_label_smartart"),
    object: tr("ui.pptx_label_object"),
    picture: tr("ui.pptx_label_picture"),
    media: tr("ui.pptx_label_media"),
  };
}

const ISSUES: Record<ImportIssueCode, TranslationKey> = {
  "hidden-slide": "ui.pptx_issue_hidden_slide",
  chart: "ui.pptx_issue_chart",
  smartart: "ui.pptx_issue_smartart",
  object: "ui.pptx_issue_object",
  "picture-format": "ui.pptx_issue_picture_format",
  "media-missing": "ui.pptx_issue_media_missing",
  geometry: "ui.pptx_issue_geometry",
  animation: "ui.pptx_issue_animation",
  transition: "ui.pptx_issue_transition",
};

/** One line per thing that did not come over, with the numbers of the slides (as PowerPoint counts them). */
export function issueLines(report: ImportReport): { code: ImportIssueCode; text: string; slides: string }[] {
  return report.issues.map((issue) => ({ code: issue.code, text: tr(ISSUES[issue.code]), slides: tr("ui.pptx_report_slide_numbers", { list: issue.slides.join(", ") }) }));
}

/** What was gathered into layouts, in words; "" if nothing was. */
export function repeatedLine(report: ImportReport): string {
  return report.repeated > 0 ? tr("ui.pptx_report_repeated", { n: report.repeated }) : "";
}
