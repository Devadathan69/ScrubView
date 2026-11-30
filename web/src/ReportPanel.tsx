import { Icon } from "./Icon";
import { previewKey, type ReportPreview } from "./reportPreviews";
import type { CaseView, ReportEntry } from "./types";

interface ReportProps {
  entries: ReportEntry[];
  view?: CaseView;
  previews: Record<string, ReportPreview>;
  restoredId?: string;
  disabled: boolean;
  onRestore(entry: ReportEntry): void;
  onPrepare(): void;
}

function SlicePreview({ preview }: { preview: ReportPreview }) {
  const { thumbnail, slice, total } = preview;
  if (thumbnail) {
    return <img className="reference-preview" src={thumbnail} alt={`Captured CT viewport at slice ${slice}`} />;
  }
  return (
    <div className="reference-strip">
      <span>Axial stack</span><span>{slice} / {total}</span>
      <div className="reference-track" aria-hidden="true">
        <i style={{ left: `${100 * (slice - 0.5) / total}%` }} />
      </div>
    </div>
  );
}

export function ReportPanel({ entries, view, previews, restoredId, disabled, onRestore, onPrepare }: ReportProps) {
  return (
    <section className="tools report-panel" aria-labelledby="report-title">
      <div className="report-heading">
        <h2 className="section-title" id="report-title"><Icon name="report" />Case report</h2>
        <span className="report-count">{entries.length} saved</span>
      </div>
      {entries.length ? (
        <ul className="reference-list">
          {entries.map((entry, index) => {
            const preview = view && previews[previewKey(entry, view)];
            const restored = restoredId === entry.evidence_id;
            return (
              <li key={entry.evidence_id} className="reference-card" data-restored={restored}>
                <div className="reference-card-header">
                  <span className="reference-number">Reference {String(index + 1).padStart(2, "0")}</span>
                  {restored && <span className="reference-restored"><Icon name="check" /> Restored</span>}
                </div>
                {preview && <SlicePreview preview={preview} />}
                <h3 className="reference-title">{preview?.target ?? "Saved view"}</h3>
                {entry.note && <p className="reference-note">{entry.note}</p>}
                {preview && (
                  <dl className="reference-facts">
                    <div><dt>Slice</dt><dd>{preview.slice} / {preview.total}</dd></div>
                    <div><dt>Azimuth</dt><dd>{preview.azimuth}°</dd></div>
                    <div><dt>Window</dt><dd>{preview.window}</dd></div>
                  </dl>
                )}
                <button type="button" className="restore-button" disabled={disabled}
                  aria-label={`Restore view for reference ${index + 1}`} onClick={() => onRestore(entry)}>
                  <Icon name="restore" />Restore view
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="empty-report">
          <Icon name="bookmark" />
          <h3>No saved views yet</h3>
          <p>Save the current slice and 3D angle with a note so you can return to both.</p>
          <button type="button" disabled={disabled} onClick={onPrepare}>Prepare save command <Icon name="arrow" /></button>
        </div>
      )}
    </section>
  );
}
