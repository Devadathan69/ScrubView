import os
from collections.abc import Callable
from pathlib import Path
from typing import Annotated, TypeVar

from fastapi import Cookie, FastAPI, HTTPException, Response
from fastapi.responses import JSONResponse

from .case import Case
from .models import CommandRequest, CommandResult, Manifest, Report, SessionState, ViewActionRequest
from .service import SessionNotFound, Sessions

COOKIE_NAME = "scrubview_session"
DEFAULT_CASE_DIRECTORY = Path(__file__).resolve().parents[2] / "fixtures" / "demo-001"
SessionCookie = Annotated[str | None, Cookie(alias=COOKIE_NAME)]
Result = TypeVar("Result")


def create_app(case_directory: Path | None = None) -> FastAPI:
    directory = case_directory or Path(os.environ.get("SCRUBVIEW_CASE_DIR", DEFAULT_CASE_DIRECTORY))
    manifest = Manifest.model_validate_json((directory / "manifest.json").read_text())
    sessions = Sessions(Case(manifest))
    app = FastAPI(title="ScrubView API", version="0.1.0")

    @app.post("/api/demo-sessions", response_model=SessionState)
    def create_session(response: Response) -> SessionState:
        key, state = sessions.create()
        response.set_cookie(COOKIE_NAME, key, httponly=True, samesite="lax", path="/api")
        return state

    @app.get("/api/session", response_model=SessionState)
    def current_session(session_key: SessionCookie = None) -> SessionState:
        return _with_session(session_key, sessions.get)

    @app.get("/api/session/report", response_model=Report)
    def report(session_key: SessionCookie = None) -> Report:
        return _with_session(session_key, sessions.report)

    @app.post("/api/session/commands", response_model=CommandResult, responses={409: {"model": CommandResult}})
    def command(request: CommandRequest, session_key: SessionCookie = None) -> CommandResult | JSONResponse:
        return _mutation_response(_with_session(session_key, lambda key: sessions.mutate(key, request)))

    @app.post("/api/session/view-actions", response_model=CommandResult, responses={409: {"model": CommandResult}})
    def view_action(request: ViewActionRequest, session_key: SessionCookie = None) -> CommandResult | JSONResponse:
        return _mutation_response(_with_session(session_key, lambda key: sessions.mutate(key, request)))

    return app


def _with_session(session_key: str | None, callback: Callable[[str], Result]) -> Result:
    if session_key is None:
        raise HTTPException(status_code=404, detail="Start a demo session first.")
    try:
        return callback(session_key)
    except SessionNotFound as error:
        raise HTTPException(status_code=404, detail="Start a demo session first.") from error


def _mutation_response(result: CommandResult) -> CommandResult | JSONResponse:
    if result.status == "conflict":
        return JSONResponse(status_code=409, content=result.model_dump(mode="json"))
    return result


app = create_app()
