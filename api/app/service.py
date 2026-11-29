from dataclasses import dataclass, field
from datetime import UTC, datetime
from secrets import token_urlsafe
from threading import Lock

from .case import Case, orbit
from .models import (
    CommandRequest, CommandResult, Landmark, ManualAction, Marker, OpenReference, Report, ReportEntry, ResultStatus, SelectPoint,
    SessionState, SetCamera, SetSlice, SetWindow, View, ViewActionRequest,
)
from .parser import ApplyWindow, Capture, OpenNumber, Orbit, ShowLandmark, SpokenAction, StepSlices, Unsupported, normalize, parse_command


class SessionNotFound(LookupError):
    pass


@dataclass(frozen=True)
class SavedReference:
    entry: ReportEntry
    view: View


@dataclass
class Session:
    view: View
    revision: int = 0
    references: dict[str, SavedReference] = field(default_factory=dict)
    requests: dict[str, tuple[str, CommandResult]] = field(default_factory=dict)


class Sessions:
    """In-memory implementation of the session and mutation contract."""

    def __init__(self, case: Case):
        self.case = case
        self._sessions: dict[str, Session] = {}
        self._lock = Lock()

    def create(self) -> tuple[str, SessionState]:
        with self._lock:
            key = token_urlsafe(32)
            session = Session(view=self.case.initial_view())
            self._sessions[key] = session
            return key, SessionState(revision=session.revision, view=session.view)

    def get(self, key: str) -> SessionState:
        with self._lock:
            session = self._get_session(key)
            return SessionState(revision=session.revision, view=session.view)

    def report(self, key: str) -> Report:
        with self._lock:
            session = self._get_session(key)
            return Report(entries=[reference.entry for reference in session.references.values()])

    def mutate(self, key: str, request: CommandRequest | ViewActionRequest) -> CommandResult:
        payload = request.model_dump_json()
        action = parse_command(request.transcript) if isinstance(request, CommandRequest) else request.action
        with self._lock:
            session = self._get_session(key)
            previous = session.requests.get(request.command_id)
            if previous:
                payload_before, result = previous
                if payload_before == payload:
                    return result
                return self._result(session, "conflict", "This command ID was used for a different request.")
            if request.expected_revision != session.revision:
                return self._result(session, "conflict", "The view changed. Review the current view and try again.")
            if isinstance(action, Capture) and request.rendered_revision != session.revision:
                return self._result(session, "conflict", "Wait for both panels to display the current view before saving.")

            result = self._apply(session, action)
            session.requests[request.command_id] = (payload, result)
            return result

    def _get_session(self, key: str) -> Session:
        session = self._sessions.get(key)
        if session is None:
            raise SessionNotFound
        return session

    def _apply(self, session: Session, action: SpokenAction | ManualAction) -> CommandResult:
        view = session.view
        match action:
            case ShowLandmark(label=label):
                landmark = self._landmark(session, label)
                if landmark is None:
                    options = " or ".join(item.label for item in self.case.manifest.landmarks)
                    return self._result(session, "clarify", f"Which target? Choose {options}.")
                marker = Marker(id=landmark.id, lps_mm=landmark.lps_mm)
                return self._commit(session, self.case.focus(view, marker), f"Showing {landmark.label}.")
            case StepSlices(offset=offset):
                return self._commit(session, self.case.step(view, offset), "Slice selected.")
            case Orbit(degrees=degrees):
                return self._commit(session, orbit(view, degrees), "3D view rotated.")
            case SetWindow(preset_id=label) | ApplyWindow(label=label):
                preset = next((item for item in self.case.manifest.window_presets
                               if normalize(label) in {normalize(item.id), normalize(item.label)}), None)
                if preset is None:
                    return self._result(session, "clarify", "Choose a display preset from this case.")
                return self._commit(session, view.model_copy(update={"ct_voi": preset.voi}), f"Using {preset.label}.")
            case SetSlice(sop_instance_uid=uid):
                if uid not in self.case.slice_indices:
                    return self._result(session, "unsupported", "That slice is unavailable in this case.")
                return self._commit(session, view.model_copy(update={"sop_instance_uid": uid}), "Slice selected.")
            case SelectPoint(lps_mm=point):
                if not self.case.contains(point):
                    return self._result(session, "unsupported", "Pick a point inside the imaging stack.")
                marker = Marker(id="picked", lps_mm=point)
                return self._commit(session, self.case.focus(view, marker), "Point selected.")
            case SetCamera(camera=camera):
                if not set(camera.visible_mesh_ids).issubset(self.case.mesh_ids):
                    return self._result(session, "unsupported", "The camera refers to unknown meshes.")
                return self._commit(session, view.model_copy(update={"camera": camera}), "Camera pose saved.")
            case Capture(note=note):
                entry = ReportEntry(evidence_id=token_urlsafe(12), note=note, created_at=datetime.now(UTC))
                session.references[entry.evidence_id] = SavedReference(entry=entry, view=view)
                return self._commit(session, view, "View saved to the report.", entry.evidence_id)
            case OpenReference(evidence_id=evidence_id):
                return self._restore(session, session.references.get(evidence_id))
            case OpenNumber(number=number):
                entries = list(session.references.values())
                return self._restore(session, entries[number - 1] if 1 <= number <= len(entries) else None)
            case Unsupported(message=message):
                return self._result(session, "unsupported", message)

    def _landmark(self, session: Session, label: str) -> Landmark | None:
        landmarks = self.case.manifest.landmarks
        if label in {"target", "mark", "it"} and session.view.marker is not None:
            return next((item for item in landmarks if item.id == session.view.marker.id), None)
        return next((item for item in landmarks
                     if label in {normalize(item.id), normalize(item.label), normalize(item.label).removeprefix("target ")}),
                    None)

    def _restore(self, session: Session, reference: SavedReference | None) -> CommandResult:
        if reference is None:
            return self._result(session, "clarify", "Choose an existing report entry.")
        if reference.view.asset_revision != self.case.manifest.asset_revision:
            return self._result(session, "unsupported", "This report entry belongs to a different asset revision.")
        return self._commit(session, reference.view, "Saved view restored.")

    @staticmethod
    def _commit(session: Session, view: View, message: str, evidence_id: str | None = None) -> CommandResult:
        session.view = view
        session.revision += 1
        return Sessions._result(session, "applied", message, evidence_id)

    @staticmethod
    def _result(session: Session, status: ResultStatus, message: str, evidence_id: str | None = None) -> CommandResult:
        return CommandResult(
            revision=session.revision, view=session.view, status=status, message=message, evidence_id=evidence_id,
        )
