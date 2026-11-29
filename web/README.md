# ScrubView web starter

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Mock mode works without the API. Run `VITE_API_MODE=live npm run dev` to use FastAPI on port 8000. The development and preview servers proxy `/api` to it.

Type or dictate into the command field and press Enter or select **Run command**. Try “Show target Alpha”, “Rotate right 30 degrees”, and “Add this view to the report with the note Reviewing Alpha”. Then show Beta, reload the tab, and select **Restore view**. Mock references persist for the tab session.

`src/viewers/ct.tsx` and `src/viewers/mesh.tsx` are the imaging adapter entry points. They render labeled placeholders using the shared synthetic fixture. Wire Cornerstone into the CT panel and Three.js into the mesh panel. Use completion signals from both renderers to replace the frame readiness signal in `src/App.tsx`.

`src/types.ts` defines the browser side of the API contract. `src/api.ts` selects the HTTP or mock adapter. Build the production bundle with `npm run build`.
