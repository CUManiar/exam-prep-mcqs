"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ModalShell } from "../ModalShell";
import {
  RevisionProviderConfig,
  PROVIDER_INFO,
  clearRevisionConfig,
  getProviderVault,
  removeProviderKey,
  saveProviderKey,
  saveRevisionConfig,
  validateApiKey,
} from "../../lib/revisionAi";
import { RevisionProvider } from "../../lib/types";

interface RevisionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentConfig: RevisionProviderConfig | null;
  onSave: (config: RevisionProviderConfig) => void;
  onClear: () => void;
}

const ALL_PROVIDERS: RevisionProvider[] = [
  "gemini",
  "groq",
  "openai",
  "anthropic",
  "custom",
];

const CUSTOM_META_KEY = "upsc_revision_custom_meta";

function loadCustomMeta(): {
  customName: string;
  customEndpoint: string;
  model: string;
} {
  if (typeof window === "undefined") {
    return { customName: "", customEndpoint: "", model: "" };
  }
  try {
    const raw = localStorage.getItem(CUSTOM_META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        customName: parsed?.customName || "",
        customEndpoint: parsed?.customEndpoint || "",
        model: parsed?.model || "",
      };
    }
  } catch {}
  return { customName: "", customEndpoint: "", model: "" };
}

function saveCustomMeta(meta: {
  customName: string;
  customEndpoint: string;
  model: string;
}) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CUSTOM_META_KEY, JSON.stringify(meta));
  } catch {}
}

export function RevisionSettingsModal({
  isOpen,
  onClose,
  currentConfig,
  onSave,
  onClear,
}: RevisionSettingsModalProps) {
  const [provider, setProvider] = useState<RevisionProvider>(
    currentConfig?.provider || "gemini",
  );
  const [apiKey, setApiKey] = useState(currentConfig?.apiKey || "");
  const [customName, setCustomName] = useState(currentConfig?.customName || "");
  const [customEndpoint, setCustomEndpoint] = useState(
    currentConfig?.customEndpoint || "",
  );
  const [customModel, setCustomModel] = useState(currentConfig?.model || "");
  const [showKey, setShowKey] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [vault, setVault] = useState<Record<string, string>>({});
  const [testResult, setTestResult] = useState<{
    valid: boolean;
    error?: string;
    model?: string;
  } | null>(null);

  const info = PROVIDER_INFO[provider];

  // Keep state in sync whenever modal opens or currentConfig changes
  useEffect(() => {
    if (isOpen) {
      const storedVault = getProviderVault();
      setVault(storedVault);

      const activeProvider = currentConfig?.provider || "gemini";
      setProvider(activeProvider);

      const key = currentConfig?.apiKey || storedVault[activeProvider] || "";
      setApiKey(key);
      const savedMeta = loadCustomMeta();
      setCustomName(currentConfig?.customName || savedMeta.customName || "");
      setCustomEndpoint(
        currentConfig?.customEndpoint || savedMeta.customEndpoint || "",
      );
      setCustomModel(currentConfig?.model || savedMeta.model || "");
      setShowKey(false);
      setTestResult(null);
    }
  }, [isOpen, currentConfig]);

  const handleProviderChange = (newProvider: RevisionProvider) => {
    setProvider(newProvider);
    setTestResult(null);
    setShowKey(false);

    // Auto-fill from active config if matching, or from vault
    const savedKey =
      (currentConfig?.provider === newProvider ? currentConfig.apiKey : "") ||
      vault[newProvider] ||
      "";

    if (savedKey) {
      setApiKey(savedKey);
      const meta = loadCustomMeta();
      // If this provider already has a saved key, instantly activate it!
      const newCfg: RevisionProviderConfig = {
        provider: newProvider,
        apiKey: savedKey,
        ...(newProvider === "custom"
          ? {
              customName: customName.trim() || meta.customName || "Custom",
              customEndpoint:
                customEndpoint.trim() || meta.customEndpoint || undefined,
              model: customModel.trim() || meta.model || undefined,
            }
          : {}),
      };
      saveRevisionConfig(newCfg);
      setVault((prev) => ({ ...prev, [newProvider]: savedKey }));
      onSave(newCfg);
    } else {
      setApiKey("");
    }
  };

  const handleTest = async () => {
    if (!apiKey.trim()) {
      setTestResult({ valid: false, error: "Please enter an API key first." });
      return;
    }
    setIsTesting(true);
    setTestResult(null);
    const res = await validateApiKey(
      provider,
      apiKey,
      provider === "custom"
        ? { customEndpoint, model: customModel, customName }
        : undefined,
    );
    setIsTesting(false);
    setTestResult(res);
  };

  const handleSave = () => {
    if (!apiKey.trim()) {
      setTestResult({ valid: false, error: "API key cannot be blank." });
      return;
    }
    if (provider === "custom") {
      saveCustomMeta({
        customName: customName.trim(),
        customEndpoint: customEndpoint.trim(),
        model: customModel.trim(),
      });
    }
    const newCfg: RevisionProviderConfig = {
      provider,
      apiKey: apiKey.trim(),
      ...(provider === "custom"
        ? {
            customName: customName.trim() || "Custom",
            customEndpoint: customEndpoint.trim() || undefined,
            model: customModel.trim() || undefined,
          }
        : {}),
    };
    saveRevisionConfig(newCfg);
    setVault((prev) => ({ ...prev, [provider]: apiKey.trim() }));
    onSave(newCfg);
    onClose();
  };

  const handleRemove = () => {
    clearRevisionConfig(provider);
    removeProviderKey(provider);
    setVault((prev) => {
      const next = { ...prev };
      delete next[provider];
      return next;
    });
    setApiKey("");
    setTestResult(null);
    if (currentConfig?.provider === provider) {
      onClear();
    }
  };

  const activeProviderInfo = currentConfig?.provider
    ? PROVIDER_INFO[currentConfig.provider]
    : null;

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="revision-settings-title"
      className="max-w-lg w-full"
    >
      <div className="p-5 sm:p-6 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-slate-200 dark:border-slate-800">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="revision-settings-title"
                className="text-base sm:text-lg font-bold text-slate-900 dark:text-white"
              >
                AI Provider Settings
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {currentConfig?.apiKey
                  ? `In Use: ${activeProviderInfo?.label || currentConfig.provider} • Custom API key active`
                  : "Free AI is active out-of-the-box • Custom API key is optional"}
              </p>
            </div>
          </div>
        </div>

        {/* Current Active Provider Details Card */}
        {currentConfig?.apiKey && (
          <div className="mt-3.5 p-3 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs flex items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <div className="truncate">
                <div className="font-semibold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                  <span>Currently Active:</span>
                  <span className="font-bold underline decoration-emerald-400">
                    {currentConfig.provider === "custom"
                      ? currentConfig.customName || "Custom / General"
                      : activeProviderInfo?.label || currentConfig.provider}
                  </span>
                </div>
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono mt-0.5 truncate">
                  Key: {currentConfig.apiKey.slice(0, 6)}••••••••
                  {currentConfig.apiKey.slice(-4)}
                </div>
              </div>
            </div>
            <span className="text-[10px] uppercase font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/60 px-2 py-0.5 rounded-full shrink-0">
              Active in Chat
            </span>
          </div>
        )}

        {/* Quick Setup Guide */}
        <div className="my-3.5 p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-800/60 space-y-2.5 text-xs text-slate-700 dark:text-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="font-bold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              Optional: Dedicated free key in 30 seconds
            </span>
            <a
              href={info?.keyGetUrl || "https://aistudio.google.com/app/apikey"}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs transition-colors shadow-2xs shrink-0"
            >
              <span>Get Free Key from {info?.keyGetLabel || "Provider"}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <ol className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1 list-decimal list-inside leading-relaxed">
            <li>Click the button above and log in with your account.</li>
            <li>
              Click <strong>&quot;Create API Key&quot;</strong> (most providers
              offer free tiers).
            </li>
            <li>
              Paste your key below and click{" "}
              <strong>&quot;Save &amp; Activate&quot;</strong>.
            </li>
          </ol>
        </div>

        {/* Provider Switcher — 4 Providers */}
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Choose Provider
            </label>
            <div className="grid grid-cols-2 gap-2">
              {ALL_PROVIDERS.map((p) => {
                const pInfo = PROVIDER_INFO[p];
                const isActiveInUse =
                  currentConfig?.provider === p && !!currentConfig?.apiKey;
                const hasSavedKey = !!vault[p];

                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => handleProviderChange(p)}
                    className={`relative p-3 rounded-lg border text-left transition-all ${
                      provider === p
                        ? "border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 text-indigo-950 dark:text-indigo-200 ring-2 ring-indigo-500/20"
                        : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1 mb-1">
                      <div className="flex items-center gap-1.5 font-bold text-xs">
                        <span className="text-indigo-600 dark:text-indigo-400">
                          {pInfo?.icon}
                        </span>
                        {pInfo?.label}
                      </div>
                      {isActiveInUse ? (
                        <span className="flex items-center gap-1 text-[9px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-950/80 px-1.5 py-0.5 rounded-full border border-emerald-300 dark:border-emerald-700">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          IN USE
                        </span>
                      ) : hasSavedKey ? (
                        <span className="text-[9px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-100 dark:bg-indigo-950/60 px-1.5 py-0.5 rounded-full">
                          CLICK TO USE
                        </span>
                      ) : null}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                      {pInfo?.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Provider Fields (when Custom / General is selected) */}
          {provider === "custom" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                  Provider Name
                </label>
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => {
                    setCustomName(e.target.value);
                    saveCustomMeta({
                      customName: e.target.value,
                      customEndpoint,
                      model: customModel,
                    });
                  }}
                  placeholder="e.g. OpenRouter, DeepSeek"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                  Model ID (optional)
                </label>
                <input
                  type="text"
                  value={customModel}
                  onChange={(e) => {
                    setCustomModel(e.target.value);
                    saveCustomMeta({
                      customName,
                      customEndpoint,
                      model: e.target.value,
                    });
                  }}
                  placeholder="e.g. anthropic/claude-3.5-sonnet"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1">
                  API Base URL (OpenAI-compatible)
                </label>
                <input
                  type="url"
                  value={customEndpoint}
                  onChange={(e) => {
                    setCustomEndpoint(e.target.value);
                    saveCustomMeta({
                      customName,
                      customEndpoint: e.target.value,
                      model: customModel,
                    });
                  }}
                  placeholder="https://openrouter.ai/api/v1"
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          )}

          {/* API Key Input */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <span>{info?.label || "Provider"} API Key</span>
                {provider === currentConfig?.provider &&
                  currentConfig?.apiKey && (
                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 normal-case bg-emerald-50 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded">
                      (Currently Active)
                    </span>
                  )}
                {provider !== currentConfig?.provider && vault[provider] && (
                  <span className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400 normal-case bg-indigo-50 dark:bg-indigo-950/60 px-1.5 py-0.5 rounded">
                    (Saved for switch)
                  </span>
                )}
              </label>
            </div>

            <div className="relative">
              <input
                type={showKey ? "text" : "password"}
                value={apiKey}
                onChange={(e) => {
                  const val = e.target.value;
                  setApiKey(val);
                  setTestResult(null);
                  if (val.trim()) {
                    saveProviderKey(provider, val.trim());
                    setVault((prev) => ({ ...prev, [provider]: val.trim() }));
                  }
                }}
                placeholder={info?.keyPlaceholder || "Paste your API key here"}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono pr-16 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs px-1.5"
                title={showKey ? "Hide key" : "Show key"}
              >
                {showKey ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            </div>

            <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <Lock className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                Keys are saved strictly in your local browser storage and never
                sent elsewhere.
              </span>
            </div>
          </div>

          {/* Validation Feedback */}
          {testResult && (
            <div
              className={`p-3 rounded-lg text-xs font-medium flex items-start gap-2 ${
                testResult.valid
                  ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800"
                  : "bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800"
              }`}
            >
              {testResult.valid ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">
                      Key validated successfully!
                    </span>{" "}
                    Connected to {info?.label}{" "}
                    {testResult.model ? `(${testResult.model})` : ""} and ready
                    for UPSC revision.
                  </div>
                </>
              ) : (
                <>
                  <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">Validation failed:</span>{" "}
                    {testResult.error}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
            <div>
              {(currentConfig?.provider === provider &&
                currentConfig?.apiKey) ||
              vault[provider] ? (
                <button
                  type="button"
                  onClick={handleRemove}
                  className="flex items-center gap-1.5 text-xs text-rose-600 hover:text-rose-700 dark:hover:text-rose-400 font-semibold px-2 py-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                  title="Remove this key"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove Key</span>
                </button>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTest}
                disabled={isTesting || !apiKey.trim()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/60 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-50 transition-colors"
              >
                {isTesting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{isTesting ? "Validating..." : "Test Connection"}</span>
              </button>

              <button
                type="button"
                onClick={handleSave}
                disabled={!apiKey.trim()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 transition-colors shadow-xs"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Save &amp; Activate</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
