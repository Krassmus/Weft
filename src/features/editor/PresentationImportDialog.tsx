import { create } from "zustand";
import type { ImportReport } from "../../core/import/pptx/convert";
import { issueLines, repeatedLine } from "../../core/import/pptx/messages";
import { tr } from "../../core/i18n/tr";
import { DialogFrame } from "./CollabDialogs";

/** What the last import of a presentation had to say; null: nothing to show. */
export const useImportReport = create<{ report: ImportReport | null }>(() => ({ report: null }));

/** Said after a PowerPoint file was imported: how many slides, what did not come over, which typefaces were replaced. */
export function PresentationImportDialog() {
  const report = useImportReport((s) => s.report);
  if (!report) return null;
  const close = () => useImportReport.setState({ report: null });
  const issues = issueLines(report);
  return (
    <DialogFrame title={tr("ui.pptx_report_title")} onClose={close}>
      <p>{tr("ui.pptx_report_slides", { n: report.slides })}</p>
      {report.repeated > 0 && <p>{repeatedLine(report)}</p>}
      {issues.length > 0 && (
        <>
          <h4>{tr("ui.pptx_report_not_taken")}</h4>
          <ul className="weft-import-report">
            {issues.map((issue) => (
              <li key={issue.code}>
                {issue.text} <span className="weft-hint">{issue.slides}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {report.fonts.length > 0 && (
        <>
          <h4>{tr("ui.pptx_report_fonts")}</h4>
          <ul className="weft-import-report">
            {report.fonts.map((font) => (
              <li key={font.from}>
                {font.from} → {font.to}
              </li>
            ))}
          </ul>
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
