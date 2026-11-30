# ScrubView

ScrubView is a voice-first imaging console for a synthetic operating-room simulation. The project pairs a CT viewer and 3D model with report entries that restore the exact view a user saved. [idea.md](idea.md) contains the product spec, imaging coordinates, API contract, and work split.

The browser displays a 64-slice synthetic CT series in Cornerstone and the corresponding surfaces in Three.js. Both panels share patient-space coordinates. The generated case ships in `web/public/cases/demo-001/`. The browser mock and the FastAPI service implement the same command and report interface.

## Devadathan · Web and imaging

Use Node.js 20.19+ or 22.12+.

```sh
cd web
npm ci
npm run dev
```

Open the Vite URL printed in the terminal. Mock mode runs on its own and keeps report references across browser refreshes. Try these commands in the visible input field by typing or dictating with Wispr Flow.

1. “Show target Alpha”
2. “Rotate right 30 degrees”
3. “Add this view to the report with the note Target Alpha reviewed.”
4. “Show target Beta”
5. Refresh and open the saved report entry to restore Alpha’s slice and camera.

Build the browser with `npm run build` and serve it with `npm run preview`. See [the imaging README](web/README.md) for controls, asset regeneration and browser tests.

## Mathew · API and state

Use Python 3.12+ and uv.

```sh
cd api
uv sync
uv run uvicorn app.main:app --reload
```

FastAPI serves interactive docs at <http://127.0.0.1:8000/docs>. Its default three-plane fixture supports backend tests. For the imaging console, set `SCRUBVIEW_CASE_DIR` to the absolute path of `web/public/cases/demo-001` before starting FastAPI.

```sh
cd api
uv run pytest
```

The starter handles view commands, saved-reference replay, stale revisions, and duplicate command IDs. The API keeps sessions in memory until the process stops. PostgreSQL persistence and model-backed parsing are follow-on work described in [idea.md](idea.md).

## Run both together

Start the API on port 8000 with the generated case. From the repository root in PowerShell:

```powershell
$env:SCRUBVIEW_CASE_DIR = (Resolve-Path web/public/cases/demo-001).Path
cd api
uv run uvicorn app.main:app --reload
```

In a second PowerShell terminal at the repository root:

```powershell
cd web
$env:VITE_API_MODE = "live"
npm run dev
```

Vite proxies `/api` to the FastAPI process. Repeat the same show, rotate, save, and restore workflow against the live API. Both workstreams can use the default mock or real API as needed without sharing credentials or a deployment.
