import { Enums, RenderingEngine, eventTarget, init, type Types } from "@cornerstonejs/core";
import { init as initDicomLoader } from "@cornerstonejs/dicom-image-loader";
import type { ImagingCase } from "../fixture";
import type { CaseView, Point3 } from "../types";
import { placeMarker, type Bindings, type Viewer } from "./useViewer";

let initialized: Promise<void> | undefined;
function initialize() {
  initialized ??= Promise.resolve().then(async () => {
    await init();
    initDicomLoader({ maxWebWorkers: 1 });
  }).catch((error) => { initialized = undefined; throw error; });
  return initialized;
}

export async function createStack(element: HTMLDivElement, marker: HTMLSpanElement, imaging: ImagingCase,
  bindings: Bindings, lifetime: AbortSignal): Promise<Viewer> {
  await initialize();
  lifetime.throwIfAborted();
  const id = "axial";
  const engine = new RenderingEngine("ct-" + crypto.randomUUID());
  engine.enableElement({ viewportId: id, element, type: Enums.ViewportType.STACK });
  const viewport = engine.getViewport(id) as Types.IStackViewport;
  const imageIds = imaging.slices.map((slice) => "wadouri:" + imaging.assetUrl(slice.url));
  let hasStack = false;
  let displayed: CaseView | null = null;
  let loadError: string | undefined;
  let requestedImage: string | undefined;
  function failed(event: Event) {
    const { imageId, error } = (event as CustomEvent).detail;
    if (imageId === requestedImage) {
      loadError = error?.error?.message ?? error?.message ?? "The DICOM file could not be decoded.";
    }
  }
  eventTarget.addEventListener(Enums.Events.IMAGE_LOAD_ERROR, failed);
  let wheelIndex: number | null = null;
  let wheelTimer: number | undefined;

  function drawMarker() {
    if (!displayed?.marker) return placeMarker(marker);
    const point = displayed.marker.lps_mm;
    const slice = imaging.nearest(point);
    if (slice.sop_instance_uid !== displayed.sop_instance_uid) return placeMarker(marker);
    placeMarker(marker, viewport.worldToCanvas(imaging.project(point, slice)));
  }

  element.addEventListener("click", (event) => {
    if (!bindings.interactive() || !displayed) return;
    const rect = element.getBoundingClientRect();
    const point = viewport.canvasToWorld([event.clientX - rect.left, event.clientY - rect.top]) as Point3;
    const slice = imaging.slices[imaging.sliceIds.indexOf(displayed.sop_instance_uid)];
    const lps_mm = imaging.project(point, slice);
    if (imaging.contains(lps_mm)) bindings.act({ type: "SELECT_POINT", lps_mm });
  }, { signal: lifetime });

  element.addEventListener("wheel", (event) => {
    event.preventDefault();
    if ((!bindings.interactive() && wheelIndex === null) || !displayed || !event.deltaY) return;
    const index = wheelIndex ?? imaging.sliceIds.indexOf(displayed.sop_instance_uid);
    wheelIndex = Math.min(imageIds.length - 1, Math.max(0, index + Math.sign(event.deltaY)));
    bindings.gesture(true);
    clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => {
      const destination = imaging.sliceIds[wheelIndex!];
      wheelIndex = null;
      bindings.gesture(false);
      if (destination !== displayed?.sop_instance_uid) bindings.act({ type: "SET_SLICE", sop_instance_uid: destination });
    }, 90);
  }, { passive: false, signal: lifetime });

  const resize = new ResizeObserver(() => {
    if (element.clientWidth && element.clientHeight) engine.resize(true, false);
  });
  resize.observe(element);
  element.addEventListener(Enums.Events.IMAGE_RENDERED, drawMarker, { signal: lifetime });

  async function display(view: CaseView, signal: AbortSignal) {
    const index = imaging.sliceIds.indexOf(view.sop_instance_uid);
    if (index < 0) throw new Error("The requested DICOM slice is missing from this asset revision.");
    requestedImage = imageIds[index];
    loadError = undefined;
    displayed = null;
    placeMarker(marker);
    if (!hasStack) {
      await viewport.setStack(imageIds, index);
      hasStack = true;
    } else if (viewport.getCurrentImageId() !== imageIds[index]) {
      await viewport.setImageIdIndex(index);
    }
    signal.throwIfAborted();
    if (loadError || viewport.getCornerstoneImage()?.imageId !== requestedImage) {
      throw new Error(loadError || "Cornerstone could not load the requested DICOM slice.");
    }
    viewport.setProperties({ voiRange: view.ct_voi, interpolationType: Enums.InterpolationType.NEAREST });
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        element.removeEventListener(Enums.Events.IMAGE_RENDERED, rendered);
        signal.removeEventListener("abort", aborted);
      };
      const aborted = () => { cleanup(); reject(signal.reason); };
      function rendered(event: Event) {
        const { viewportId, imageId } = (event as CustomEvent).detail;
        const voi = viewport.getProperties().voiRange;
        if (viewportId !== id || (imageId && imageId !== imageIds[index]) ||
            viewport.getCurrentImageId() !== imageIds[index] || viewport.getCornerstoneImage()?.imageId !== imageIds[index] ||
            !voi || Math.abs(voi.lower - view.ct_voi.lower) > 0.001 || Math.abs(voi.upper - view.ct_voi.upper) > 0.001) return;
        cleanup();
        displayed = view;
        drawMarker();
        resolve();
      }
      signal.addEventListener("abort", aborted, { once: true });
      element.addEventListener(Enums.Events.IMAGE_RENDERED, rendered);
      viewport.render();
    });
  }

  return { display, dispose() {
    eventTarget.removeEventListener(Enums.Events.IMAGE_LOAD_ERROR, failed);
    clearTimeout(wheelTimer);
    resize.disconnect();
    engine.destroy();
  } };
}
