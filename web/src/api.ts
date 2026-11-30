import { createMockApi } from "./mock";
import type { ImagingCase } from "./fixture";
import type {
  ActionRequest,
  CommandRequest,
  MutationResult,
  ReportEntry,
  ScrubViewApi,
  Session,
} from "./types";

export class SessionMissingError extends Error {}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, init);
  if (response.status === 404 && path === "/session") {
    throw new SessionMissingError("Start a demo session first.");
  }
  if (!response.ok && response.status !== 409) {
    throw new Error(`The API returned HTTP ${response.status}.`);
  }
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("The API did not return JSON. Check that FastAPI is running on port 8000.");
  }
  return response.json() as Promise<T>;
}

function post<T>(path: string, body?: ActionRequest | CommandRequest): Promise<T> {
  return request<T>(path, {
    method: "POST",
    ...(body
      ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  });
}

const liveApi: ScrubViewApi = {
  createSession: () => post<Session>("/demo-sessions"),
  getSession: () => request<Session>("/session"),
  sendCommand: (body) => post<MutationResult>("/session/commands", body),
  sendAction: (body) => post<MutationResult>("/session/view-actions", body),
  getReport: () => request<{ entries: ReportEntry[] }>("/session/report"),
};

export const apiMode = import.meta.env.VITE_API_MODE === "live" ? "live" : "mock";
export const createApi = (imaging: ImagingCase) => apiMode === "live" ? liveApi : createMockApi(imaging);
