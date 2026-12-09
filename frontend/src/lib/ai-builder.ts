import { apiFetch, fetchApiResponse, parseApiResponse } from "@/lib/api-client";
import type {
  BuilderCostRow, BuilderEvent, BuilderGate, BuilderGateDecision, BuilderGrounding, BuilderImportResult,
  BuilderIntake, BuilderRun, BuilderRunSummary, BuilderSourceSet,
} from "@/shared/ai-builder/api";

// Browser calls to the platform's AI builder routes. The platform adds the engine token and the
// organization; nothing here knows about the engine.

const base = "/api/v1/teach/ai-builder";

export const builderApi = {
  runs: () => apiFetch<BuilderRunSummary[]>(`${base}/runs`),
  run: (id: string) => apiFetch<BuilderRun>(`${base}/runs/${id}`),
  gates: (id: string) => apiFetch<BuilderGate[]>(`${base}/runs/${id}/gates`),
  events: (id: string, after: number) => apiFetch<BuilderEvent[]>(`${base}/runs/${id}/events?after=${after}`),
  costs: (id: string) => apiFetch<BuilderCostRow[]>(`${base}/runs/${id}/costs`),
  artifact: (id: string, path: string) => apiFetch<{ text: string }>(`${base}/runs/${id}/artifact?path=${encodeURIComponent(path)}`),
  decide: (id: string, gateId: string, input: BuilderGateDecision) =>
    apiFetch<{ ok: true }>(`${base}/runs/${id}/gates/${gateId}`, { method: "POST", json: input }),
  cancel: (id: string) => apiFetch<{ ok: true }>(`${base}/runs/${id}/cancel`, { method: "POST", json: {} }),
  importRun: (id: string) => apiFetch<BuilderImportResult>(`${base}/runs/${id}/import`, { method: "POST", json: {} }),

  addSources: (input: { title?: string; urls: string[]; inline: { title: string; text: string }[] }) =>
    apiFetch<BuilderSourceSet>(`${base}/sources`, { method: "POST", json: input }),
  uploadFiles: async (files: File[], extra: { urls: string[]; inline: { title: string; text: string }[] }) => {
    const form = new FormData();
    for (const file of files) form.append("files", file, file.name);
    if (extra.urls.length) form.append("urls", JSON.stringify(extra.urls));
    if (extra.inline.length) form.append("inline", JSON.stringify(extra.inline));
    const response = await fetchApiResponse(`${base}/sources`, { method: "POST", body: form });
    return parseApiResponse<BuilderSourceSet>(response);
  },

  startIntake: (input: { topic: string; grounding: BuilderGrounding; sourceSetId?: string }) =>
    apiFetch<BuilderIntake>(`${base}/intake`, { method: "POST", json: input }),
  intake: (id: string) => apiFetch<BuilderIntake>(`${base}/intake/${id}`),
  say: (id: string, text: string) => apiFetch<BuilderIntake>(`${base}/intake/${id}/messages`, { method: "POST", json: { text } }),
  launch: (id: string, input: { budgetUsd: number; approvePlans: boolean; maxRounds: number }) =>
    apiFetch<{ runId: string; sessionId: string }>(`${base}/intake/${id}/launch`, { method: "POST", json: input }),
};
