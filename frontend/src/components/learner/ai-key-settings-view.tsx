import { CheckCircle2, KeyRound, Loader2, RotateCw, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { AiCredentialStatus, AiModelOption } from "@/shared/api/ai";

type Provider = AiCredentialStatus["provider"];

// defaultModel mirrors the server defaults, shown before a key for that provider is saved.
const PROVIDERS: Record<Provider, { name: string; short: string; placeholder: string; howTo: string; defaultModel: string }> = {
  OPENROUTER: { name: "OpenRouter", short: "OpenRouter", placeholder: "sk-or-v1-...", howTo: "Create one at openrouter.ai/keys.", defaultModel: "google/gemini-3.5-flash-lite" },
  GEMINI: { name: "Google Gemini", short: "Gemini", placeholder: "AIza... or AQ....", howTo: "Create one in Google AI Studio.", defaultModel: "gemini-3.5-flash-lite" },
  ANTHROPIC: { name: "Anthropic (Claude)", short: "Anthropic", placeholder: "sk-ant-...", howTo: "Create one at console.anthropic.com under API keys.", defaultModel: "claude-haiku-5-5" },
};

// The "Your AI key" settings card, drawn from props only so it can be tested
// without a browser. The key itself is only ever typed into the box here and
// sent once; the server answers with its last four characters.

export type AiKeyBusy = null | "saving" | "testing" | "deleting" | "model";

export type AiKeySettingsViewProps = {
  status: AiCredentialStatus;
  keyDraft: string;
  modelDraft: string;
  providerDraft?: Provider;
  models?: AiModelOption[];
  modelsLoading?: boolean;
  modelsSource?: "live" | "fallback";
  customModelMode?: boolean;
  onCustomModelModeChange?: (custom: boolean) => void;
  onRefreshModels?: () => void;
  /** True while the learner is pasting a replacement for a saved key. */
  replacing: boolean;
  busy: AiKeyBusy;
  message: string | null;
  error: string | null;
  onKeyChange: (value: string) => void;
  onModelChange: (value: string) => void;
  onProviderChange?: (value: Provider) => void;
  onSave: () => void;
  onTest: () => void;
  onSaveModel: () => void;
  onDelete: () => void;
  onReplace: (replacing: boolean) => void;
};

function groupModels(models: AiModelOption[]): Array<{ group: string; items: AiModelOption[] }> {
  const buckets = new Map<string, AiModelOption[]>();
  for (const model of models) {
    const group = model.group?.trim() || "Models";
    const list = buckets.get(group) ?? [];
    list.push(model);
    buckets.set(group, list);
  }
  return [...buckets.entries()].map(([group, items]) => ({ group, items }));
}

function Notes({ provider }: { provider: Provider }) {
  const name = PROVIDERS[provider].name;
  return (
    <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm leading-6 text-muted-foreground">
      <p>
        <span className="font-medium text-foreground">Cost: </span>
        interviews, written-answer checks and the AI Tutor run on your own {name} account
        {provider === "GEMINI" ? ", and so do read-aloud's cloud voices" : ""}. Guided reading asks the Tutor for you at each stop. A longer
        session may cost a few cents; provider pricing and free tiers apply. In return, the Tutor has no daily limit.
      </p>
      <p className="flex gap-2">
        <ShieldCheck className="mt-1 size-4 shrink-0" aria-hidden />
        <span>
          <span className="font-medium text-foreground">Privacy: </span>
          your key is encrypted before it is saved and is only used for your AI learning activities. It is never shown again, only its last four characters. Your answers and Tutor questions go to {name} and the model you pick, and your mentor can read finished submissions. You can delete the key at any time.
        </span>
      </p>
    </div>
  );
}

export function AiKeySettingsView(props: AiKeySettingsViewProps) {
  const { status, busy } = props;
  const showKeyInput = !status.hasKey || props.replacing;
  const idle = busy === null;
  const provider = props.providerDraft ?? status.provider;
  const providerName = PROVIDERS[provider].short;
  const defaultModel = provider === status.provider ? status.defaultModel : PROVIDERS[provider].defaultModel;
  const models = props.models ?? [];
  const hasCatalog = models.length > 0;
  const isKnownModel = !props.modelDraft || models.some((item) => item.id === props.modelDraft);
  const showCustomInput = !hasCatalog || Boolean(props.customModelMode) || !isKnownModel;
  const groupedModels = hasCatalog ? groupModels(models) : [];

  return (
    <section id="ai-interviews" aria-labelledby="ai-interviews-title" className="scroll-mt-24 space-y-4 rounded-xl border bg-card p-4 sm:p-6">
      <div>
        <h2 id="ai-interviews-title" className="text-lg font-semibold">
          Your AI key
        </h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Practise interviews, get written-answer feedback and ask the AI Tutor with your own provider key.
        </p>
      </div>

      {!status.configured ? (
        <p role="status" className="rounded-lg border px-3 py-2 text-sm">
          Using your own AI key is not set up on this server.
        </p>
      ) : (
        <>
          <Notes provider={provider} />

          {showKeyInput ? (
            <div className="space-y-2">
              <Label htmlFor="ai-provider">AI provider</Label>
              <select
                id="ai-provider"
                value={provider}
                onChange={(event) => props.onProviderChange?.(event.target.value as Provider)}
                disabled={!idle}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="OPENROUTER">OpenRouter</option>
                <option value="GEMINI">Google Gemini</option>
                <option value="ANTHROPIC">Anthropic (Claude)</option>
              </select>
            </div>
          ) : null}

          {status.hasKey ? (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-testid="key-status">
              <KeyRound className="size-4" aria-hidden />
              <span>
                Key saved, ending in <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{status.lastFour}</code>
              </span>
            </p>
          ) : null}

          {showKeyInput ? (
            <div className="space-y-2">
              <Label htmlFor="openrouter-key">{status.hasKey ? `New ${providerName} key` : `${providerName} key`}</Label>
              <Input
                id="openrouter-key"
                type="password"
                value={props.keyDraft}
                onChange={(event) => props.onKeyChange(event.target.value)}
                placeholder={PROVIDERS[provider].placeholder}
                autoComplete="off"
                spellCheck={false}
                maxLength={300}
                data-1p-ignore
                disabled={!idle}
                className="h-10 font-mono text-base"
              />
              <p className="text-xs text-muted-foreground">
                {PROVIDERS[provider].howTo} We verify it before saving.
              </p>
            </div>
          ) : null}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={hasCatalog ? "ai-model-select" : "openrouter-model"}>Model</Label>
              {props.onRefreshModels ? (
                <button
                  type="button"
                  onClick={props.onRefreshModels}
                  disabled={!idle || Boolean(props.modelsLoading)}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  <RotateCw className={props.modelsLoading ? "size-3 animate-spin" : "size-3"} aria-hidden />
                  <span>{props.modelsLoading ? "Loading…" : "Refresh"}</span>
                </button>
              ) : null}
            </div>
            {hasCatalog ? (
              <select
                id="ai-model-select"
                value={showCustomInput ? "__custom__" : props.modelDraft}
                onChange={(event) => {
                  const next = event.target.value;
                  if (next === "__custom__") {
                    props.onCustomModelModeChange?.(true);
                  } else {
                    props.onCustomModelModeChange?.(false);
                    props.onModelChange(next);
                  }
                }}
                disabled={!idle}
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Default ({defaultModel})</option>
                {groupedModels.map((bucket) => (
                  <optgroup key={bucket.group} label={bucket.group}>
                    {bucket.items.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.label}
                        {item.badge ? ` (${item.badge})` : ""} — {item.id}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value="__custom__">Custom model ID…</option>
              </select>
            ) : null}
            {showCustomInput ? (
              <Input
                id="openrouter-model"
                aria-label={hasCatalog ? "Custom model ID" : undefined}
                value={props.modelDraft}
                onChange={(event) => props.onModelChange(event.target.value)}
                placeholder={defaultModel}
                autoComplete="off"
                spellCheck={false}
                maxLength={120}
                disabled={!idle}
                className="h-10 text-base"
              />
            ) : null}
            <p className="text-xs text-muted-foreground">
              Leave empty to use {defaultModel}.{" "}
              {hasCatalog
                ? props.modelsSource === "live"
                  ? `Showing live ${providerName} models, or pick Custom model ID.`
                  : `Showing curated ${providerName} models${provider !== "OPENROUTER" && !status.hasKey ? " (save your key and refresh to load your account's full list)" : ""}.`
                : `Enter a model id supported by ${providerName}.`}
            </p>
          </div>

          {props.message ? (
            <p role="status" className="flex items-center gap-2 text-sm text-ok">
              <CheckCircle2 className="size-4" aria-hidden /> {props.message}
            </p>
          ) : null}
          {props.error ? (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {props.error}
            </p>
          ) : null}

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {showKeyInput ? (
              <Button className="h-10" onClick={props.onSave} disabled={!idle || props.keyDraft.trim().length < 20}>
                {busy === "saving" ? <Loader2 className="animate-spin" aria-hidden /> : null}
                {busy === "saving" ? "Checking key..." : status.hasKey ? "Replace key" : "Save and test key"}
              </Button>
            ) : (
              <>
                <Button className="h-10" variant="outline" onClick={props.onTest} disabled={!idle}>
                  {busy === "testing" ? <Loader2 className="animate-spin" aria-hidden /> : null}
                  {busy === "testing" ? "Testing..." : "Test key"}
                </Button>
                <Button className="h-10" variant="outline" onClick={() => props.onReplace(true)} disabled={!idle}>
                  Replace key
                </Button>
              </>
            )}
            {status.hasKey ? (
              <Button className="h-10" variant="outline" onClick={props.onSaveModel} disabled={!idle || props.modelDraft.trim() === (status.model ?? "")}>
                {busy === "model" ? <Loader2 className="animate-spin" aria-hidden /> : null}
                Save model
              </Button>
            ) : null}
            {props.replacing ? (
              <Button className="h-10" variant="ghost" onClick={() => props.onReplace(false)} disabled={!idle}>
                Cancel
              </Button>
            ) : null}
            {status.hasKey ? (
              <Button className="h-10 text-destructive hover:text-destructive sm:ml-auto" variant="ghost" onClick={props.onDelete} disabled={!idle}>
                <Trash2 aria-hidden /> Delete key
              </Button>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
