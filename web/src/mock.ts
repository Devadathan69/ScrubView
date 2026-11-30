import type { ImagingCase } from "./fixture";
import type {
  Camera, CaseView, CommandRequest, MutationContext, MutationResult, ReportEntry,
  ScrubViewApi, Session, ViewAction,
} from "./types";

interface SavedReference {
  entry: ReportEntry;
  view: CaseView;
  series_uid: string;
  frame_of_reference_uid: string;
  revision: number;
  event_id: string;
}

interface MockSession {
  session: Session;
  references: SavedReference[];
  requests: Record<string, { input: string; output: MutationResult }>;
}

const storageKey = "scrubview-starter-v1";
const numberWords = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

function result(data: MockSession, status: MutationResult["status"], message: string): MutationResult {
  return { ...data.session, status, message };
}

function apply(data: MockSession, view: CaseView, message: string) {
  data.session = { revision: data.session.revision + 1, view };
  return result(data, "applied", message);
}

function rotate(camera: Camera, degrees: number): Camera {
  const [tx, , tz] = camera.target;
  const x = camera.position[0] - tx;
  const z = camera.position[2] - tz;
  const angle = degrees * Math.PI / 180;
  return { ...camera, position: [tx + x * Math.cos(angle) + z * Math.sin(angle),
    camera.position[1], tz - x * Math.sin(angle) + z * Math.cos(angle)] };
}

export function createMockApi(imaging: ImagingCase): ScrubViewApi {
  const { manifest, sliceIds } = imaging;

  function reset(): MockSession {
    const data = { session: { revision: 0, view: imaging.initialView() }, references: [], requests: {} };
    sessionStorage.setItem(storageKey, JSON.stringify(data));
    return data;
  }

  function read(): MockSession {
    const saved = sessionStorage.getItem(storageKey);
    return saved ? JSON.parse(saved) : reset();
  }

  function mutate(request: MutationContext, operation: (data: MockSession) => MutationResult) {
    const data = read();
    const input = JSON.stringify(request);
    const previous = Object.hasOwn(data.requests, request.command_id) && data.requests[request.command_id];
    if (previous) {
      return previous.input === input ? previous.output : result(data, "conflict", "This command ID was already used.");
    }
    if (data.session.revision !== request.expected_revision) {
      return result(data, "conflict", "The view changed. Review the current view and try again.");
    }
    const output = operation(data);
    if (output.status !== "conflict") {
      data.requests[request.command_id] = { input, output };
      sessionStorage.setItem(storageKey, JSON.stringify(data));
    }
    return output;
  }

  function restore(data: MockSession, saved?: SavedReference) {
    if (!saved) return result(data, "clarify", "Choose an existing report entry.");
    if (saved.view.case_id !== manifest.case_id || saved.view.asset_revision !== manifest.asset_revision ||
        saved.series_uid !== manifest.series_uid || saved.frame_of_reference_uid !== manifest.frame_of_reference_uid) {
      return result(data, "unsupported", "This report entry belongs to a different asset revision.");
    }
    return apply(data, saved.view, "Saved view restored.");
  }

  function act(data: MockSession, action: ViewAction) {
    const { view } = data.session;
    switch (action.type) {
      case "SET_SLICE":
        return sliceIds.includes(action.sop_instance_uid)
          ? apply(data, { ...view, sop_instance_uid: action.sop_instance_uid }, "Slice selected.")
          : result(data, "unsupported", "That slice is unavailable in this case.");
      case "SELECT_POINT":
        return imaging.contains(action.lps_mm)
          ? apply(data, imaging.focus(view, { id: "picked", lps_mm: action.lps_mm }), "Point selected.")
          : result(data, "unsupported", "Pick a point inside the imaging stack.");
      case "SET_WINDOW": {
        const preset = manifest.window_presets.find((item) => item.id === action.preset_id);
        return preset ? apply(data, { ...view, ct_voi: preset.voi }, "Using " + preset.label + ".")
          : result(data, "clarify", "Choose a display preset from this case.");
      }
      case "SET_CAMERA":
        return apply(data, { ...view, camera: action.camera }, "Camera pose saved.");
      case "OPEN_REFERENCE":
        return restore(data, data.references.find((saved) => saved.entry.evidence_id === action.evidence_id));
    }
  }

  function command(data: MockSession, request: CommandRequest): MutationResult {
    const text = request.transcript.trim();
    const capture = text.match(/^(?:add this view to (?:the )?report|save (?:this|the current) view)(?:\s+with\s+(?:the\s+)?note(?:\s+|:\s*)([\s\S]+))?[.!?]?$/i);
    const { view, revision } = data.session;
    if (capture) {
      if (request.rendered_revision !== revision) return result(data, "conflict", "Wait for both panels before saving.");
      const entry = { evidence_id: "reference-" + (data.references.length + 1), note: capture[1] ?? "", created_at: new Date().toISOString() };
      data.references.push({ entry, view, revision, event_id: request.command_id,
        series_uid: manifest.series_uid, frame_of_reference_uid: manifest.frame_of_reference_uid });
      return { ...apply(data, view, "View saved to the report."), evidence_id: entry.evidence_id };
    }
    const phrase = text.toLowerCase().replace(/[.!?]+$/, "").replace(/-/g, " ").replace(/\s+/g, " ");
    const show = phrase.match(/^(?:show|find|jump to|select) (?:the )?(?:target )?(.+)$/);
    if (show || manifest.landmarks.some((item) => item.id === phrase)) {
      const label = show?.[1] ?? phrase;
      const id = ["target", "mark", "it"].includes(label) ? view.marker?.id : label;
      const point = manifest.landmarks.find((item) => item.id === id || item.label.toLowerCase() === id);
      return point ? apply(data, imaging.focus(view, { id: point.id, lps_mm: point.lps_mm }), "Showing " + point.label + ".")
        : result(data, "clarify", "Which target, Alpha or Beta?");
    }
    const orbit = phrase.match(/^rotate (?:(left|right) (\d+)(?: degrees?)?|(\d+)(?: degrees?)? (left|right))$/);
    if (orbit) {
      const degrees = Number(orbit[2] ?? orbit[3]);
      if (degrees < 1 || degrees > 180) return result(data, "unsupported", "Choose an angle from 1 to 180 degrees.");
      const direction = (orbit[1] ?? orbit[4]) === "left" ? -1 : 1;
      return apply(data, { ...view, camera: rotate(view.camera, degrees * direction) }, "3D view rotated.");
    }
    const step = phrase.match(/^(?:go to (?:the )?)?(next|previous|back)(?: ([\da-z]+))? slices?$/);
    if (step) {
      const count = step[2] ?? "one";
      const amount = /^\d+$/.test(count) ? Number(count) : numberWords.indexOf(count) + 1;
      if (amount >= 1 && amount <= 100) {
        const index = sliceIds.indexOf(view.sop_instance_uid) + (step[1] === "next" ? amount : -amount);
        return act(data, { type: "SET_SLICE", sop_instance_uid: sliceIds[Math.max(0, Math.min(index, sliceIds.length - 1))] });
      }
    }
    const window = phrase.match(/^use (?:the )?(.+) window$/);
    if (window) return act(data, { type: "SET_WINDOW", preset_id: window[1].replace(/ /g, "-") });
    const open = phrase.match(/^(?:open|restore) (?:saved )?(?:reference|report entry) #?(\d+)$/);
    if (open) return restore(data, data.references[Number(open[1]) - 1]);
    return result(data, "unsupported", "Try showing Alpha, rotating right 30 degrees, or saving this view.");
  }

  return {
    createSession: async () => reset().session,
    getSession: async () => read().session,
    sendCommand: async (request) => mutate(request, (data) => command(data, request)),
    sendAction: async (request) => mutate(request, (data) => act(data, request.action)),
    getReport: async () => ({ entries: read().references.map(({ entry }) => entry) }),
  };
}
