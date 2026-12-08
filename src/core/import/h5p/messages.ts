import { tr } from "../../i18n/tr";
import type { TranslationKey } from "../../i18n/translations";
import type { H5pIssueCode, H5pReport } from "./convert";
import type { H5pLabels } from "./labels";

/** The import's words in the language Weft speaks - for the app and the command line tool alike. */
export function h5pLabels(): H5pLabels {
  return {
    title: tr("ui.h5p_content"),
    layout: tr("ui.default"),
    points: tr("ui.h5p_label_points"),
    yes: tr("ui.h5p_label_true"),
    no: tr("ui.h5p_label_false"),
    words: tr("ui.h5p_label_words"),
    next: tr("ui.next"),
    start: tr("ui.h5p_label_start"),
    end: tr("ui.h5p_label_end"),
    credits: tr("ui.h5p_label_credits"),
    unsupported: tr("ui.h5p_label_unsupported"),
    atTime: tr("ui.h5p_label_at_time"),
    answer: tr("ui.h5p_label_answer"),
  };
}

const ISSUES: Record<H5pIssueCode, TranslationKey> = {
  unsupported: "ui.h5p_issue_unsupported",
  "external-media": "ui.h5p_issue_external_media",
  "video-external": "ui.h5p_issue_video_external",
  "video-download": "ui.h5p_issue_video_download",
  "missing-media": "ui.h5p_issue_missing_media",
  feedback: "ui.h5p_issue_feedback",
  tips: "ui.h5p_issue_tips",
  "drag-words": "ui.h5p_issue_drag_words",
  "drag-targets": "ui.h5p_issue_drag_targets",
  "own-page": "ui.h5p_issue_own_page",
  subtitles: "ui.h5p_issue_subtitles",
  "video-jumps": "ui.h5p_issue_video_jumps",
  "question-pool": "ui.h5p_issue_question_pool",
};

/** One line per thing that did not come over as it was; the names of content types where they matter. */
export function h5pIssueLines(report: H5pReport): { code: H5pIssueCode; text: string; details: string }[] {
  return report.issues.map((issue) => ({ code: issue.code, text: tr(ISSUES[issue.code]), details: issue.code === "unsupported" || issue.code === "video-download" ? issue.details.join(", ") : "" }));
}
