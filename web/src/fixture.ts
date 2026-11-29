import manifest from "../../fixtures/demo-001/manifest.json";
import type { CaseView, Marker, Point3 } from "./types";

export const demoCase = manifest;
export const sliceIds = demoCase.slices.map((slice) => slice.sop_instance_uid);

function point3(values: number[]): Point3 {
  return [values[0], values[1], values[2]];
}

export function findMarker(id: string): Marker | null {
  const landmark = demoCase.landmarks.find((entry) => entry.id === id);
  return landmark ? { id, lps_mm: point3(landmark.lps_mm) } : null;
}

export function moveToPoint(view: CaseView, marker: Marker): CaseView {
  const closestSlice = demoCase.slices.reduce((closest, slice) =>
    Math.abs(slice.image_position_lps_mm[2] - marker.lps_mm[2]) <
    Math.abs(closest.image_position_lps_mm[2] - marker.lps_mm[2])
      ? slice
      : closest,
  );
  const target: Point3 = [
    marker.lps_mm[0] - demoCase.scene_origin_lps_mm[0],
    marker.lps_mm[2] - demoCase.scene_origin_lps_mm[2],
    demoCase.scene_origin_lps_mm[1] - marker.lps_mm[1],
  ];
  const [x, y, z] = view.camera.position;
  const [oldX, oldY, oldZ] = view.camera.target;

  return {
    ...view,
    sop_instance_uid: closestSlice.sop_instance_uid,
    marker,
    camera: {
      ...view.camera,
      target,
      position: [target[0] + x - oldX, target[1] + y - oldY, target[2] + z - oldZ],
    },
  };
}

export function initialView(): CaseView {
  return {
    case_id: demoCase.case_id,
    asset_revision: demoCase.asset_revision,
    sop_instance_uid: sliceIds[0],
    ct_voi: demoCase.window_presets[0].voi,
    marker: null,
    camera: {
      position: [0, 0, 250],
      target: [0, 0, 0],
      up: [0, 1, 0],
      fov_deg: 45,
      zoom: 1,
      visible_mesh_ids: demoCase.meshes.map((mesh) => mesh.id),
    },
  };
}
