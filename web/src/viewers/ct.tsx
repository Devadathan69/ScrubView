import type { CSSProperties } from "react";
import { demoCase, sliceIds } from "../fixture";
import type { CaseView } from "../types";

interface CtPanelProps {
  view: CaseView;
  disabled: boolean;
  onSlice: (id: string) => void;
}

export function CtPanel({ view, disabled, onSlice }: CtPanelProps) {
  const index = sliceIds.indexOf(view.sop_instance_uid);
  const slice = demoCase.slices[index];
  const marker = view.marker?.lps_mm;
  const position = slice?.image_position_lps_mm;
  const [rowSpacing, columnSpacing] = demoCase.pixel_spacing_mm;
  const isOnSlice = Boolean(marker && position && Math.abs(marker[2] - position[2]) < 0.01);
  const coordinates: CSSProperties | undefined = marker && position && isOnSlice ? {
    left: `${100 * (marker[0] - position[0]) / columnSpacing / demoCase.columns}%`,
    top: `${100 * (marker[1] - position[1]) / rowSpacing / demoCase.rows}%`,
  } : undefined;

  return (
    <section className="viewer" aria-labelledby="ct-title">
      <div className="viewer-top">
        <h2 id="ct-title">CT slices</h2>
        <span className="viewport-state">Mock preview</span>
      </div>
      <div className="viewport ct-viewport" aria-hidden="true">
        <span className="cross-axis cross-axis-vertical" />
        <span className="cross-axis cross-axis-horizontal" />
        <div className="phantom" style={{ transform: `scale(${1 - Math.max(0, index) * 0.045})` }}>
          <div className="phantom-inner" />
          {coordinates && <span className="marker ct-marker" style={coordinates} />}
        </div>
      </div>
      <div className="viewer-bottom">
        <span>Slice {index >= 0 ? index + 1 : "—"} / {sliceIds.length}</span>
        <div className="slice-actions">
          <button type="button" disabled={disabled || index < 1} onClick={() => onSlice(sliceIds[index - 1])}>Previous</button>
          <button
            type="button"
            disabled={disabled || index < 0 || index === sliceIds.length - 1}
            onClick={() => onSlice(sliceIds[index + 1])}
          >
            Next
          </button>
        </div>
      </div>
    </section>
  );
}
