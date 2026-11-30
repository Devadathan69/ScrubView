import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { createApi, apiMode, SessionMissingError } from "./api";
import { loadCase, type ImagingCase } from "./fixture";
import { Icon } from "./Icon";
import { ReportPanel } from "./ReportPanel";
import { ctThumbnail, useReportPreviews } from "./reportPreviews";
import type {
  Camera,
  MutationContext,
  MutationResult,
  ReportEntry,
  ScrubViewApi,
  Session,
  ViewAction,
} from "./types";
import { CtPanel } from "./viewers/ct";
import { MeshPanel } from "./viewers/mesh";

const examples = ["Show target Alpha", "Rotate right 30 degrees", "Add this view to the report"];
const notePrompt = "Add this view to the report with the note ";
type Pane = "ct" | "mesh";
type Notice = { text: string; kind: "idle" | "success" | "clarify" | "error" };

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : "The workspace could not load.";
}

export function App() {
  const [session, setSession] = useState<Session>();
  const [entries, setEntries] = useState<ReportEntry[]>([]);
  const { previews, remember, clearPreviews } = useReportPreviews();
  const [restoredEntry, setRestoredEntry] = useState<ReportEntry>();
  const ctFrame = useRef<HTMLDivElement>(null);
  const commandField = useRef<HTMLTextAreaElement>(null);
  const resources = useRef<{ imaging: ImagingCase; api: ScrubViewApi } | null>(null);
  const current = useRef<Session | undefined>(undefined);
  const panels = useRef({ ct: false, mesh: false });
  const openingCamera = useRef<Camera | undefined>(undefined);
  const [fitOpening, setFitOpening] = useState(false);
  const locked = useRef(false);
  const gesture = useRef<Pane | null>(null);
  const [gestureOwner, setGestureOwner] = useState<Pane | null>(null);
  const [rendered, setRendered] = useState<Session>();
  const [panelError, setPanelError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [command, setCommand] = useState("");
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState<Notice>({ text: "Opening the demo case.", kind: "idle" });

  function commit(next: Session, restored?: ReportEntry, opening = false) {
    current.current = next;
    panels.current = { ct: false, mesh: false };
    openingCamera.current = undefined;
    setFitOpening(opening);
    gesture.current = null;
    setGestureOwner(null);
    setPanelError("");
    setRendered(undefined);
    setRestoredEntry(restored);
    setSession(next);
  }

  function acknowledge(pane: Pane, token: Session, camera?: Camera) {
    if (current.current !== token) return;
    if (pane === "mesh") openingCamera.current = camera;
    panels.current[pane] = true;
    if (panels.current.ct && panels.current.mesh) setRendered(token);
  }

  function viewerFailed(pane: Pane, token: Session, message: string) {
    if (current.current !== token) return;
    panels.current[pane] = false;
    setRendered(undefined);
    setPanelError((pane === "ct" ? "CT" : "3D") + " viewer: " + message);
  }

  async function load(newSession = false) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      if (!resources.current) {
        const imaging = await loadCase();
        resources.current = { imaging, api: createApi(imaging) };
      }
      const { api } = resources.current;
      const next = newSession ? await api.createSession() : await api.getSession().catch((error: unknown) => {
        if (error instanceof SessionMissingError) return api.createSession();
        throw error;
      });
      commit(next, undefined, next.revision === 0);
      if (newSession) {
        clearPreviews();
        setCommand("");
      }
      setEntries([]);
      setEntries((await api.getReport()).entries);
      setNotice({ text: "Ready for a command.", kind: "idle" });
    } catch (error) {
      setNotice({ text: messageFrom(error), kind: "error" });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const imaging = resources.current?.imaging;
  const sameAssets = session && session.view.asset_revision === imaging?.manifest.asset_revision &&
    session.view.case_id === imaging?.manifest.case_id;
  const settled = Boolean(sameAssets && session === rendered && !fitOpening && !busy && !panelError);
  const ready = settled && gestureOwner === null;

  useEffect(() => {
    if (restoredEntry && rendered && rendered === session && imaging) {
      remember(restoredEntry, rendered.view, imaging, ctThumbnail(ctFrame.current));
    }
  }, [restoredEntry, rendered, session, imaging, remember]);

  async function mutate(operation: (context: MutationContext) => Promise<MutationResult>, restoreEntry?: ReportEntry) {
    const displayed = current.current;
    if (locked.current || gesture.current || !panels.current.ct || !panels.current.mesh || !displayed) return;
    locked.current = true;
    setBusy(true);
    const api = resources.current!.api;
    try {
      const response = await operation({
        command_id: crypto.randomUUID(),
        expected_revision: displayed.revision,
        rendered_revision: displayed.revision,
      });
      if (current.current !== displayed || response.revision < displayed.revision) return;
      const captured = response.status === "applied" && response.evidence_id;
      const { sop_instance_uid, ct_voi } = displayed.view;
      const sameImage = response.view.sop_instance_uid === sop_instance_uid &&
        response.view.ct_voi.lower === ct_voi.lower && response.view.ct_voi.upper === ct_voi.upper;
      const thumbnail = captured && sameImage ? ctThumbnail(ctFrame.current) : undefined;
      // A rejected manual gesture can leave a local camera ahead of the server.
      commit({ revision: response.revision, view: response.view }, response.status === "applied" ? restoreEntry : undefined);
      setNotice({
        text: response.message,
        kind: response.status === "applied" ? "success" : response.status === "clarify" ? "clarify" : "error",
      });
      if (response.evidence_id || response.status === "conflict") {
        const report = await api.getReport();
        setEntries(report.entries);
        const entry = captured && report.entries.find((item) => item.evidence_id === captured);
        if (entry) remember(entry, response.view, resources.current!.imaging, thumbnail);
      }
      return response;
    } catch (error) {
      // The server may have committed before the connection failed. Re-read both
      // resources and reapply the canonical camera after an interrupted gesture.
      const recovered = await api.getSession().catch(() => displayed);
      commit({ revision: recovered.revision, view: recovered.view });
      await api.getReport().then((report) => setEntries(report.entries)).catch(() => {});
      setNotice({ text: messageFrom(error), kind: "error" });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const transcript = command.trim();
    if (!transcript || transcript === notePrompt.trim() || !ready) return;
    const response = await sendText(transcript);
    if (response?.status === "applied") {
      setCommand((draft) => draft.trim() === transcript ? "" : draft);
    }
  }

  function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  function act(action: ViewAction) {
    void mutate((context) => resources.current!.api.sendAction({ ...context, action }));
  }

  // Both panes have drawn the untouched starting revision. If its framing needs
  // adjustment, commit the fitted camera through the same API as a manual orbit.
  useEffect(() => {
    if (!fitOpening || busy || panelError || !session || rendered !== session) return;
    setFitOpening(false);
    const camera = openingCamera.current;
    if (camera) act({ type: "SET_CAMERA", camera });
  }, [fitOpening, busy, panelError, session, rendered]);

  function sendText(transcript: string) {
    return mutate((context) => resources.current!.api.sendCommand({ ...context, transcript }));
  }

  function prepare(text: string) {
    setCommand(text);
    commandField.current?.focus();
    if (text === notePrompt) setNotice({ text: "Dictate your note, then press Enter to save the view.", kind: "idle" });
  }

  function restore(entry: ReportEntry) {
    const action: ViewAction = { type: "OPEN_REFERENCE", evidence_id: entry.evidence_id };
    void mutate((context) => resources.current!.api.sendAction({ ...context, action }), entry);
  }

  function paneProps(pane: Pane) {
    return {
      imaging: imaging!, session: session!,
      fitOpeningView: pane === "mesh" && fitOpening,
      interactive: settled && (gestureOwner === null || gestureOwner === pane),
      onAction: act,
      onGesture: (active: boolean) => {
        if (gesture.current && gesture.current !== pane) return;
        gesture.current = active ? pane : null;
        setGestureOwner(gesture.current);
      },
      onReady: (token: Session, camera?: Camera) => acknowledge(pane, token, camera),
      onError: (token: Session, message: string) => viewerFailed(pane, token, message),
    };
  }

  const marker = session?.view.marker;
  const targetName = imaging?.manifest.landmarks.find((landmark) => landmark.id === marker?.id)?.label;
  const mismatch = session && !sameAssets ? "Asset revision mismatch. The session and the local imaging files belong to different case versions." : "";
  const rendering = session && rendered !== session;
  const statusText = mismatch || panelError || (rendering
    ? (restoredEntry ? "Restoring saved view…" : "Rendering the linked view…")
    : gestureOwner ? "Adjusting view…" : notice.text);
  const statusKind = mismatch || panelError ? "error" : rendering || gestureOwner ? "idle" : notice.kind;

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-content">
          <div className="brand"><span className="brand-icon"><Icon name="scan" /></span>ScrubView</div>
          <div className="header-actions">
            <span className="mode"><span aria-hidden="true" />{apiMode === "mock" ? "Mock API" : "Live API"}</span>
            <button type="button" disabled={busy || gestureOwner !== null} onClick={() => void load(true)}>New demo</button>
          </div>
        </div>
      </header>
      <main className="workspace">
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">Synthetic case</p>
            <h1>Imaging workspace</h1>
          </div>
          {session && (
            <dl className="case-context">
              <div><dt>Case</dt><dd>{session.view.case_id}</dd></div>
              <div><dt>Target</dt><dd className="context-target" data-target={marker?.id}>{targetName ?? (marker ? "Selected point" : "—")}</dd></div>
              {marker && <div><dt>LPS (mm)</dt><dd>{marker.lps_mm.map((n) => n.toFixed(1)).join(", ")}</dd></div>}
              <div><dt>Revision</dt><dd>{session.revision}</dd></div>
            </dl>
          )}
          <a className="jump-command" href="#command-input">Go to voice command <Icon name="arrow" /></a>
        </div>
        {sameAssets && imaging && session ? (
          <div className="viewer-grid" key={attempt} aria-busy={!settled}>
            <CtPanel {...paneProps("ct")} frameRef={ctFrame} />
            <MeshPanel {...paneProps("mesh")} onTarget={(label) => sendText("Show target " + label)} />
          </div>
        ) : (
          <section className="loading-view" aria-label="Imaging status">
            <p>{mismatch || notice.text}</p>
            {!busy && <button type="button" onClick={() => void load()}>Retry</button>}
          </section>
        )}
        <div className="tool-grid">
          <section className="tools command-panel" aria-labelledby="command-title">
            <div className="command-deck-heading">
              <h2 className="section-title" id="command-title"><Icon name="voice" />Voice command</h2>
              <span className="command-key"><Icon name="enter" /> Enter to run</span>
            </div>
            <p className="tool-description" id="command-help">Dictate into this field with Wispr Flow, or type a command.</p>
            <form className="command-form" onSubmit={submit}>
              <textarea
                ref={commandField}
                id="command-input"
                aria-label="Command text"
                aria-describedby="command-help"
                rows={2}
                placeholder="Show target Alpha"
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                onKeyDown={submitOnEnter}
              />
              <button type="submit" className="primary" disabled={!command.trim() || command.trim() === notePrompt.trim() || !ready}>
                {busy ? "Working…" : "Run command"} <Icon name="arrow" />
              </button>
            </form>
            <div className="examples" aria-label="Example commands">
              {examples.map((example) => (
                <button type="button" key={example} disabled={!ready} onClick={() => prepare(example)}>{example}</button>
              ))}
            </div>
            <p className={statusKind === "error" ? "notice notice-error" : "notice"} data-kind={statusKind} role="status" aria-atomic="true">
              {statusText}
            </p>
            {panelError && <button type="button" onClick={() => {
              commit({ ...session! });
              setAttempt((value) => value + 1);
            }}>Retry viewers</button>}
          </section>
          <ReportPanel entries={entries} view={session?.view} previews={previews} disabled={!ready}
            restoredId={ready ? restoredEntry?.evidence_id : undefined}
            onRestore={restore} onPrepare={() => prepare(notePrompt)} />
        </div>
      </main>
    </div>
  );
}
