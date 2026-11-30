import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, beforeEach, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({ configFile: false, cacheDir: "node_modules/.vite-contracts",
  optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } });
after(() => vite.close());
const { ImagingCase } = await vite.ssrLoadModule("/src/fixture.ts");
const { createMockApi } = await vite.ssrLoadModule("/src/mock.ts");
const manifestUrl = new URL("../public/cases/demo-001/manifest.json", import.meta.url);
const manifest = JSON.parse(await readFile(manifestUrl, "utf8"));
const imaging = new ImagingCase(manifest, manifestUrl.href);
const storage = new Map();
Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
  getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value),
} });
beforeEach(() => storage.clear());

test("plane sorting, midpoint ties, bounds, and LPS/scene round trips use patient geometry", () => {
  const shuffled = structuredClone(manifest);
  shuffled.scene_origin_lps_mm = [7, -12, 2];
  shuffled.slices.reverse().forEach((slice, index) => { slice.url = index + ".dcm"; });
  const c = new ImagingCase(shuffled, manifestUrl.href);
  assert.deepEqual(c.sliceIds, imaging.sliceIds);
  for (const { lps_mm } of manifest.landmarks) {
    const roundTrip = c.toLps(c.toScene(lps_mm));
    roundTrip.forEach((value, i) => assert.ok(Math.abs(value - lps_mm[i]) < 1e-10));
    assert.equal(c.nearest(roundTrip).sop_instance_uid, imaging.nearest(lps_mm).sop_instance_uid);
  }
  assert.equal(c.nearest([0, 0, 11.25]).sop_instance_uid, c.sliceIds[36]);
  assert.deepEqual(c.project([12, 5, 11.24], c.slices[36]), [12, 5, 10]);
  for (const point of [[100, 0, 0], [0, 150, 0], [0, 0, -80.1], [0, 0, 77.6]]) assert.equal(c.contains(point), false);
  const oblique = structuredClone(shuffled);
  oblique.image_orientation_patient = [0, 1, 0, 0, 0, 1];
  oblique.slices.forEach((s) => {
    const [x, y, z] = s.image_position_lps_mm;
    s.image_position_lps_mm = [z, x, y];
  });
  const sagittal = new ImagingCase(oblique, manifestUrl.href);
  assert.deepEqual(sagittal.sliceIds, imaging.sliceIds);
  assert.equal(sagittal.nearest([10.3, 18.4, -50.4]).sop_instance_uid, c.sliceIds[36]);
});

test("mock captures require a rendered revision; retries, conflicts and version mismatches preserve evidence", async () => {
  const api = createMockApi(imaging);
  await api.createSession();
  const request = (rev, transcript) => ({ command_id: crypto.randomUUID(), expected_revision: rev, rendered_revision: rev, transcript });
  const alpha = await api.sendCommand(request(0, "Show target Alpha"));
  const capture = request(1, "Add this view to the report with the note Alpha: Reviewed, twice!");
  assert.equal((await api.sendCommand({ ...capture, rendered_revision: 0 })).status, "conflict");
  const saved = await api.sendCommand(capture);
  await api.sendCommand(request(2, "Show target Beta"));
  assert.deepEqual(await api.sendCommand(capture), saved);
  assert.equal((await api.sendCommand({ ...capture, transcript: "Show target Beta" })).status, "conflict");
  assert.equal((await api.sendCommand(request(1, "Add this view to the report"))).status, "conflict");
  assert.equal((await api.getReport()).entries.length, 1);
  assert.equal((await api.getReport()).entries[0].note, "Alpha: Reviewed, twice!");
  const restored = await api.sendCommand(request(3, "Open reference 1"));
  assert.deepEqual(restored.view, alpha.view);
  const next = new ImagingCase({ ...manifest, asset_revision: "new-assets" }, manifestUrl.href);
  const mismatched = await createMockApi(next).sendCommand(request(4, "Open reference 1"));
  assert.equal(mismatched.status, "unsupported");
  assert.equal(mismatched.revision, 4);
});
