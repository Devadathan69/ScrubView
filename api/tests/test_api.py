from unittest import IsolatedAsyncioTestCase

from httpx import ASGITransport, AsyncClient

from app.main import create_app


class SessionApiTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.app = create_app()
        self.client = await self.enterAsyncContext(
            AsyncClient(transport=ASGITransport(app=self.app), base_url="http://scrubview.test")
        )

    async def begin(self):
        response = await self.client.post("/api/demo-sessions")
        self.assertEqual(response.status_code, 200)
        self.assertIn("HttpOnly", response.headers["set-cookie"])
        self.assertEqual(response.json()["revision"], 0)
        return response.json()["view"]

    async def send(self, command_id, revision, transcript, *, rendered_revision=None):
        return await self.client.post("/api/session/commands", json={
            "command_id": command_id,
            "expected_revision": revision,
            "rendered_revision": revision if rendered_revision is None else rendered_revision,
            "transcript": transcript,
        })

    async def test_saved_view_restores_after_navigation_and_reload(self):
        await self.begin()
        alpha = (await self.send("alpha", 0, "Show target Alpha")).json()["view"]
        self.assertTrue(alpha["sop_instance_uid"].endswith(".37"))
        self.assertEqual(alpha["marker"], {"id": "alpha", "lps_mm": [18.4, -50.4, 10]})
        self.assertEqual(alpha["camera"]["target"], [18.4, 10, 50.4])
        rotated = (await self.send("rotate", 1, "Rotate right 30 degrees")).json()["view"]
        self.assertNotEqual(rotated["camera"]["position"], alpha["camera"]["position"])
        self.assertEqual(rotated["marker"], alpha["marker"])
        self.assertEqual(rotated["sop_instance_uid"], alpha["sop_instance_uid"])

        saved = (await self.send("save", 2, "Add this view to the report with the note Keep Alpha’s pose!")).json()
        evidence = saved["evidence_id"]
        self.assertTrue(evidence)
        beta = (await self.send("beta", 3, "Show Beta")).json()["view"]
        self.assertNotEqual(beta["sop_instance_uid"], alpha["sop_instance_uid"])
        window = (await self.send("window", 4, "Use the wide window")).json()["view"]
        self.assertEqual(window["ct_voi"], {"lower": -1024, "upper": 1024})

        async with AsyncClient(transport=ASGITransport(app=self.app), base_url="http://scrubview.test",
                               cookies=self.client.cookies) as reloaded:
            state = (await reloaded.get("/api/session")).json()
            self.assertEqual(state, {"revision": 5, "view": window})
            entries = (await reloaded.get("/api/session/report")).json()["entries"]
            self.assertEqual([(entry["evidence_id"], entry["note"]) for entry in entries],
                             [(evidence, "Keep Alpha’s pose!")])
            restored = await reloaded.post("/api/session/view-actions", json={
                "command_id": "restore",
                "expected_revision": 5,
                "rendered_revision": 5,
                "action": {"type": "OPEN_REFERENCE", "evidence_id": evidence},
            })
        self.assertEqual(restored.status_code, 200)
        self.assertEqual(restored.json()["view"], rotated)

    async def test_duplicate_capture_and_stale_command(self):
        await self.begin()
        first = (await self.send("capture", 0, "Save this view")).json()
        await self.send("move", 1, "Next slice")
        retry = (await self.send("capture", 0, "Save this view")).json()
        self.assertEqual(first, retry)
        self.assertEqual(len((await self.client.get("/api/session/report")).json()["entries"]), 1)
        for response in (
            await self.send("capture", 0, "Show Beta"),
            await self.send("stale", 1, "Show Alpha"),
            await self.send("rendering", 2, "Save this view", rendered_revision=1),
        ):
            self.assertEqual(response.status_code, 409)
            self.assertEqual(response.json()["status"], "conflict")
            self.assertEqual(response.json()["revision"], 2)

    async def test_clarification_and_new_session_are_independent(self):
        no_session = await self.client.get("/api/session")
        self.assertEqual(no_session.status_code, 404)
        initial = await self.begin()
        result = (await self.send("clarify", 0, "Show the target")).json()
        self.assertEqual(result["status"], "clarify")
        self.assertEqual(result["revision"], 0)
        self.assertEqual(result["view"], initial)

        await self.send("first-save", 0, "Save this view")
        await self.begin()
        self.assertEqual((await self.client.get("/api/session/report")).json(), {"entries": []})

    async def test_manual_point_uses_nearest_slice_and_rejects_outside_point(self):
        await self.begin()
        for point, revision, expected_status in (
            ([18.4, -50.4, 9.8], 0, "applied"),
            ([800, -50.4, 10], 1, "unsupported"),
        ):
            response = await self.client.post("/api/session/view-actions", json={
                "command_id": f"point-{point[0]}",
                "expected_revision": revision,
                "rendered_revision": revision,
                "action": {"type": "SELECT_POINT", "lps_mm": point},
            })
            self.assertEqual(response.status_code, 200)
            state = response.json()
            self.assertEqual(state["status"], expected_status)
            self.assertEqual(state["revision"], 1)
            self.assertTrue(state["view"]["sop_instance_uid"].endswith(".37"))
