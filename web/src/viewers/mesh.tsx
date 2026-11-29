import type { CaseView } from "../types";

interface MeshPanelProps {
  view: CaseView;
}

export function MeshPanel({ view }: MeshPanelProps) {
  const { position, target } = view.camera;
  const yaw = Math.round(Math.atan2(position[0] - target[0], position[2] - target[2]) * 180 / Math.PI);

  return (
    <section className="viewer" aria-labelledby="mesh-title">
      <div className="viewer-top">
        <h2 id="mesh-title">3D model</h2>
        <span className="viewport-state">Mock preview</span>
      </div>
      <div className="viewport mesh-viewport" aria-hidden="true">
        <span className="cross-axis cross-axis-vertical" />
        <span className="cross-axis cross-axis-horizontal" />
        <div className="model-frame" style={{ transform: `rotateX(-13deg) rotateY(${yaw - 20}deg)` }}>
          <span className="model-surface" />
          <span className="model-contour model-contour-vertical" />
          <span className="model-contour model-contour-horizontal" />
          {view.marker && <span className="marker mesh-marker" />}
        </div>
      </div>
      <div className="viewer-bottom">
        <span>Camera azimuth</span>
        <span className="monospace">{yaw}°</span>
      </div>
    </section>
  );
}
