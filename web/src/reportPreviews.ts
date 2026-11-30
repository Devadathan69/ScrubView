import { useCallback, useEffect, useState } from "react";
import { apiMode } from "./api";
import { cameraAzimuth, type ImagingCase } from "./fixture";
import type { CaseView, ReportEntry } from "./types";

export interface ReportPreview {
  target: string;
  slice: number;
  total: number;
  azimuth: number;
  window: string;
  thumbnail?: string;
}

const storageKey = `scrubview:${apiMode}:report-previews:v1`;
type Previews = Record<string, ReportPreview>;

// A new demo can reuse evidence IDs. Only attach a preview to the original entry.
export function previewKey(entry: ReportEntry, view: CaseView) {
  return JSON.stringify([view.case_id, view.asset_revision, entry.evidence_id, entry.created_at]);
}

export function ctThumbnail(frame: HTMLDivElement | null): string | undefined {
  const source = frame?.querySelector<HTMLCanvasElement>("canvas.cornerstone-canvas") ?? frame?.querySelector("canvas");
  if (!source?.width || !source.height || !source.getClientRects().length) return;
  const image = document.createElement("canvas");
  const scale = Math.min(144 / source.width, 112 / source.height, 1);
  image.width = Math.max(1, Math.round(source.width * scale));
  image.height = Math.max(1, Math.round(source.height * scale));
  const ctx = image.getContext("2d");
  if (!ctx) return;
  try {
    ctx.drawImage(source, 0, 0, image.width, image.height);
    const { data } = ctx.getImageData(0, 0, image.width, image.height);
    let minimum = 255;
    let maximum = 0;
    let visible = 0;
    for (let i = 0; i < data.length; i += 4) {
      const value = (data[i] + data[i + 1] + data[i + 2]) / 3 * (data[i + 3] / 255);
      minimum = Math.min(minimum, value);
      maximum = Math.max(maximum, value);
      if (value > 8) visible++;
    }
    if (maximum - minimum < 8 || visible < image.width * image.height * 0.015) return;
    return image.toDataURL("image/png");
  } catch {
    // A browser that restricts canvas readback can still show the slice position.
    return undefined;
  }
}

function readPreviews(): Previews {
  try {
    return JSON.parse(sessionStorage.getItem(storageKey) ?? "{}") ?? {};
  } catch {
    return {};
  }
}

export function useReportPreviews() {
  const [previews, setPreviews] = useState<Previews>(readPreviews);
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(previews));
    } catch {
      // Report entries and their restorable views are owned by the API.
    }
  }, [previews]);

  const remember = useCallback((entry: ReportEntry, view: CaseView, imaging: ImagingCase, thumbnail?: string) => {
    const key = previewKey(entry, view);
    const slice = imaging.sliceIds.indexOf(view.sop_instance_uid) + 1;
    if (!slice) return;
    const target = imaging.manifest.landmarks.find((landmark) => landmark.id === view.marker?.id);
    const facts = {
      target: target?.label ?? (view.marker ? "Selected point" : "Saved view"),
      slice, total: imaging.slices.length,
      azimuth: cameraAzimuth(view.camera),
      window: imaging.windowPreset(view.ct_voi)?.label ?? `${view.ct_voi.lower} to ${view.ct_voi.upper} HU`,
    };
    setPreviews((previous) => {
      const next = new Map(Object.entries(previous));
      next.delete(key);
      next.set(key, { ...facts, thumbnail: previous[key]?.thumbnail ?? thumbnail });
      return Object.fromEntries([...next].slice(-32));
    });
  }, []);

  return { previews, remember, clearPreviews: () => setPreviews({}) };
}
