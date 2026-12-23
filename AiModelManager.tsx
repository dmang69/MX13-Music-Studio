import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Calculator,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  KeyRound,
  Pause,
  Play,
  RefreshCw,
  Save,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { HuggingFaceDownloads } from './HuggingFaceDownloads';
import { useStudio } from '../context/StudioContext';
import type { HardwareInfo } from '../types';

interface ProviderRecord {
  id: string;
  name: string;
  category: string;
  locality?: string;
  processing_mode: string;
  capabilities: string[];
  configured: boolean;
  has_api_key?: boolean;
  api_key_masked?: string | null;
  masked_key?: string | null;
  base_url?: string;
  default_model?: string;
  enabled: boolean;
  fallback_priority: number;
  last_test_status?: string;
  requires_api_key?: boolean;
  docs_url?: string;
}

interface TestResult {
  provider_id: string;
  reachable: boolean;
  authenticated: boolean;
  latency_ms: number;
  message: string;
  models?: string[];
}

interface HfModelItem {
  repo_id: string;
  pipeline_tag: string;
  downloads: number;
  likes: number;
  license: string;
  tags: string[];
}

interface HfModelFile {
  filename: string;
  size_bytes: number;
  safe_format: boolean;
  recommended: boolean;
  kind: 'weights' | 'config';
}

interface HfModelDetail {
  repo_id: string;
  revision?: string;
  license: string;
  pipeline_tag: string;
  downloads: number;
  likes: number;
  gated?: boolean;
  hub_url?: string;
  total_size_bytes?: number;
  files?: HfModelFile[];
  card_summary: string;
  source?: string;
}

interface HfDownloadRecord {
  id: string;
  repo_id: string;
  filename: string;
  revision?: string;
  license?: string;
  local_path: string;
  status: 'queued' | 'downloading' | 'paused' | 'ready' | 'completed' | 'failed' | 'cancelled';
  verified?: boolean;
  bytes_done: number;
  bytes_total: number;
  percent: number;
  sha256?: string | null;
  error?: string | null;
  file_exists?: boolean;
}

function fmtSize(bytes: number): string {
  if (!bytes || bytes <= 0) return 'size unknown';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 ** 3)).toFixed(2)} GB`;
}

interface CostEstimateResult {
  estimated_credits: number;
  estimated_cad: number;
  breakdown: {
    mode: string;
    provider_id: string;
    base_credits: number;
    batch_count: number;
    duration_factor: number;
    quality_multiplier: number;
    local_zero_credit_mode: boolean;
  };
}

export const AiModelManager: React.FC = () => {
  const { refreshAll, notify } = useStudio();
  const [providers, setProviders] = useState<ProviderRecord[]>([]);
  const [hardware, setHardware] = useState<HardwareInfo | null>(null);
  const [processingMode, setProcessingMode] = useState<string>('hybrid');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Selected provider edit state
  const [selectedId, setSelectedId] = useState<string>('openai');
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [baseUrlInput, setBaseUrlInput] = useState<string>('');
  const [modelInput, setModelInput] = useState<string>('');
  const [enabledInput, setEnabledInput] = useState<boolean>(false);
  const [priorityInput, setPriorityInput] = useState<number>(50);
  const [saving, setSaving] = useState<boolean>(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});

  // Hugging Face Explorer state
  const [hfQuery, setHfQuery] = useState<string>('musicgen');
  const [hfTask, setHfTask] = useState<string>('text-to-audio');
  const [hfSource, setHfSource] = useState<string>('');
  const [hfNotice, setHfNotice] = useState<string>('');
  const [hfModels, setHfModels] = useState<HfModelItem[]>([]);
  const [hfSearching, setHfSearching] = useState<boolean>(false);
  const [hfDetail, setHfDetail] = useState<HfModelDetail | null>(null);
  const [hfInspecting, setHfInspecting] = useState<boolean>(false);
  const [hfDownloads, setHfDownloads] = useState<HfDownloadRecord[]>([]);
  const [downloadingFile, setDownloadingFile] = useState<string | null>(null);
  const [activatingRepo, setActivatingRepo] = useState<boolean>(false);
  const [hfTokenInput, setHfTokenInput] = useState<string>('');
  const [savingHfToken, setSavingHfToken] = useState<boolean>(false);

  // Cost Estimator state
  const [estMode, setEstMode] = useState<string>('song_video');
  const [estBatch, setEstBatch] = useState<number>(1);
  const [estDuration, setEstDuration] = useState<number>(180);
  const [estProvider, setEstProvider] = useState<string>('licensed_music_api');
  const [estQuality, setEstQuality] = useState<string>('studio');
  const [costResult, setCostResult] = useState<CostEstimateResult | null>(null);
  const [estimating, setEstimating] = useState<boolean>(false);

  const hydrateSelected = useCallback((p: ProviderRecord) => {
    setSelectedId(p.id);
    setApiKeyInput('');
    setBaseUrlInput(p.base_url || '');
    setModelInput(p.default_model || '');
    setEnabledInput(Boolean(p.enabled));
    setPriorityInput(p.fallback_priority ?? 50);
  }, []);

  const loadHub = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [provRes, hwRes] = await Promise.all([
        apiRequest<{ providers: ProviderRecord[]; processing_mode?: string }>('/api/v1/ai/providers'),
        apiRequest<HardwareInfo>('/api/v1/system/hardware'),
      ]);
      const list = provRes.providers || [];
      setProviders(list);
      if (provRes.processing_mode) setProcessingMode(provRes.processing_mode);
      setHardware(hwRes);
      const current = list.find((p) => p.id === selectedId) || list[0];
      if (current) hydrateSelected(current);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load AI Model Manager');
    } finally {
      setLoading(false);
    }
  }, [hydrateSelected, selectedId]);

  const loadHfDownloads = useCallback(async () => {
    try {
      const res = await apiRequest<{ downloads: HfDownloadRecord[] }>('/api/v1/ai/huggingface/downloads');
      setHfDownloads(res.downloads || []);
    } catch {
      // ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    void loadHub();
    void loadHfDownloads();
    void handleHfSearch();
  }, [loadHub, loadHfDownloads]);

  // Auto-poll while any Hugging Face download is active
  useEffect(() => {
    const active = hfDownloads.some((d) => d.status === 'queued' || d.status === 'downloading');
    if (!active) return;
    const timer = window.setInterval(() => {
      void loadHfDownloads();
    }, 1800);
    return () => window.clearInterval(timer);
  }, [hfDownloads, loadHfDownloads]);

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        base_url: baseUrlInput.trim(),
        default_model: modelInput.trim(),
        enabled: enabledInput,
        processing_mode: processingMode,
        fallback_priority: Number(priorityInput) || 50,
      };
      if (apiKeyInput.trim()) {
        payload.api_key = apiKeyInput.trim();
      }
      const res = await apiRequest<{ provider: ProviderRecord }>(`/api/v1/ai/providers/${selectedId}/config`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setApiKeyInput('');
      setProviders((prev) => prev.map((p) => (p.id === selectedId ? res.provider : p)));
      await refreshAll();
      notify(`Saved encrypted configuration for ${res.provider.name}`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save provider config', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestProvider = async (pid: string) => {
    setTestingId(pid);
    try {
      const res = await apiRequest<TestResult>(`/api/v1/ai/providers/${pid}/test`, {
        method: 'POST',
      });
      setTestResults((prev) => ({ ...prev, [pid]: res }));
      notify(
        `${pid}: ${res.message} (${res.latency_ms}ms)`,
        res.authenticated ? 'success' : res.reachable ? 'warning' : 'error'
      );
      await loadHub();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Connection test failed', 'error');
    } finally {
      setTestingId(null);
    }
  };

  const handleHfSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setHfSearching(true);
    try {
      const params = new URLSearchParams({ q: hfQuery, task: hfTask, limit: '12' });
      const res = await apiRequest<{ source: string; notice?: string; models: HfModelItem[] }>(
        `/api/v1/ai/huggingface/search?${params.toString()}`
      );
      setHfSource(res.source);
      setHfNotice(res.notice || '');
      setHfModels(res.models || []);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Hugging Face search failed', 'error');
    } finally {
      setHfSearching(false);
    }
  };

  const handleInspectHfModel = async (repoId: string) => {
    setHfInspecting(true);
    try {
      const encodedPath = repoId.split('/').map(encodeURIComponent).join('/');
      const res = await apiRequest<HfModelDetail>(`/api/v1/ai/huggingface/model/${encodedPath}`);
      setHfDetail(res);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not inspect model card', 'error');
    } finally {
      setHfInspecting(false);
    }
  };

  const handleStartHfDownload = async (
    repoId: string,
    filename: string,
    expectedSizeBytes = 0,
    revision?: string,
    licenseName?: string
  ) => {
    setDownloadingFile(`${repoId}/${filename}`);
    try {
      await apiRequest('/api/v1/ai/huggingface/download', {
        method: 'POST',
        body: JSON.stringify({
          repo_id: repoId,
          filename,
          expected_size_bytes: expectedSizeBytes,
          revision: revision || undefined,
          license_name: licenseName || undefined,
        }),
      });
      notify(`Started downloading ${filename} from ${repoId} to local models folder`, 'success');
      await loadHfDownloads();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not start model download', 'error');
    } finally {
      setDownloadingFile(null);
    }
  };

  const handlePauseHfDownload = async (downloadId: string) => {
    try {
      await apiRequest(`/api/v1/ai/huggingface/downloads/${downloadId}/pause`, { method: 'POST' });
      notify('Paused download (progress preserved for resume)', 'info');
      await loadHfDownloads();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not pause download', 'error');
    }
  };

  const handleResumeHfDownload = async (downloadId: string) => {
    try {
      await apiRequest(`/api/v1/ai/huggingface/downloads/${downloadId}/resume`, { method: 'POST' });
      notify('Resuming download from saved byte offset...', 'success');
      await loadHfDownloads();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not resume download', 'error');
    }
  };

  const handleSaveHfTokenInline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hfTokenInput.trim()) return;
    setSavingHfToken(true);
    try {
      await apiRequest('/api/v1/ai/providers/huggingface/config', {
        method: 'POST',
        body: JSON.stringify({ api_key: hfTokenInput.trim(), enabled: true }),
      });
      setHfTokenInput('');
      notify('Saved encrypted Hugging Face token (never shown in logs or UI)', 'success');
      await loadHub();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save Hugging Face token', 'error');
    } finally {
      setSavingHfToken(false);
    }
  };

  const handleActivateHfModel = async (repoId: string) => {
    setActivatingRepo(true);
    try {
      await apiRequest('/api/v1/ai/huggingface/activate', {
        method: 'POST',
        body: JSON.stringify({ repo_id: repoId }),
      });
      notify(`Activated "${repoId}" as your default Hugging Face model`, 'success');
      await loadHub();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not activate model', 'error');
    } finally {
      setActivatingRepo(false);
    }
  };

  const handleDeleteHfDownload = async (downloadId: string) => {
    try {
      await apiRequest(`/api/v1/ai/huggingface/downloads/${downloadId}`, { method: 'DELETE' });
      notify('Removed model download', 'info');
      await loadHfDownloads();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not remove download', 'error');
    }
  };

  const handleEstimateCost = async (e: React.FormEvent) => {
    e.preventDefault();
    setEstimating(true);
    try {
      const res = await apiRequest<CostEstimateResult>('/api/v1/ai/estimate-cost', {
        method: 'POST',
        body: JSON.stringify({
          mode: estMode,
          batch_count: estBatch,
          duration_sec: estDuration,
          provider_id: estProvider,
          quality: estQuality,
        }),
      });
      setCostResult(res);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Cost estimate failed', 'error');
    } finally {
      setEstimating(false);
    }
  };

  const selectedProvider = providers.find((p) => p.id === selectedId) || null;
  const activeTest = selectedProvider ? testResults[selectedProvider.id] : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-purple-400">
            <Cpu className="h-4 w-4" />
            Workspace 24 · AI Model Manager
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">Centralized AI Provider Hub, GPU Monitor &amp; Hugging Face</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Manage Fernet-encrypted API keys across 14+ cloud and local AI providers, test real connectivity, inspect open-model licenses, and estimate job credit costs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={processingMode}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setProcessingMode(e.target.value)}
            className="mx-input text-xs"
            aria-label="Global processing mode"
          >
            <option value="hybrid">Routing: Hybrid (Local + Cloud)</option>
            <option value="local">Routing: Local Only (Offline / Zero Credit)</option>
            <option value="cloud">Routing: Cloud Priority</option>
          </select>
          <button onClick={() => void loadHub()} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-rose-400" /> {errorMsg}
        </div>
      )}

      {/* Real Hardware / GPU / VRAM / FFmpeg Monitor */}
      <div className="mx-panel rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold flex items-center gap-2">
            <Server className="h-4 w-4 text-cyan-400" />
            Real Host Hardware, GPU / VRAM &amp; Local Runtime Monitor
          </h2>
          <span className="font-mono-tech text-[11px] text-cyan-300">
            Recommended Tier: {hardware?.recommended_tier || 'Detecting...'}
          </span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
          <div className="mx-elevated rounded-xl p-3">
            <div className="text-[var(--text-muted)]">CPU / Cores</div>
            <div className="font-semibold mt-0.5 truncate" title={hardware?.cpu}>{hardware?.cpu || '—'}</div>
            <div className="font-mono-tech text-[10px] text-cyan-400">{hardware?.cpu_cores ?? 0} cores · {hardware?.ram_gb ?? 0} GB RAM</div>
          </div>
          <div className="mx-elevated rounded-xl p-3">
            <div className="text-[var(--text-muted)]">GPU / VRAM</div>
            <div className="font-semibold mt-0.5 truncate">
              {hardware?.gpus?.[0]?.name || 'No dedicated GPU detected'}
            </div>
            <div className="font-mono-tech text-[10px] text-purple-400">
              {hardware?.gpus?.[0]?.vram_mb ? `${Math.round(hardware.gpus[0].vram_mb / 1024)} GB VRAM` : 'CPU fallback'}
            </div>
          </div>
          <div className="mx-elevated rounded-xl p-3">
            <div className="text-[var(--text-muted)]">FFmpeg Engine</div>
            <div className={`font-semibold mt-0.5 ${hardware?.ffmpeg_available ? 'text-emerald-400' : 'text-amber-400'}`}>
              {hardware?.ffmpeg_available ? 'Available' : 'Not on PATH'}
            </div>
            <div className="font-mono-tech text-[10px] text-[var(--text-muted)]">{hardware?.os || 'Host OS'}</div>
          </div>
          <div className="mx-elevated rounded-xl p-3">
            <div className="text-[var(--text-muted)]">Local Bridges</div>
            <div className="mt-0.5 space-y-0.5 font-mono-tech text-[10px]">
              <div className={hardware?.ollama_reachable ? 'text-emerald-400' : 'text-[var(--text-muted)]'}>
                Ollama: {hardware?.ollama_reachable ? 'ONLINE' : 'OFFLINE'}
              </div>
              <div className={hardware?.comfyui_reachable ? 'text-emerald-400' : 'text-[var(--text-muted)]'}>
                ComfyUI: {hardware?.comfyui_reachable ? 'ONLINE' : 'OFFLINE'}
              </div>
            </div>
          </div>
          <div className="mx-elevated rounded-xl p-3">
            <div className="text-[var(--text-muted)] flex items-center gap-1">
              <HardDrive className="h-3 w-3" /> Local Storage
            </div>
            <div className="font-mono-tech text-[10px] text-[var(--text-secondary)] mt-1 break-all">
              {hardware?.local_storage_path || 'backend/data/storage'}
            </div>
          </div>
        </div>
      </div>

      {/* Main Provider Grid + Config Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Provider List (14+ Providers) */}
        <div className="lg:col-span-7 mx-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold">AI Providers ({providers.length})</h2>
            <span className="font-mono-tech text-[10px] text-emerald-400 inline-flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5" /> Fernet AES-128 Encrypted Keys
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[540px] overflow-y-auto pr-1">
            {providers.map((p) => {
              const active = selectedId === p.id;
              const masked = p.api_key_masked || p.masked_key;
              return (
                <button
                  key={p.id}
                  onClick={() => hydrateSelected(p)}
                  className={`rounded-xl p-3.5 text-left border cursor-pointer transition space-y-1.5 ${
                    active ? 'bg-cyan-500/15 border-cyan-400 mx-glow-cyan' : 'mx-elevated hover:border-cyan-400/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-xs truncate">{p.name}</span>
                    <span
                      className={`font-mono-tech text-[9px] rounded-full px-2 py-0.5 border ${
                        p.enabled && p.configured
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                          : p.configured
                            ? 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300'
                            : 'bg-[var(--bg-midnight)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                      }`}
                    >
                      {p.enabled && p.configured ? 'ACTIVE' : p.configured ? 'READY' : 'UNCONFIGURED'}
                    </span>
                  </div>
                  <div className="font-mono-tech text-[10px] text-[var(--text-muted)] flex items-center justify-between">
                    <span>{p.locality || p.processing_mode} · P{p.fallback_priority}</span>
                    <span>{masked || (p.requires_api_key ? 'No key' : 'No key req.')}</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(p.capabilities || []).slice(0, 3).map((cap) => (
                      <span key={cap} className="rounded bg-[var(--bg-midnight)] px-1.5 py-0.5 text-[9px] text-[var(--text-secondary)]">
                        {cap}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Provider Configuration & Real Connection Test */}
        <div className="lg:col-span-5 space-y-5">
          {selectedProvider && (
            <form onSubmit={handleSaveProvider} className="mx-panel rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold">{selectedProvider.name}</h2>
                  <div className="font-mono-tech text-[10px] text-cyan-400">
                    ID: {selectedProvider.id} · Last test: {selectedProvider.last_test_status || 'untested'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleTestProvider(selectedProvider.id)}
                  disabled={testingId === selectedProvider.id}
                  className="mx-btn-gold inline-flex items-center gap-1.5 text-xs shrink-0"
                >
                  <Activity className={`h-3.5 w-3.5 ${testingId === selectedProvider.id ? 'animate-spin' : ''}`} />
                  {testingId === selectedProvider.id ? 'Testing...' : 'Test Connection'}
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1 flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                  API Key (Encrypted at Rest via Fernet)
                </label>
                <input
                  type="password"
                  value={apiKeyInput}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setApiKeyInput(e.target.value)}
                  placeholder={
                    selectedProvider.api_key_masked
                      ? `Stored: ${selectedProvider.api_key_masked} (enter new key to replace)`
                      : selectedProvider.requires_api_key
                        ? 'Paste provider API key...'
                        : 'Optional token (not required for local/public endpoints)'
                  }
                  className="mx-input w-full text-xs font-mono-tech"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Endpoint Base URL</label>
                <input
                  value={baseUrlInput}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setBaseUrlInput(e.target.value)}
                  className="mx-input w-full text-xs font-mono-tech"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold mb-1">Default Model</label>
                  <input
                    value={modelInput}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setModelInput(e.target.value)}
                    className="mx-input w-full text-xs font-mono-tech"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Priority</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={priorityInput}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPriorityInput(Number(e.target.value))}
                    className="mx-input w-full text-xs font-mono-tech"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabledInput}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEnabledInput(e.target.checked)}
                  className="accent-cyan-400"
                />
                Enable provider for studio routing &amp; fallback
              </label>

              <button type="submit" disabled={saving} className="mx-btn-primary w-full inline-flex items-center justify-center gap-1.5 text-xs">
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Encrypting & Saving...' : 'Save Encrypted Provider Config'}
              </button>

              {activeTest && (
                <div
                  className={`rounded-xl p-3.5 border text-xs space-y-1 ${
                    activeTest.authenticated
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                      : activeTest.reachable
                        ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                        : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono-tech text-[11px] font-bold">
                    <span className="inline-flex items-center gap-1.5">
                      {activeTest.reachable ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                      {activeTest.authenticated ? 'AUTHENTICATED' : activeTest.reachable ? 'REACHABLE (UNAUTH)' : 'UNREACHABLE'}
                    </span>
                    <span>{activeTest.latency_ms} ms</span>
                  </div>
                  <p>{activeTest.message}</p>
                  {activeTest.models && activeTest.models.length > 0 && (
                    <div className="font-mono-tech text-[10px] opacity-85 pt-1">
                      Models detected: {activeTest.models.slice(0, 5).join(', ')}
                    </div>
                  )}
                </div>
              )}
            </form>
          )}

          {/* Per-Job Cost Estimator */}
          <form onSubmit={handleEstimateCost} className="mx-panel rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-sm font-bold flex items-center gap-2">
              <Calculator className="h-4 w-4 text-amber-400" />
              Per-Job Credit &amp; CAD Cost Estimator
            </h2>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <select
                value={estMode}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setEstMode(e.target.value)}
                className="mx-input text-xs"
              >
                <option value="song_video">Song + Music Video</option>
                <option value="song_only">Song Only</option>
                <option value="video_only">Music Video Only</option>
                <option value="artwork">Cover Artwork</option>
                <option value="voice">Voice Synthesis</option>
                <option value="assistant">AI Assistant</option>
              </select>
              <select
                value={estProvider}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setEstProvider(e.target.value)}
                className="mx-input text-xs"
              >
                <option value="licensed_music_api">Cloud Music API</option>
                <option value="licensed_video_api">Cloud Video API</option>
                <option value="ollama">Local Ollama ($0 cr)</option>
                <option value="comfyui">Local ComfyUI ($0 cr)</option>
              </select>
              <input
                type="number"
                min={1}
                max={10}
                value={estBatch}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEstBatch(Number(e.target.value))}
                className="mx-input text-xs font-mono-tech"
                placeholder="Batch count"
              />
              <input
                type="number"
                min={10}
                max={600}
                value={estDuration}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEstDuration(Number(e.target.value))}
                className="mx-input text-xs font-mono-tech"
                placeholder="Duration sec"
              />
            </div>
            <div className="flex items-center gap-2">
              <select
                value={estQuality}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setEstQuality(e.target.value)}
                className="mx-input text-xs flex-1"
              >
                <option value="studio">Studio Quality (1.0x)</option>
                <option value="master">Master / 4K Quality (1.25x)</option>
              </select>
              <button type="submit" disabled={estimating} className="mx-btn-gold text-xs inline-flex items-center gap-1">
                <Zap className="h-3.5 w-3.5" /> Estimate
              </button>
            </div>
            {costResult && (
              <div className="mx-elevated rounded-xl p-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-semibold">
                    {costResult.breakdown.local_zero_credit_mode ? 'Local Zero-Credit Mode' : 'Estimated Job Cost'}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">
                    Base {costResult.breakdown.base_credits} cr × {costResult.breakdown.batch_count} batch × {costResult.breakdown.quality_multiplier}x
                  </div>
                </div>
                <div className="text-right font-mono-tech">
                  <div className="text-amber-400 font-bold text-sm">{costResult.estimated_credits} credits</div>
                  <div className="text-[10px] text-emerald-400">≈ CAD ${costResult.estimated_cad.toFixed(2)}</div>
                </div>
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Live Hugging Face Hub Model Explorer & License Inspector */}
      <div className="mx-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold">Live Hugging Face Hub Model Explorer &amp; License Inspector</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Search live open-source audio, music, image, and video models directly on Hugging Face Hub and verify license compliance before use.
            </p>
          </div>
          {hfSource && (
            <span className="font-mono-tech text-[10px] rounded-full bg-cyan-500/15 border border-cyan-400/35 px-2.5 py-0.5 text-cyan-300">
              SOURCE: {hfSource}
            </span>
          )}
        </div>

        <HuggingFaceDownloads selectedRepo={hfDetail?.repo_id} />

        <form onSubmit={handleHfSearch} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
            <input
              value={hfQuery}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setHfQuery(e.target.value)}
              placeholder="Search Hugging Face models (e.g. musicgen, stable-audio, flux)..."
              className="mx-input w-full pl-9 text-xs"
            />
          </div>
          <select
            value={hfTask}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setHfTask(e.target.value)}
            className="mx-input text-xs"
          >
            <option value="">All Tasks</option>
            <option value="text-to-audio">text-to-audio</option>
            <option value="text-to-image">text-to-image</option>
            <option value="text-to-video">text-to-video</option>
            <option value="automatic-speech-recognition">speech-recognition</option>
          </select>
          <button type="submit" disabled={hfSearching} className="mx-btn-primary text-xs">
            {hfSearching ? 'Searching Hub...' : 'Search Hugging Face'}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[var(--text-muted)]">Quick picks:</span>
          {[
            { label: 'MusicGen', q: 'musicgen', task: 'text-to-audio' },
            { label: 'ACE-Step Song AI', q: 'ACE-Step', task: '' },
            { label: 'Stable Audio', q: 'stable-audio', task: 'text-to-audio' },
            { label: 'FLUX Cover Art', q: 'FLUX.1-schnell', task: 'text-to-image' },
            { label: 'Whisper Lyrics', q: 'whisper', task: 'automatic-speech-recognition' },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setHfQuery(preset.q);
                setHfTask(preset.task);
                void (async () => {
                  setHfSearching(true);
                  try {
                    const params = new URLSearchParams({ q: preset.q, task: preset.task, limit: '12' });
                    const res = await apiRequest<{ source: string; notice?: string; models: HfModelItem[] }>(
                      `/api/v1/ai/huggingface/search?${params.toString()}`
                    );
                    setHfSource(res.source);
                    setHfNotice(res.notice || '');
                    setHfModels(res.models || []);
                  } finally {
                    setHfSearching(false);
                  }
                })();
              }}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-midnight)] px-2.5 py-0.5 text-[var(--text-secondary)] hover:border-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {hfNotice && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-400/35 px-3 py-2 text-xs text-amber-200">
            {hfNotice}
          </div>
        )}

        {/* Inline Secure Hugging Face Token Input for Gated / Private Models */}
        <form onSubmit={handleSaveHfTokenInline} className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--bg-midnight)] border border-[var(--border-subtle)] p-3 text-xs">
          <KeyRound className="h-4 w-4 text-amber-400 shrink-0" />
          <span className="font-semibold shrink-0">HF Token (gated/private models):</span>
          <input
            type="password"
            value={hfTokenInput}
            onChange={(e) => setHfTokenInput(e.target.value)}
            placeholder={
              providers.find((p) => p.id === 'huggingface')?.has_api_key
                ? 'Token stored securely (encrypted) — paste new token to replace'
                : 'Paste hf_... token (stored encrypted, never displayed after save)'
            }
            className="mx-input flex-1 min-w-[200px] text-xs font-mono-tech"
          />
          <button type="submit" disabled={savingHfToken || !hfTokenInput.trim()} className="mx-btn-gold px-3 py-1.5 text-xs shrink-0">
            {savingHfToken ? 'Saving...' : 'Save Token'}
          </button>
        </form>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {hfModels.map((m) => {
              const repoDls = hfDownloads.filter((d) => d.repo_id === m.repo_id);
              const activeDl = repoDls.find((d) => d.status === 'downloading' || d.status === 'queued');
              const readyDl = repoDls.find((d) => d.status === 'ready' || d.status === 'completed');
              const failedDl = repoDls.find((d) => d.status === 'failed');
              const statusLabel = activeDl
                ? `DOWNLOADING ${activeDl.percent}%`
                : readyDl
                  ? 'READY (LOCAL)'
                  : failedDl
                    ? 'FAILED'
                    : 'NOT DOWNLOADED';
              const statusTone = activeDl
                ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-300'
                : readyDl
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                  : failedDl
                    ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                    : 'bg-[var(--bg-midnight)] border-[var(--border-subtle)] text-[var(--text-muted)]';
              return (
                <button
                  key={m.repo_id}
                  onClick={() => void handleInspectHfModel(m.repo_id)}
                  className="mx-elevated rounded-xl p-3 text-left hover:border-cyan-400/50 cursor-pointer space-y-1.5 transition"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-mono-tech text-xs font-bold text-cyan-300 truncate">{m.repo_id}</div>
                    <span className={`font-mono-tech text-[9px] rounded-full px-2 py-0.5 border shrink-0 ${statusTone}`}>
                      {statusLabel}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">Task: {m.pipeline_tag}</div>
                  <div className="flex items-center justify-between font-mono-tech text-[10px]">
                    <span className="text-amber-300">License: {m.license}</span>
                    <span className="text-[var(--text-muted)]">{m.downloads.toLocaleString()} dl</span>
                  </div>
                </button>
              );
            })}
            {hfModels.length === 0 && (
              <div className="sm:col-span-2 mx-elevated rounded-xl p-6 text-center text-xs text-[var(--text-muted)]">
                Click &ldquo;Search Hugging Face&rdquo; to query live open-source audio &amp; visual models.
              </div>
            )}
          </div>

          <div className="lg:col-span-5 mx-elevated rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4" /> Model Card, Files &amp; Local Download
              </div>
              {hfDetail?.hub_url && (
                <a
                  href={hfDetail.hub_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[10px] text-cyan-400 hover:underline"
                >
                  Open Hub <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            {hfInspecting ? (
              <div className="text-xs text-[var(--text-muted)] py-4">Inspecting Hugging Face repository &amp; file list...</div>
            ) : hfDetail ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-mono-tech font-bold text-cyan-300 break-all">{hfDetail.repo_id}</div>
                  {(() => {
                    const hasLocalReady = hfDownloads.some(
                      (d) => d.repo_id === hfDetail.repo_id && (d.status === 'ready' || d.status === 'completed') && d.file_exists !== false
                    );
                    const hasHfToken = Boolean(providers.find((p) => p.id === 'huggingface')?.has_api_key);
                    const canActivate = hasLocalReady || hasHfToken;
                    return (
                      <button
                        type="button"
                        disabled={activatingRepo || !canActivate}
                        onClick={() => void handleActivateHfModel(hfDetail.repo_id)}
                        className="mx-btn-gold px-2.5 py-1 text-[10px] shrink-0 disabled:opacity-45"
                        title={
                          canActivate
                            ? 'Set as active Hugging Face model in generator'
                            : 'Download and verify model files first (or save an HF token for cloud inference)'
                        }
                      >
                        {activatingRepo ? 'Saving...' : hasLocalReady ? 'Use Ready Model' : hasHfToken ? 'Use via HF API' : 'Download First'}
                      </button>
                    );
                  })()}
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono-tech text-[11px]">
                  <div className="rounded bg-[var(--bg-midnight)] p-2">
                    <div className="text-[var(--text-muted)] text-[10px]">LICENSE</div>
                    <div className="text-amber-300 font-bold truncate">{hfDetail.license}</div>
                  </div>
                  <div className="rounded bg-[var(--bg-midnight)] p-2">
                    <div className="text-[var(--text-muted)] text-[10px]">PIPELINE</div>
                    <div className="text-purple-300 font-bold truncate">{hfDetail.pipeline_tag}</div>
                  </div>
                  <div className="rounded bg-[var(--bg-midnight)] p-2">
                    <div className="text-[var(--text-muted)] text-[10px]">TOTAL SIZE</div>
                    <div className="text-cyan-300 font-bold">{fmtSize(hfDetail.total_size_bytes || 0)}</div>
                  </div>
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">{hfDetail.card_summary}</p>
                {hfDetail.gated && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200 space-y-1">
                    <div>
                      <strong>Gated model:</strong> accept the model license terms on Hugging Face first, then save your HF token above.
                    </div>
                    {hfDetail.hub_url && (
                      <a href={hfDetail.hub_url} target="_blank" rel="noreferrer" className="underline text-amber-300 inline-flex items-center gap-1">
                        Accept Terms on Hugging Face <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                )}

                {/* Downloadable Files List */}
                <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold">
                    <span>Downloadable Model Files ({hfDetail.files?.length ?? 0})</span>
                    <span className="font-mono-tech text-[10px] text-emerald-400">Saved locally</span>
                  </div>
                  <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                    {(hfDetail.files || []).length === 0 ? (
                      <div className="text-[11px] text-[var(--text-muted)] py-2">
                        No weight or config files listed for this repo.
                      </div>
                    ) : (
                      (hfDetail.files || []).map((f) => {
                        const key = `${hfDetail.repo_id}/${f.filename}`;
                        const busy = downloadingFile === key;
                        return (
                          <div
                            key={f.filename}
                            className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-midnight)] border border-[var(--border-subtle)] px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <div className="font-mono-tech text-[11px] text-[var(--text-primary)] truncate" title={f.filename}>
                                {f.filename}
                              </div>
                              <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                                <span>{fmtSize(f.size_bytes)}</span>
                                {f.safe_format && <span className="text-emerald-400">· SAFE FORMAT</span>}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleStartHfDownload(
                                  hfDetail.repo_id,
                                  f.filename,
                                  f.size_bytes,
                                  hfDetail.revision,
                                  hfDetail.license
                                )
                              }
                              className="mx-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-[10px] shrink-0"
                            >
                              <Download className="h-3 w-3" />
                              {busy ? 'Starting...' : 'Download'}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-xs text-[var(--text-muted)] py-4">
                Select any model from the search results to inspect its license, browse model files, and download locally.
              </div>
            )}
          </div>
        </div>

        {/* Active & Downloaded Local Models Queue */}
        <div className="border-t border-[var(--border-subtle)] pt-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold flex items-center gap-1.5">
              <Download className="h-4 w-4 text-cyan-400" />
              Local Downloaded Hugging Face Models ({hfDownloads.length})
            </h3>
            <button type="button" onClick={() => void loadHfDownloads()} className="mx-btn-ghost px-2.5 py-1 text-[11px]">
              Refresh Queue
            </button>
          </div>
          {hfDownloads.length === 0 ? (
            <div className="mx-elevated rounded-xl p-4 text-xs text-[var(--text-muted)]">
              No Hugging Face model files downloaded yet. Search above, click a model card, and click <strong>Download</strong> on any weight or config file.
            </div>
          ) : (
            <div className="space-y-2">
              {hfDownloads.map((dl) => (
                <div key={dl.id} className="mx-elevated rounded-xl p-3 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono-tech font-bold text-cyan-300">{dl.repo_id}</span>
                      <span className="text-[var(--text-muted)]"> / </span>
                      <span className="font-mono-tech">{dl.filename}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`font-mono-tech text-[10px] rounded-full px-2 py-0.5 uppercase border ${
                          dl.status === 'ready' || dl.status === 'completed'
                            ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                            : dl.status === 'failed'
                              ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                              : dl.status === 'paused'
                                ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                                : 'bg-cyan-500/15 border-cyan-400/40 text-cyan-300'
                        }`}
                      >
                        {dl.status} {dl.status === 'downloading' || dl.status === 'paused' ? `${dl.percent}%` : ''}
                      </span>
                      {(dl.status === 'downloading' || dl.status === 'queued') && (
                        <button
                          type="button"
                          onClick={() => void handlePauseHfDownload(dl.id)}
                          className="mx-btn-ghost p-1 text-amber-300"
                          title="Pause download"
                        >
                          <Pause className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {(dl.status === 'paused' || dl.status === 'failed' || dl.status === 'cancelled') && (
                        <button
                          type="button"
                          onClick={() => void handleResumeHfDownload(dl.id)}
                          className="mx-btn-ghost px-2 py-1 text-[10px] text-cyan-300 inline-flex items-center gap-1"
                          title="Resume or retry download"
                        >
                          <Play className="h-3 w-3" /> {dl.status === 'paused' ? 'Resume' : 'Retry'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteHfDownload(dl.id)}
                        className="mx-btn-ghost p-1 text-rose-300 hover:text-rose-200"
                        title="Cancel or delete downloaded file"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {(dl.status === 'downloading' || dl.status === 'queued' || dl.status === 'paused') && (
                    <div className="h-1.5 w-full rounded-full bg-[var(--bg-midnight)] overflow-hidden">
                      <div className="h-full bg-cyan-400 transition-all" style={{ width: `${Math.max(5, dl.percent)}%` }} />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono-tech text-[10px] text-[var(--text-muted)]">
                    <span>
                      {fmtSize(dl.bytes_done)}
                      {dl.bytes_total ? ` / ${fmtSize(dl.bytes_total)}` : ''}
                      {dl.revision ? ` · rev ${dl.revision.slice(0, 8)}` : ''}
                      {dl.sha256 ? ` · SHA256 ${dl.sha256.slice(0, 14)}…` : ''}
                    </span>
                    <span className="truncate max-w-[360px]" title={dl.local_path}>{dl.local_path}</span>
                  </div>
                  {dl.error && <div className="text-[11px] text-rose-300">{dl.error}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
