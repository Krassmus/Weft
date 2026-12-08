import { create } from "zustand";
import { h5pIssueLines } from "../../core/import/h5p/messages";
import { issueLines, repeatedLine } from "../../core/import/pptx/messages";
import type { ImportOutcome } from "../../core/io/importPresentation";
import { tr } from "../../core/i18n/tr";
import { DialogFrame } from "./CollabDialogs";

/** What the last import had to say; null: nothing to show. */
export const useImportReport = create<{ outcome: ImportOutcome | null }>(() => ({ outcome: null }));

function Lines({ title, lines }: { title: string; lines: { key: string; text: string; hint?: string }[] }) {
  if (lines.length === 0) return null;
  return (
    <>
      <h4>{title}</h4>
      <ul className="weft-import-report">
        {lines.map((line) => (
          <li key={line.key}>
            {line.text} {line.hint && <span className="weft-hint">{line.hint}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Said after a PowerPoint or H5P file was imported: how many slides, what did not come over, which typefaces were replaced. */
export function PresentationImportDialog() {
  const outcome = useImportReport((s) => s.outcome);
  if (!outcome) return null;
  const close = () => useImportReport.setState({ outcome: null });
  return (
    <DialogFrame title={tr(outcome.kind === "h5p" ? "ui.h5p_report_title" : "ui.pptx_report_title")} onClose={close}>
      {outcome.kind === "h5p" ? (
        <>
          <p>{tr("ui.h5p_report_pages", { n: outcome.report.pages })}</p>
          <Lines title={tr("ui.pptx_report_not_taken")} lines={h5pIssueLines(outcome.report).map((issue) => ({ key: issue.code, text: issue.text, hint: issue.details }))} />
        </>
      ) : (
        <>
          <p>{tr("ui.pptx_report_slides", { n: outcome.report.slides })}</p>
          {outcome.report.repeated > 0 && <p>{repeatedLine(outcome.report)}</p>}
          <Lines title={tr("ui.pptx_report_not_taken")} lines={issueLines(outcome.report).map((issue) => ({ key: issue.code, text: issue.text, hint: issue.slides }))} />
          <Lines title={tr("ui.pptx_report_fonts")} lines={outcome.report.fonts.map((font) => ({ key: font.from, text: `${font.from} → ${font.to}` }))} />
        </>
      )}
      <div className="weft-modal-actions">
        <button type="button" className="weft-ghost-button" onClick={close}>
          {tr("ui.close")}
        </button>
      </div>
    </DialogFrame>
  );
}
