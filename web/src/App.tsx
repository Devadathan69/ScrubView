import { useEffect, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { api, apiMode, SessionMissingError } from "./api";
import { demoCase } from "./fixture";
import type {
  MutationContext,
  MutationResult,
  ReportEntry,
  Session,
  ViewAction,
} from "./types";
import { CtPanel } from "./viewers/ct";
import { MeshPanel } from "./viewers/mesh";

const examples = ["Show target Alpha", "Rotate right 30 degrees", "Add this view to the report"];

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : "The workspace could not load.";
}

export function App() {
  const [session, setSession] = useState<Session>();
  const [entries, setEntries] = useState<ReportEntry[]>([]);
  const [renderedRevision, setRenderedRevision] = useState<number | null>(null);
  const [command, setCommand] = useState("");
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState({ text: "Opening the demo case.", error: false });

  async function load(newSession = false) {
    setBusy(true);
    try {
      const next = newSession ? await api.createSession() : await api.getSession().catch((error: unknown) => {
        if (error instanceof SessionMissingError) return api.createSession();
        throw error;
      });
      const report = await api.getReport();
      setSession(next);
      setEntries(report.entries);
      setNotice({ text: "Ready for a command.", error: false });
    } catch (error) {
      setNotice({ text: messageFrom(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  // Replace the frame signal with readiness from both adapters when loading real images.
  useEffect(() => {
    if (!session) return;
    const frame = requestAnimationFrame(() => setRenderedRevision(session.revision));
    return () => cancelAnimationFrame(frame);
  }, [session]);

  const ready = Boolean(session && session.revision === renderedRevision && !busy);

  async function mutate(operation: (context: MutationContext) => Promise<MutationResult>) {
    if (!ready || !session) return;
    setBusy(true);
    try {
      const response = await operation({
        command_id: crypto.randomUUID(),
        expected_revision: session.revision,
        rendered_revision: session.revision,
      });
      setSession((current) => !current || response.revision >= current.revision
        ? { revision: response.revision, view: response.view }
        : current);
      setNotice({
        text: response.message,
        error: response.status === "unavailable" || response.status === "conflict",
      });
      if (response.evidence_id || response.status === "conflict") {
        setEntries((await api.getReport()).entries);
      }
    } catch (error) {
      setNotice({ text: messageFrom(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const transcript = command.trim();
    if (!transcript || !ready) return;
    void mutate((context) => api.sendCommand({ ...context, transcript }));
  }

  function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
  }

  function act(action: ViewAction) {
    void mutate((context) => api.sendAction({ ...context, action }));
  }

  const marker = session?.view.marker;
  const targetName = demoCase.landmarks.find((landmark) => landmark.id === marker?.id)?.label;

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-content">
          <div className="brand"><span className="brand-icon" aria-hidden="true" />ScrubView</div>
          <div className="header-actions">
            <span className="mode"><span aria-hidden="true" />{apiMode === "mock" ? "Mock API" : "Live API"}</span>
            <button type="button" disabled={busy} onClick={() => void load(true)}>New demo</button>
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
              <div><dt>Target</dt><dd>{targetName ?? (marker ? "Selected point" : "—")}</dd></div>
              <div><dt>Revision</dt><dd>{session.revision}</dd></div>
            </dl>
          )}
        </div>
        {session ? (
          <div className="viewer-grid">
            <CtPanel
              view={session.view}
              disabled={!ready}
              onSlice={(sop_instance_uid) => act({ type: "SET_SLICE", sop_instance_uid })}
            />
            <MeshPanel view={session.view} />
          </div>
        ) : (
          <section className="loading-view" aria-label="Imaging status">
            <p>{notice.text}</p>
            {!busy && <button type="button" onClick={() => void load()}>Retry</button>}
          </section>
        )}
        <div className="tool-grid">
          <section className="tools" aria-labelledby="command-title">
            <h2 id="command-title">Voice command</h2>
            <p className="tool-description">Focus the field and dictate with Wispr Flow, or type a command.</p>
            <form className="command-form" onSubmit={submit}>
              <textarea
                aria-label="Command text"
                rows={2}
                placeholder="Show target Alpha"
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                onKeyDown={submitOnEnter}
              />
              <button type="submit" className="primary" disabled={!command.trim() || !ready}>
                {busy ? "Working…" : "Run command"}
              </button>
            </form>
            <div className="examples" aria-label="Example commands">
              {examples.map((example) => (
                <button type="button" key={example} disabled={!ready} onClick={() => setCommand(example)}>{example}</button>
              ))}
            </div>
            <p className={notice.error ? "notice notice-error" : "notice"} role="status">
              {notice.text}
            </p>
          </section>
          <section className="tools" aria-labelledby="report-title">
            <div className="report-heading"><h2 id="report-title">Case report</h2><span>{entries.length} saved</span></div>
            {entries.length ? (
              <ul className="reference-list">
                {entries.map((entry, index) => (
                  <li key={entry.evidence_id}>
                    <div><strong>Reference {index + 1}</strong>{entry.note && <p>{entry.note}</p>}</div>
                    <button
                      type="button"
                      disabled={!ready}
                      onClick={() => act({ type: "OPEN_REFERENCE", evidence_id: entry.evidence_id })}
                    >
                      Restore view
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-report">Saved views will appear here.</p>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
