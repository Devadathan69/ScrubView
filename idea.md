# ScrubView

## 1. Problem

During an operating-room simulation, a surgeon may need to pull up a specific CT slice, inspect the corresponding location in 3D, and document what everyone is looking at. Those actions often live in separate views. A note such as “see this view” loses its meaning once the console moves to another slice or angle. The next person needs to reconstruct the context from the note, an image, or a screen recording.

ScrubView is a prototype for that interaction. It uses a synthetic CT phantom and named practice targets. The demo tests navigation, spatial consistency, and documentation.

## 2. Idea

Build one browser console with a **CT slice viewer**, a **linked 3D model**, and a **case report**. A user dictates “Show target Alpha” with Wispr Flow. ScrubView opens the target’s actual DICOM slice and highlights the same point on the 3D model. The user dictates “Rotate right 30 degrees” and then “Add this view to the report with the note ‘Target Alpha reviewed from this angle.’” The report entry links to the exact slice, marker, display settings, and 3D camera pose. Clicking it restores both views after the user navigates away or reloads the page.

**The feature to build around is the saved imaging reference.** Treat a note and its imaging context as one durable record. “This view” must bind to the view the user saw at submission. Reconstructing it requires stable case, image, and marker identifiers alongside both panels’ display state.

## 3. Scaler × Wispr Flow hackathon fit

**Event and track.** India Runs on Voice asks participants to build for real Indian needs with voice as the primary way to use the product. It also asks participants to use Wispr Flow to build by dictating into their editor or AI coding tool. ScrubView is proposed for the **Healthcare** track, with operating-room simulation in Indian medical training as the target setting. Demonstrate Flow entering the commands that find a CT target, rotate its 3D view, and save the view to the report. If Malayalam is part of the demo, test those dictations separately and show a command that works. [Official hackathon page](https://hackos.scaler.com/wispr/)

**Round 2 brief.** Scaler announces a common problem statement for all teams and allows solo entries or teams of up to three. The public page says the round’s detailed rules and judging criteria are shared with that round. Check the common brief and rubric before submitting ScrubView under Healthcare. [Round details and FAQ](https://hackos.scaler.com/wispr/)

**Submission package.** The public dashboard preview lists a codebase based on the event’s Docker template, a deployed link working through **2 December**, a publicly accessible video walkthrough, and an idea deck for the selected theme. Prepare the walkthrough around the live voice commands and saved-view replay. Use the signed-in round page for the final checklist and template. [Scaler participant dashboard](https://hackos.scaler.com/wispr/dashboard.html)

**Published dates.** The dashboard preview shows a **27–30 November 2026** build window, while the landing page lists **29 November** for submissions. Confirm the exact cutoff in your participant view. Scaler lists the shortlist for **2 December** and the in-person finale for **13 December 2026**. [Dashboard](https://hackos.scaler.com/wispr/dashboard.html) · [Public schedule](https://hackos.scaler.com/wispr/)

## 4. What the prototype should do

| User action | Required behavior |
|---|---|
| “Show target Alpha” | Select Alpha by its fixture ID, open its nearest axial CT slice, recenter the 3D camera target, and show corresponding markers in both views. |
| “Go to the next three slices” | Move three slices in manifest order, clamped at the stack boundary. Hide the CT marker if it is off the displayed slice. |
| “Rotate right 30 degrees” | Add 30 degrees to the camera azimuth around the existing focal point. Keep the CT slice and the marker’s world coordinates fixed. |
| “Use the soft-tissue window” | Apply a named CT display preset from the fixture. |
| Click a CT marker or a point on the 3D surface | Resolve the point into the shared coordinate system. A 3D pick opens its nearest valid CT slice. A CT pick updates the 3D crosshair. |
| “Add this view to the report” | Capture a reference only after the visible panels have rendered the current revision. Add optional user-dictated text verbatim. |
| Open a saved reference | Restore the CT slice, marker, display settings, 3D camera, and note. A reference created against a different asset version must show a version mismatch. |
| “Show the target” when no target is selected and two exist | Ask “Alpha or Beta?” Leave the case state untouched. |

The interface is a two-pane imaging workspace with a report drawer. Keep one visible command field and a status line showing the current case, slice, marker, and command result. Give the CT scroll and 3D orbit ordinary mouse controls for testing and recovery.

## 5. Tech stack

| Layer | Use |
|---|---|
| Browser | React, TypeScript, Vite, and plain CSS or Tailwind. Use an imperative adapter around each imaging library so React state changes never re-create the renderers. |
| CT viewer | `@cornerstonejs/core` and `@cornerstonejs/dicom-image-loader` from the same Cornerstone release. Load a single-frame axial DICOM stack over same-origin HTTP using `wadouri:` image IDs. |
| 3D viewer | Three.js, `BufferGeometry`, `PerspectiveCamera`, `OrbitControls`, and a raycaster for picking. Build meshes offline from the same voxel grid as the CT. |
| Voice | Wispr Flow inserts finalized dictation into a normal `<textarea>`. Enter or **Run** submits the reviewed text. Flow supplies the dictation and ScrubView interprets it. |
| Backend | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy, psycopg, and Alembic. Use PostgreSQL for session revisions, committed events, and saved references. |
| Parsing | A deterministic parser for common commands. An optional OpenAI Responses API fallback with Structured Outputs for paraphrases. Configure its model and key on the FastAPI server. |
| Fixtures and tests | NumPy, pydicom, and scikit-image for the phantom and mesh. pytest for geometry, parser, and database tests. Playwright for browser replay. |
| Local and demo hosting | pnpm, uv, and Docker Compose. Run Vite with an `/api` proxy in development. Serve the production web build and proxy `/api/*` through Caddy on one origin. |

## 6. Build the imaging data first

Create `scripts/make_demo_case.py`. Generate a deterministic phantom with shape `(64, 128, 128)` in NumPy `[slice, row, column]` order and spacing `(2.5, 1.2, 0.8)` mm. Use an enclosing ellipsoid at `[31.5,63.5,63.5]` with radii `[29,56,58]`. Put Alpha at `[36,22,87]` with radii `[6,8,10]` and Beta at `[23,83,38]` with radii `[9,12,7]`. Start the background at −1000, use 40 inside the enclosing mask, use 110 and 160 for the target masks, and put an 800-intensity fiducial at each target center. The asymmetry makes a row/column or left/right swap visible. Write the data to `web/public/cases/demo-001/`.

- Write one signed 16-bit, uncompressed, `MONOCHROME2` image per slice. Set `CTImageStorage`, `ExplicitVRLittleEndian`, the signed pixel metadata, unit rescale slope, zero intercept, `WindowCenter = 40`, and `WindowWidth = 400`. Use reusable synthetic study, series, and frame-of-reference UIDs, with a distinct SOP Instance UID for each slice. Match each dataset SOP UID to its file metadata. Reload every file with pydicom and check its `pixel_array`.
- Use axial `ImageOrientationPatient = [1,0,0,0,1,0]` and first `ImagePositionPatient = [-51.2,-76.8,-80]`. Advance the position by 2.5 mm along the slice normal. Set `PixelSpacing = [1.2,0.8]`, which is row spacing followed by column spacing.
- Write `manifest.json` with the case ID, asset revision, study/series/frame UIDs, per-slice SOP UID, position and URL, mask mesh paths, display presets, and named landmark IDs with LPS coordinates. Hash the DICOM files, mesh files, and canonical manifest fields before adding the digest as the revision. Serve the same fixture directory to the frontend and backend.
- Run `skimage.measure.marching_cubes(mask, level=0.5)` on the masks with unit spacing. Its vertices use array axis order. Convert each `[slice,row,column]` vertex through the voxel-to-LPS transform before exporting positions and triangle indices. Three.js builds a `BufferGeometry` from those positions and indices. Spacing is applied during this conversion.

### Use a shared patient coordinate system

Persist points in DICOM **LPS millimetres**. Let `r` be the first orientation triple and `c` the second. For a given slice, calculate:

```text
normal = cross(r, c)
point_lps = image_position + column * column_spacing * r
                           + row    * row_spacing    * c
scene_point = (local_lps.x, local_lps.z, -local_lps.y)
```

`local_lps` is the point minus one scene origin shared by the mesh, picker, crosshair, and camera target. Sort slices by the dot product of their position and the normal. For a 3D pick, invert the scene transform and choose the slice with the smallest absolute signed distance to its plane. Resolve a tie to the earlier slice and reject points outside the stack bounds. For a CT click, use the viewport’s `canvasToWorld`. For a 3D pick that lands between slices, project the point onto the nearest slice before calling `worldToCanvas` to draw the CT overlay. Keep the original LPS point for the 3D marker and report. Voxel `[36,22,87]` must map to `[18.4,-50.4,10]` mm before scene conversion.

Initialize Cornerstone with its Vite integration recipe and create one stack viewport. Use `setStack` when the case loads and `setImageIdIndex` when navigation resolves to a manifest SOP UID. Use `RenderingEngine.getViewport(id)` and narrow to the stack interface. Listen for the rendered-image event and verify the current image ID matches what the command requested. Test the worker in both Vite development and the built preview before adding voice.

## 7. Build the command and state engine

### From dictation to typed action

1. Keep the command field visible. Show the currently rendered slice and selected marker directly above it. Submit on Enter or button click and ignore Enter during IME composition. A text insertion event alone cannot advance the case. Test English first and evaluate Malayalam in separate utterances. Wispr documents language detection per dictation.
2. Start with deterministic patterns for named targets, slice offsets, rotation, display presets, saving, and opening a numbered reference. Normalize known aliases using the manifest. Common forms such as “next three slices” and “rotate 30 degrees right” should work with the model disabled.
3. For other phrases, send the command text and a bounded list of valid case aliases to the model. Require an allowlisted intent and typed arguments. Use `SHOW_LANDMARK`, `STEP_SLICES`, `ORBIT_3D`, `SET_WINDOW`, `CAPTURE_VIEW`, `OPEN_REFERENCE`, and `CLARIFY`. Validate all IDs, enum values, and limits with Pydantic. Resolve references and coordinates in application code. For a dictated note, copy the exact text after the explicit note delimiter. Ask the user to clarify if the text span is ambiguous. An unknown target, refusal, timeout, or invalid argument returns a message and preserves the view.
4. Send manual CT scroll, marker selection, and completed 3D orbit gestures through typed view actions as well. Keep drag frames local and submit the final pose on orbit end. A CT scroll or orbit must settle before the UI permits a capture. The backend validates that the capture’s rendered revision matches the expected revision.

### API and transactional behavior

| Endpoint | Contract |
|---|---|
| `POST /api/demo-sessions` | Create a browser-owned session on the synthetic case. Return the initial revision and view, and set an HTTP-only session cookie with an opaque token and `SameSite=Lax`. |
| `GET /api/session` | Return the latest revision, canonical view, asset revision, and a report summary. Call this on reload or after a conflict. |
| `POST /api/session/commands` | Accept `command_id`, `expected_revision`, `rendered_revision`, and `transcript`. Return `applied`, `clarify`, `unsupported`, or `unavailable` with the relevant result. Return HTTP 409 for stale revisions or reuse of an ID with different content. |
| `POST /api/session/view-actions` | Accept the same ID and revision contract with typed manual view actions. Use the same reducer and transaction as voice. |
| `GET /api/session/report` | Return notes and evidence IDs belonging to that session. Open an evidence ID through a typed restore action. |

```json
{
  "command_id": "4b5630ce-baf1-4113-a395-b06bdd39f42e",
  "expected_revision": 12,
  "rendered_revision": 12,
  "transcript": "Add this view to the report with the note Target Alpha reviewed."
}
```

The server loads the referenced session and parses outside the database transaction. Then it locks the session row with `SELECT ... FOR UPDATE`. Check for an existing `(session_id, command_id)` before checking the revision. An identical retry returns the stored result, even if the current revision has advanced. A new command must match the expected revision. Resolve “this” against that revision, run a pure reducer on the typed action, and commit the next view state, event, and any saved reference atomically. Store a request hash so reusing a command ID with a different payload fails. A clarification can record a command outcome without advancing the view revision. On a stale command, reload the view and ask the user to submit from what is now on screen.

Use three tables. `sessions` owns the current case and revision. `case_events` records the input, typed action, outcome, and resulting revision with the unique command key. `saved_references` stores the evidence payload, user note, and owning event ID. A report is a deterministic rendering of the user’s notes and references. This flow works over REST on one console.

## 8. Make a reference restore the actual view

Store the following in each saved reference:

- Case ID, fixture revision, frame-of-reference UID, series UID, and current slice’s SOP Instance UID. Derive the stack index from the manifest at restore time.
- Selected marker ID and LPS point, or an explicit empty selection. Save CT display range and, if enabled, the viewport camera state needed to restore pan and zoom. For the initial implementation, a fixed CT framing with scrolling and window presets is sufficient.
- 3D camera position, target, up vector, field of view, zoom, and visible mesh IDs. Store camera coordinates in the documented Three.js scene frame and keep the same scene origin when restoring.
- Note, session revision, event ID, and creation time. Preserve the note field separately from the instruction used to create it.

On restore, check the asset revision and find the slice by SOP UID. Await the CT image load, then apply its display state. Restore the 3D camera and marker from the same saved payload. Advance the frontend’s rendered revision only after the CT confirms the expected image and the 3D adapter confirms its matching render. Use an application token to ignore late completion from a previous render request. Display success after both panels agree. The saved payload is the sole input for restoring a reference.

## 9. Implementation order

The milestones below describe the whole product. Section 10 gives each person an independent build path.

1. **Generate fixtures and verify geometry.** Add `scripts/make_demo_case.py` and `tests/test_geometry.py`. Verify metadata, non-square spacing, left/right markers, and sorting after shuffling filenames and instance numbers.
2. **Get both panes running.** Add `web/src/viewers/ct.ts` and `web/src/viewers/mesh.ts`. Display both fixtures. Use one click to prove that a single LPS target maps to the correct slice and 3D position. Confirm both the development and production builds load the DICOM worker.
3. **Add canonical state and simple keyboard commands.** Implement `api/app/domain/actions.py`, `reducer.py`, and `parser.py`. Build typed requests and update the panes using their adapters. Test without any voice provider.
4. **Persist capture and restore.** Add Alembic migrations, a transactional command service, and a report component. Preview a saved reference after refresh and from an unrelated slice. Test duplicate IDs and simultaneous edits against real PostgreSQL.
5. **Wire Wispr Flow into the same input.** Dictate the supported commands live. Add the model fallback behind a configuration flag. Capture show/rotate/save speed and classify rejected commands by cause.
6. **Package the demo.** Serve the Vite build and fixtures on one origin. Proxy the FastAPI routes. Include a **New demo case** button that creates an independent session, a visible synthetic-case label, and a one-minute recorded walkthrough.

## 10. Work split for Mathew and Devadathan

**Devadathan owns the browser and imaging assets. Mathew owns the command engine, saved state, and deployment.** Start both tracks from the interface below. Devadathan supplies responses from a browser mock. Mathew supplies case data from a small JSON test manifest. Both can complete their own acceptance tests before connecting the real components.

| Owner | Build | Run and verify independently |
|---|---|---|
| **Devadathan M R** | Own `web/`, `scripts/make_demo_case.py`, and imaging fixture tests. Generate the synthetic DICOM stack and meshes. Build the Cornerstone viewer, Three.js scene, LPS picking and marker overlays, Wispr Flow input field, and report drawer. Track when both panes finish rendering a revision. Keep `web/public/cases/` as the publish location for the generated case. | Run Vite with `VITE_API_MODE=mock`. Use the real local viewer assets and scripted API responses for show, rotate, save, restore, clarification, and HTTP 409. Persist mock snapshots in browser storage so a reload is testable. Finish when the matching CT and 3D markers are visible and the report restores the original slice and camera after refresh. |
| **Mathew Joseph** | Own `api/`, database migrations, and the deployment configuration. Build the manifest reader, deterministic command parser, optional model fallback, state reducer, revision checks, idempotency, and saved references. Make the case directory configurable through `SCRUBVIEW_CASE_DIR`. | Run FastAPI and the test database with a hand-written manifest in `api/tests/fixtures/`. Put three slice planes, Alpha and Beta, and display presets in it. Use direct HTTP requests in pytest. Finish when show → rotate → save → navigate → restore works through the API, an identical retry yields one report entry, a stale revision returns 409, and an ambiguous command leaves the revision unchanged. |

### Interface both can start against

- **Case manifest.** Use the section 6 schema. The case fields are `case_id`, `asset_revision`, `study_uid`, `series_uid`, `frame_of_reference_uid`, `scene_origin_lps_mm`, `image_orientation_patient`, `pixel_spacing_mm`, `rows`, and `columns`. The arrays are `slices` with `sop_instance_uid`, `image_position_lps_mm`, and `url`, `landmarks` with `id`, `label`, and `lps_mm`, `meshes` with `id` and `url`, and `window_presets` with `id`, `label`, and `voi`. Use `demo-001` for the case and `alpha` and `beta` for the landmark IDs. Mathew’s test manifest can use placeholder asset URLs because the API reads metadata only.
- **Requests.** Use the endpoints in section 7. The browser sends text to `/api/session/commands` and typed actions to `/api/session/view-actions`. Both mutations send `command_id`, `expected_revision`, and `rendered_revision`. In the `action` field, send a `type` and its arguments. Use `SET_SLICE` with `sop_instance_uid`, `SELECT_POINT` with `lps_mm`, `SET_WINDOW` with `preset_id`, `SET_CAMERA` with `camera`, or `OPEN_REFERENCE` with `evidence_id`. The browser converts a pick to LPS. The API validates it and resolves the nearest slice.
- **Responses.** Session creation and reload return `revision` and `view`. Mutation responses add `status`, `message`, and `evidence_id` when a reference is created. Return HTTP 409 with `status` set to `conflict` and the latest state for a stale revision. Use the same view shape for mock responses, live responses, and saved references. Report entries contain `evidence_id`, `note`, and `created_at`. The UI restores the view from `OPEN_REFERENCE` and discards view updates older than its latest committed revision.

Example canonical `view` for Alpha. The SOP UID and asset revision are sample values. Each independent fixture uses its own identifiers.

```json
{
  "case_id": "demo-001",
  "asset_revision": "fixture-v1",
  "sop_instance_uid": "1.2.826.0.1.3680043.10.543.37",
  "ct_voi": { "lower": -160, "upper": 240 },
  "marker": { "id": "alpha", "lps_mm": [18.4, -50.4, 10] },
  "camera": {
    "position": [18.4, 10, 300.4],
    "target": [18.4, 10, 50.4],
    "up": [0, 1, 0],
    "fov_deg": 45,
    "zoom": 1,
    "visible_mesh_ids": ["body", "alpha", "beta"]
  }
}
```

Use `marker: null` when there is no selection. Camera coordinates use the Three.js scene frame relative to the manifest’s scene origin. The example assumes scene origin `[0, 0, 0]`. Keep the fetch client and mock client behind the same TypeScript interface so switching transports requires one setting.

### Final integration

Mathew mounts Devadathan’s generated case directory read-only, points the UI at the live same-origin `/api` using `VITE_API_MODE=live`, and runs the smoke test with Devadathan. Dictate “Show target Alpha,” rotate, save the view, navigate away, reload, and restore it from the report. Repeat one save request with its original command ID and check that the report still has one entry. Leave mock mode available so either track can keep iterating independently.

## 11. Demo and acceptance tests

**Demo script.** Start at a random slice. Dictate “Show target Alpha.” Point to the matching marks in CT and 3D. Dictate “Rotate right 30 degrees” and “Add this view to the report with the note Target Alpha reviewed.” Change the window, scroll to Beta, reset the 3D view, and refresh. Open the saved report entry and show that Alpha’s original slice, window, marker, and camera return. End by dictating “Show the target” on a fresh session and showing the clarification.

| Test | Pass condition |
|---|---|
| Coordinate correctness | Known fiducial maps to the expected position within 0.01 mm in the fixture. CT → scene → CT round-trip chooses the original SOP UID. |
| Restore across reload | Snapshot restores the same SOP UID, display range, marker ID and LPS point, and 3D camera parameters after refresh. |
| Duplicate capture | Retry the same capture ID twice. There is exactly one report entry. |
| Stale context | A command parsed against a revision that changed can never capture the newer view implicitly. |
| Missing or ambiguous input | Unrecognized target, malformed model response, timeout, and unresolved “this” create zero view changes and zero report entries. |
| Render race | A delayed earlier image event cannot mark a newer view as ready. |
| Reliability and demo speed | Replay at least 40 labeled commands, including ambiguous inputs. Report exact intent-and-argument matches, incorrect applied actions, and p50/p95 submission-to-render time for each parser path. Treat zero incorrect writes in that corpus as a target. |

## Sources

- [India Runs on Voice official event page](https://hackos.scaler.com/wispr/) and [Scaler participant dashboard](https://hackos.scaler.com/wispr/dashboard.html)
- [Wispr Flow dictation](https://docs.wisprflow.ai/articles/6409258247-starting-your-first-dictation) and [language behavior](https://docs.wisprflow.ai/articles/3191899797-use-flow-with-multiple-languages)
- [DICOM Image Plane Module](https://dicom.nema.org/medical/dicom/current/output/chtml/part03/sect_c.7.6.2.html) and [pydicom dataset writing](https://pydicom.github.io/pydicom/3.0/tutorials/dataset_basics.html)
- [Cornerstone and Vite](https://www.cornerstonejs.org/docs/getting-started/vue-angular-react-etc/#react-vite) and [Cornerstone stack viewport API](https://www.cornerstonejs.org/docs/api/core/namespaces/types/classes/istackviewport/)
- [scikit-image marching cubes](https://scikit-image.org/docs/stable/api/skimage.measure.html#skimage.measure.marching_cubes), [Three.js BufferGeometry](https://threejs.org/docs/pages/BufferGeometry.html), and [OrbitControls](https://threejs.org/docs/pages/OrbitControls.html)
- [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses) and [PostgreSQL row locks](https://www.postgresql.org/docs/current/explicit-locking.html)
