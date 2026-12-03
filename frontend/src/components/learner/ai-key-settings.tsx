"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api-client";
import { friendlyError } from "@buildment/learning-ui/blocks/ai-interview/interview-model";
import type { AiCredentialStatus, AiModelCatalog, AiModelOption } from "@/shared/api/ai";
import { AiKeySettingsView, type AiKeyBusy } from "./ai-key-settings-view";

const PATH = "/api/v1/learner/ai-credential";
const PROVIDER_NAMES: Record<AiCredentialStatus["provider"], string> = { OPENROUTER: "OpenRouter", GEMINI: "Gemini", ANTHROPIC: "Anthropic" };

export function AiKeySettings({ initial }: { initial: AiCredentialStatus }) {
  const [status, setStatus] = useState(initial);
  const [keyDraft, setKeyDraft] = useState("");
  const [modelDraft, setModelDraft] = useState(initial.model ?? "");
  const [providerDraft, setProviderDraft] = useState<AiCredentialStatus["provider"]>(initial.provider);
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState<AiKeyBusy>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [models, setModels] = useState<AiModelOption[]>([]);
  const [modelsSource, setModelsSource] = useState<"live" | "fallback">("fallback");
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [customModelMode, setCustomModelMode] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const activeProvider = !status.hasKey || replacing ? providerDraft : status.provider;
  const catalogKey = `${activeProvider}:${status.hasKey ? status.lastFour ?? "" : "none"}:${refreshTick}`;
  const modelsLoading = status.configured && loadedKey !== catalogKey;

  useEffect(() => {
    if (!status.configured) return;
    let cancelled = false;
    apiFetch<AiModelCatalog>(`${PATH}/models?provider=${encodeURIComponent(activeProvider)}`)
      .then((catalog) => {
        if (cancelled) return;
        setModels(catalog.models);
        setModelsSource(catalog.source);
      })
      .catch(() => {
        if (cancelled) return;
        setModels([]);
      })
      .finally(() => {
        if (!cancelled) setLoadedKey(catalogKey);
      });
    return () => {
      cancelled = true;
    };
  }, [status.configured, activeProvider, catalogKey]);

  async function run(kind: Exclude<AiKeyBusy, null>, work: () => Promise<string>) {
    setBusy(kind);
    setMessage(null);
    setError(null);
    try {
      setMessage(await work());
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    run("saving", async () => {
      const next = await apiFetch<AiCredentialStatus>(PATH, { method: "PUT", json: { provider: providerDraft, apiKey: keyDraft.trim(), model: modelDraft.trim() || null } });
      // The key leaves this component the moment the provider accepts it.
      setKeyDraft("");
      setReplacing(false);
      setStatus(next);
      setProviderDraft(next.provider);
      return "Key checked and saved.";
    });

  const test = () =>
    run("testing", async () => {
      setStatus(await apiFetch<AiCredentialStatus>(`${PATH}/test`, { method: "POST" }));
      return `${PROVIDER_NAMES[status.provider]} accepted your key.`;
    });

  const saveModel = () =>
    run("model", async () => {
      const next = await apiFetch<AiCredentialStatus>(PATH, { method: "PATCH", json: { model: modelDraft.trim() || null } });
      setStatus(next);
      setModelDraft(next.model ?? "");
      return "Model saved.";
    });

  const remove = () => {
    if (!window.confirm("Delete your saved key? Your interviews stay, but you will need a key to start a new one.")) return;
    return run("deleting", async () => {
      await apiFetch<void>(PATH, { method: "DELETE" });
      setStatus({ ...status, hasKey: false, lastFour: null, model: null, updatedAt: null, lastUsedAt: null });
      setModelDraft("");
      setKeyDraft("");
      setReplacing(false);
      return "Key deleted.";
    });
  };

  return (
    <AiKeySettingsView
      status={status}
      keyDraft={keyDraft}
      modelDraft={modelDraft}
      providerDraft={providerDraft}
      models={models}
      modelsLoading={modelsLoading}
      modelsSource={modelsSource}
      customModelMode={customModelMode}
      onCustomModelModeChange={setCustomModelMode}
      onRefreshModels={() => setRefreshTick((tick) => tick + 1)}
      replacing={replacing}
      busy={busy}
      message={message}
      error={error}
      onKeyChange={setKeyDraft}
      onModelChange={setModelDraft}
      onProviderChange={(next) => {
        setProviderDraft(next);
        setModelDraft("");
        setCustomModelMode(false);
      }}
      onSave={save}
      onTest={test}
      onSaveModel={saveModel}
      onDelete={remove}
      onReplace={(value) => {
        setReplacing(value);
        if (!value) setKeyDraft("");
      }}
    />
  );
}
