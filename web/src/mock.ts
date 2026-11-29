import { demoCase, findMarker, initialView, moveToPoint, sliceIds } from "./fixture";
import type {
  Camera,
  CaseView,
  MutationContext,
  MutationResult,
  ReportEntry,
  ScrubViewApi,
  Session,
  ViewAction,
} from "./types";

interface SavedReference {
  entry: ReportEntry;
  view: CaseView;
}

interface MockSession {
  session: Session;
  references: SavedReference[];
  requests: Record<string, { input: string; output: MutationResult }>;
}

const storageKey = "scrubview-starter-v1";

function reset(): MockSession {
  const data = {
    session: { revision: 0, view: initialView() },
    references: [],
    requests: {},
  };
  write(data);
  return data;
}

function read(): MockSession {
  const saved = sessionStorage.getItem(storageKey);
  return saved ? (JSON.parse(saved) as MockSession) : reset();
}

function write(data: MockSession) {
  sessionStorage.setItem(storageKey, JSON.stringify(data));
}

function result(
  session: Session,
  status: MutationResult["status"],
  message: string,
  evidence_id: string | null = null,
): MutationResult {
  return { ...session, status, message, evidence_id };
}

function apply(data: MockSession, view: CaseView, message: string, evidenceId?: string) {
  data.session = { revision: data.session.revision + 1, view };
  return result(data.session, "applied", message, evidenceId);
}

function mutate(
  input: MutationContext,
  operation: (data: MockSession) => MutationResult,
): MutationResult {
  const data = read();
  const inputKey = JSON.stringify(input);
  const previous = Object.hasOwn(data.requests, input.command_id)
    ? data.requests[input.command_id]
    : undefined;
  if (previous) {
    return previous.input === inputKey
      ? previous.output
      : result(data.session, "conflict", "This command ID was already used.");
  }
  if (input.expected_revision !== data.session.revision) {
    return result(data.session, "conflict", "The view has changed. Try the command again.");
  }
  const output = operation(data);
  data.requests = { ...data.requests, [input.command_id]: { input: inputKey, output } };
  write(data);
  return output;
}

function rotate(camera: Camera, degrees: number): Camera {
  const [x, , z] = camera.target;
  const offsetX = camera.position[0] - x;
  const offsetZ = camera.position[2] - z;
  const angle = (degrees * Math.PI) / 180;
  return {
    ...camera,
    position: [
      x + offsetX * Math.cos(angle) + offsetZ * Math.sin(angle),
      camera.position[1],
      z + offsetZ * Math.cos(angle) - offsetX * Math.sin(angle),
    ],
  };
}

function runAction(data: MockSession, action: ViewAction): MutationResult {
  const { view } = data.session;
  switch (action.type) {
    case "SET_SLICE":
      return sliceIds.includes(action.sop_instance_uid)
        ? apply(data, { ...view, sop_instance_uid: action.sop_instance_uid }, "Slice selected.")
        : result(data.session, "unsupported", "That slice is outside the demo fixture.");
    case "SELECT_POINT":
      return apply(data, moveToPoint(view, { id: "selected", lps_mm: action.lps_mm }), "Point selected.");
    case "SET_WINDOW": {
      const preset = demoCase.window_presets.find((entry) => entry.id === action.preset_id);
      return preset
        ? apply(data, { ...view, ct_voi: preset.voi }, `${preset.label} window applied.`)
        : result(data.session, "unsupported", "That window is outside the demo fixture.");
    }
    case "SET_CAMERA":
      return apply(data, { ...view, camera: action.camera }, "Camera updated.");
    case "OPEN_REFERENCE": {
      const saved = data.references.find(({ entry }) => entry.evidence_id === action.evidence_id);
      return saved
        ? apply(data, saved.view, "Saved view restored.")
        : result(data.session, "unsupported", "That reference is missing.");
    }
  }
}

function runCommand(
  data: MockSession,
  transcript: string,
  renderedRevision: number,
): MutationResult {
  const text = transcript.trim();
  const command = text.toLowerCase().replace(/[.!?]+$/, "");
  const { view } = data.session;
  const target = command.match(/^(?:(?:show|find|select|jump to)\s+(?:the\s+)?(?:target\s+)?)?(alpha|beta)$/)?.[1];
  if (target) {
    const marker = findMarker(target);
    if (marker) {
      return apply(data, moveToPoint(view, marker), `Showing target ${target === "alpha" ? "Alpha" : "Beta"}.`);
    }
  }
  if (/^show (?:the )?target$/.test(command)) {
    if (view.marker) {
      return apply(data, moveToPoint(view, view.marker), "Showing the selected target.");
    }
    return result(data.session, "clarify", "Which target, Alpha or Beta?");
  }

  const rotation = command.match(/^rotate (left |right )?(\d+)(?: degrees?)?(?: (left|right))?$/);
  if (rotation) {
    const [, before, angle, after] = rotation;
    const degrees = Number(angle);
    if (!Number.isSafeInteger(degrees) || degrees < 1 || degrees > 360) {
      return result(data.session, "unsupported", "Choose an angle from 1 to 360 degrees.");
    }
    const direction = (before?.trim() ?? after) === "left" ? -1 : 1;
    return runAction(data, { type: "SET_CAMERA", camera: rotate(view.camera, degrees * direction) });
  }
  const step = command.match(/^(?:go to the )?(next|previous) (?:(\d+|one|two|three) )?slices?$/);
  if (step) {
    const words: Record<string, number> = { one: 1, two: 2, three: 3 };
    const distance = words[step[2]] ?? Number(step[2] ?? 1);
    const currentIndex = sliceIds.indexOf(view.sop_instance_uid);
    const nextIndex = Math.min(sliceIds.length - 1, Math.max(0, currentIndex + (step[1] === "next" ? distance : -distance)));
    return runAction(data, { type: "SET_SLICE", sop_instance_uid: sliceIds[nextIndex] });
  }
  const preset = demoCase.window_presets.find((entry) =>
    command === `use the ${entry.label.toLowerCase()} window`,
  );
  if (preset) {
    return runAction(data, { type: "SET_WINDOW", preset_id: preset.id });
  }

  const capture = text.match(/^add this view to the report(?: with the note (.+))?[.!?]?$/i);
  if (capture) {
    if (renderedRevision !== data.session.revision) {
      return result(data.session, "conflict", "Wait for the current view to finish rendering.");
    }
    const entry = {
      evidence_id: `reference-${data.references.length + 1}`,
      note: capture[1] ?? "",
      created_at: new Date().toISOString(),
    };
    data.references.push({ entry, view });
    return apply(data, view, "View saved to the report.", entry.evidence_id);
  }

  return result(data.session, "unsupported", "Try “Show target Alpha” or “Add this view to the report.”");
}

export const mockApi: ScrubViewApi = {
  createSession: async () => reset().session,
  getSession: async () => read().session,
  sendCommand: async (request) => mutate(
    request,
    (data) => runCommand(data, request.transcript, request.rendered_revision),
  ),
  sendAction: async (request) => mutate(request, (data) => runAction(data, request.action)),
  getReport: async () => ({ entries: read().references.map(({ entry }) => entry) }),
};
