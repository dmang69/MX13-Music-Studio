import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Download,
  Film,
  FolderKanban,
  GitBranch,
  Music,
  Play,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  User,
  XCircle,
} from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../api/client';
import { audioEngine } from '../audio/engine';
import { useStudio } from '../context/StudioContext';

interface ProjectItem {
  id: string;
  title: string;
  genre: string;
  bpm: number;
  musical_key: string;
}

interface ProposedAction {
  action_id: string;
  action_type: string;
  summary: string;
  requires_confirmation: boolean;
  warning: string;
  target?: string;
}

interface ComparisonReply {
  provider_id: string;
  provider_used: string;
  reply: string;
  status: string;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  role: string;
  providerUsed?: string;
  comparisons?: ComparisonReply[];
  proposedAction?: ProposedAction | null;
  executedAction?: { action_id: string; action_type: string; status: string; summary: string } | null;
  timestamp: string;
}

interface PipelineStage {
  agent_id: string;
  name: string;
  phase: number;
  depends_on: string[];
  status: 'pending' | 'completed' | 'failed';
  attempts: number;
  deliverable?: Record<string, unknown> | null;
  notes: string;
  updated_at?: string | null;
}

interface PipelineMessage {
  timestamp: string;
  from: string;
  to: string;
  summary: string;
}

interface PipelineRun {
  id: string;
  title: string;
  status: 'awaiting_gate_1' | 'awaiting_gate_2' | 'awaiting_gate_3' | 'completed' | 'failed';
  current_stage: string;
  track_id?: string | null;
  video_project_id?: string | null;
  release_id?: string | null;
  brief: Record<string, unknown>;
  stages: PipelineStage[];
  messages: PipelineMessage[];
  approvals: Record<string, { approved: boolean; approved_at?: string | null; notes?: string }>;
  artifacts: Record<string, unknown>;
  created_at?: string;
}

const ASSISTANT_ROLES = [
  { id: 'Executive Producer / Orchestrator', label: '01 · Executive Producer / Orchestrator' },
  { id: 'Songwriter / Composer', label: '02 · Songwriter / Composer' },
  { id: 'Lyric Writer & Editor', label: '03 · Lyric Writer & Editor' },
  { id: 'Style & Arrangement Designer', label: '04 · Style & Arrangement Designer' },
  { id: 'Vocal Director', label: '05 · Vocal Director' },
  { id: 'Music Generation Producer', label: '06 · Music Generation Producer' },
  { id: 'Recording & Performance Coach', label: '07 · Recording & Performance Coach' },
  { id: 'Sound Effects & Foley Designer', label: '08 · Sound Effects & Foley Designer' },
  { id: 'Audio Engineer / Mixing Agent', label: '09 · Audio Engineer / Mixing Agent' },
  { id: 'Mastering Agent', label: '10 · Mastering Agent' },
  { id: 'Visual Style & Illustration Agent', label: '11 · Visual Style & Illustration Agent' },
  { id: 'Music Video Director', label: '12 · Music Video Director' },
  { id: 'Video & Animation Agent', label: '13 · Video & Animation Agent' },
  { id: 'Video Editor', label: '14 · Video Editor' },
  { id: 'Quality Control Agent', label: '15 · Quality Control Agent' },
  { id: 'Rights & Licensing Agent', label: '16 · Rights & Licensing Agent' },
  { id: 'Release & Distribution Agent', label: '17 · Release & Distribution Agent' },
  { id: 'Marketing & Artist Manager', label: '18 · Marketing & Artist Manager' },
];

const QUICK_COMMANDS = [
  'Plan a complete single + music video production schedule',
  'Make the chorus more emotional and anthemic',
  'Prepare this release for distribution validation',
  'Analyze the vocal mix and -14 LUFS mastering target',
  'Draft a promotional rollout campaign',
  'Submit release to Spotify',
];

const COMPARE_CANDIDATES = ['openai', 'anthropic', 'gemini', 'ollama'];

export const AiAssistantWorkspace: React.FC = () => {
  const { artists, tracks, providers, notify, setActiveWorkspace, setActiveTrack, refreshAll } = useStudio();
  const [activeTab, setActiveTab] = useState<'pipeline' | 'chat'>('pipeline');

  // --- Chat state ---
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [selectedRole, setSelectedRole] = useState<string>('Executive Producer / Orchestrator');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [selectedProviderId, setSelectedProviderId] = useState<string>('');
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [input, setInput] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);
  const [pendingAction, setPendingAction] = useState<ProposedAction | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      role: 'Executive Producer / Orchestrator',
      providerUsed: 'LOCAL_STUDIO_ADVISOR',
      text: 'Welcome to the MX13 18-Agent AI Studio. Use the Production Pipeline tab to run a full gated song+video production across all 18 specialist agents, or chat directly with any specialist role here. Sensitive actions always require explicit confirmation.',
      timestamp: new Date().toLocaleTimeString(),
    },
  ]);

  // --- 18-Agent Pipeline state ---
  const [pipelines, setPipelines] = useState<PipelineRun[]>([]);
  const [activeRun, setActiveRun] = useState<PipelineRun | null>(null);
  const [startingPipeline, setStartingPipeline] = useState(false);
  const [approvingGate, setApprovingGate] = useState(false);

  // Brief form
  const [briefTitle, setBriefTitle] = useState('Midnight on 13th Street');
  const [briefPrompt, setBriefPrompt] = useState('Gritty outlaw country-rock single about driving home through the rain with an anthemic chorus.');
  const [briefStyle, setBriefStyle] = useState('outlaw country rock, warm tube amp overdrive, live room snare, raspy vocal');
  const [briefGenre, setBriefGenre] = useState('Alternative Rock');
  const [briefBpm, setBriefBpm] = useState(118);
  const [briefKey, setBriefKey] = useState('D Minor');
  const [briefTimeSig, setBriefTimeSig] = useState('4/4');
  const [briefArtistId, setBriefArtistId] = useState('');
  const [briefLyrics, setBriefLyrics] = useState('');

  // Gate 1 inline edits before approval
  const [gateLyricsEdit, setGateLyricsEdit] = useState('');
  const [gateStyleEdit, setGateStyleEdit] = useState('');
  const [gateNotes, setGateNotes] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [projRes, pipeRes] = await Promise.all([
        apiRequest<{ projects: ProjectItem[] }>('/api/v1/studio/projects').catch(() => ({ projects: [] })),
        apiRequest<{ pipelines: PipelineRun[] }>('/api/v1/ai/pipelines').catch(() => ({ pipelines: [] })),
      ]);
      setProjects(projRes.projects || []);
      const list = pipeRes.pipelines || [];
      setPipelines(list);
      if (list.length > 0 && !activeRun) {
        setActiveRun(list[0]);
        setGateLyricsEdit(String(list[0].brief?.lyrics || ''));
        setGateStyleEdit(String(list[0].brief?.style_prompt || ''));
      }
    } catch {
      // ignore
    }
  }, [activeRun]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!briefArtistId && artists.length > 0) {
      setBriefArtistId(artists[0].id);
    }
  }, [artists, briefArtistId]);

  const selectRun = (run: PipelineRun) => {
    setActiveRun(run);
    setGateLyricsEdit(String(run.brief?.lyrics || ''));
    setGateStyleEdit(String(run.brief?.style_prompt || ''));
    setGateNotes('');
  };

  const handleStartPipeline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!briefTitle.trim()) {
      notify('Enter a song title for the Creator Brief.', 'warning');
      return;
    }
    setStartingPipeline(true);
    try {
      const res = await apiRequest<{ pipeline: PipelineRun }>('/api/v1/ai/pipelines', {
        method: 'POST',
        body: JSON.stringify({
          title: briefTitle.trim(),
          prompt: briefPrompt.trim(),
          style_prompt: briefStyle.trim(),
          lyrics: briefLyrics.trim(),
          artist_id: briefArtistId || null,
          genre: briefGenre,
          bpm: briefBpm,
          musical_key: briefKey,
          time_signature: briefTimeSig,
        }),
      });
      const run = res.pipeline;
      setPipelines((prev) => [run, ...prev.filter((p) => p.id !== run.id)]);
      selectRun(run);
      await refreshAll();
      notify('Phase 1 complete across 6 pre-production agents! Review & approve Gate 1.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to start pipeline', 'error');
    } finally {
      setStartingPipeline(false);
    }
  };

  const handleApproveGate = async (gate: 'gate_1_lyrics_arrangement' | 'gate_2_final_audio' | 'gate_3_creator_release') => {
    if (!activeRun) return;
    setApprovingGate(true);
    try {
      const body: Record<string, unknown> = { gate, notes: gateNotes.trim() };
      if (gate === 'gate_1_lyrics_arrangement') {
        if (gateLyricsEdit.trim()) body.updated_lyrics = gateLyricsEdit;
        if (gateStyleEdit.trim()) body.updated_style_prompt = gateStyleEdit;
      }
      const res = await apiRequest<{ pipeline: PipelineRun }>(`/api/v1/ai/pipelines/${activeRun.id}/approve`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      const updated = res.pipeline;
      setPipelines((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      selectRun(updated);
      await refreshAll();
      if (gate === 'gate_1_lyrics_arrangement') {
        notify('Phase 2 complete: WAV, 6 stems, SFX & FFmpeg master verified! Review Gate 2.', 'success');
      } else if (gate === 'gate_2_final_audio') {
        notify('Phase 3 complete: Storyboard, MP4 render, independent QC, Rights & Release draft ready for Gate 3.', 'success');
      } else {
        notify('Gate 3 approved! Release bundle validated & ready for local ZIP download.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Gate approval failed', 'error');
    } finally {
      setApprovingGate(false);
    }
  };

  const sendMessage = async (textOverride?: string, confirmedActionId?: string) => {
    const content = (textOverride ?? input).trim();
    if (!content && !confirmedActionId) return;

    if (!confirmedActionId) {
      setMessages((prev) => [
        ...prev,
        {
          id: `u-${Date.now()}`,
          sender: 'user',
          text: content,
          role: selectedRole,
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
      setInput('');
    }

    setSending(true);
    try {
      const res = await apiRequest<{
        reply: string;
        provider_used: string;
        comparisons?: ComparisonReply[];
        proposed_action?: ProposedAction | null;
        executed_action?: { action_id: string; action_type: string; status: string; summary: string } | null;
      }>('/api/v1/ai/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: content || `Confirm action ${confirmedActionId}`,
          role: selectedRole,
          project_id: selectedProjectId || null,
          provider_id: selectedProviderId || null,
          compare_providers: compareMode ? COMPARE_CANDIDATES : null,
          confirmed_action_id: confirmedActionId || null,
        }),
      });

      if (res.proposed_action) {
        setPendingAction(res.proposed_action);
      } else if (confirmedActionId) {
        setPendingAction(null);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          sender: 'assistant',
          text: res.reply,
          role: selectedRole,
          providerUsed: res.provider_used,
          comparisons: res.comparisons,
          proposedAction: res.proposed_action,
          executedAction: res.executed_action,
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Assistant request failed';
      notify(msg, 'error');
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          sender: 'assistant',
          text: `Error: ${msg}`,
          role: selectedRole,
          providerUsed: 'ERROR',
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage();
  };

  const cancelPendingAction = () => {
    if (!pendingAction) return;
    setMessages((prev) => [
      ...prev,
      {
        id: `cancel-${Date.now()}`,
        sender: 'assistant',
        role: selectedRole,
        providerUsed: 'CONFIRMATION_GATE',
        text: `Cancelled proposed sensitive action "${pendingAction.summary}". No changes were made.`,
        timestamp: new Date().toLocaleTimeString(),
      },
    ]);
    setPendingAction(null);
    notify('Sensitive action cancelled by user', 'info');
  };

  const llmProviders = providers.filter((p) =>
    ['openai', 'anthropic', 'gemini', 'xai', 'mistral', 'deepseek', 'kimi', 'ollama', 'local_models'].includes(p.id)
  );

  const playPipelineTrack = () => {
    if (!activeRun?.track_id) return;
    const found = tracks.find((t) => t.id === activeRun.track_id);
    if (found) {
      setActiveTrack(found);
      audioEngine.loadTrack(found, true);
    } else {
      notify('Track ready — refreshing catalogue...', 'info');
      void refreshAll();
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Tab Switcher */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-cyan-400">
            <Bot className="h-4 w-4" />
            Workspace 23 · 18-Agent Production Command &amp; AI Assistant
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">18-Agent Production Pipeline &amp; Studio Copilot</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Run a full gated song + music video production DAG across all 18 specialist agents with 3 Creator Approval Gates, or chat with any role directly.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl bg-[var(--bg-graphite)] p-1 border border-[var(--border-subtle)]">
            <button
              onClick={() => setActiveTab('pipeline')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === 'pipeline' ? 'bg-cyan-400 text-black' : 'text-[var(--text-secondary)]'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              18-Agent Pipeline
            </button>
            <button
              onClick={() => setActiveTab('chat')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === 'chat' ? 'bg-cyan-400 text-black' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Bot className="h-3.5 w-3.5" />
              Specialist Chat (18)
            </button>
          </div>
          <button
            onClick={() => setActiveWorkspace('ai-model-manager')}
            className="mx-btn-ghost text-xs inline-flex items-center gap-1.5"
          >
            <Sparkles className="h-3.5 w-3.5 text-purple-400" />
            AI Model Manager
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: 18-AGENT PRODUCTION PIPELINE WITH 3 CREATOR APPROVAL GATES     */}
      {/* ===================================================================== */}
      {activeTab === 'pipeline' && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Left: Creator Brief Form + Run History */}
          <div className="xl:col-span-4 space-y-5">
            <form onSubmit={handleStartPipeline} className="mx-panel rounded-2xl p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-cyan-300">New Creator Brief</h2>
                <span className="font-mono-tech text-[10px] text-amber-300">18 AGENTS · 3 GATES</span>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Song Title</label>
                <input
                  value={briefTitle}
                  onChange={(e) => setBriefTitle(e.target.value)}
                  className="mx-input w-full text-xs"
                  placeholder="Song title..."
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Artist Persona</label>
                <select
                  value={briefArtistId}
                  onChange={(e) => setBriefArtistId(e.target.value)}
                  className="mx-input w-full text-xs"
                >
                  <option value="">Unassigned Studio Session</option>
                  {artists.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Creative Brief / Concept</label>
                <textarea
                  rows={2}
                  value={briefPrompt}
                  onChange={(e) => setBriefPrompt(e.target.value)}
                  className="mx-input w-full text-xs resize-y"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Style &amp; Production Tags</label>
                <input
                  value={briefStyle}
                  onChange={(e) => setBriefStyle(e.target.value)}
                  className="mx-input w-full text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Genre</label>
                  <input value={briefGenre} onChange={(e) => setBriefGenre(e.target.value)} className="mx-input w-full text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">BPM</label>
                  <input
                    type="number"
                    min={40}
                    max={220}
                    value={briefBpm}
                    onChange={(e) => setBriefBpm(Number(e.target.value) || 120)}
                    className="mx-input w-full font-mono-tech text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Musical Key</label>
                  <input value={briefKey} onChange={(e) => setBriefKey(e.target.value)} className="mx-input w-full text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Time Signature</label>
                  <select value={briefTimeSig} onChange={(e) => setBriefTimeSig(e.target.value)} className="mx-input w-full font-mono-tech text-xs">
                    {['4/4', '3/4', '6/8', '5/4', '7/8'].map((ts) => (
                      <option key={ts} value={ts}>{ts}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Optional Starting Lyrics (leave blank for Lyric Agent draft)</label>
                <textarea
                  rows={3}
                  value={briefLyrics}
                  onChange={(e) => setBriefLyrics(e.target.value)}
                  className="mx-input w-full font-mono-tech text-xs resize-y"
                  placeholder="[Verse 1]..."
                />
              </div>

              <button
                type="submit"
                disabled={startingPipeline}
                className="mx-btn-primary w-full py-2.5 text-xs inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {startingPipeline ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                {startingPipeline ? 'Running Phase 1 Agents...' : 'Launch 18-Agent Production Run'}
              </button>
            </form>

            {/* Saved Runs */}
            <div className="mx-panel rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Saved Production Runs ({pipelines.length})
                </h3>
              </div>
              {pipelines.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No pipeline runs yet. Launch your first Creator Brief above.</p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {pipelines.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectRun(p)}
                      className={`w-full text-left rounded-xl p-3 border text-xs cursor-pointer transition ${
                        activeRun?.id === p.id
                          ? 'bg-cyan-500/15 border-cyan-400/60'
                          : 'mx-elevated hover:border-cyan-400/35'
                      }`}
                    >
                      <div className="font-semibold truncate">{p.title}</div>
                      <div className="mt-1 flex items-center justify-between font-mono-tech text-[10px]">
                        <span className={p.status === 'completed' ? 'text-emerald-400' : 'text-amber-300'}>
                          {p.status.replace(/_/g, ' ').toUpperCase()}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {p.stages.filter((s) => s.status === 'completed').length}/18 done
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Active Pipeline Board, Approval Gate Card & Inter-Agent Log */}
          <div className="xl:col-span-8 space-y-5">
            {!activeRun ? (
              <div className="mx-panel rounded-2xl p-8 text-center space-y-2">
                <GitBranch className="h-8 w-8 text-cyan-400 mx-auto" />
                <h2 className="font-display text-lg font-bold">Ready to Orchestrate</h2>
                <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                  Submit a Creator Brief on the left to kick off Phase 1 across Executive Producer, Songwriter, Lyric Writer, Style Designer, Vocal Director &amp; Visual Style Agent. Every phase pauses at a Creator Approval Gate with real verifiable deliverables.
                </p>
              </div>
            ) : (
              <>
                {/* Active Gate Action Card */}
                {activeRun.status !== 'completed' ? (
                  <div className="rounded-2xl border-2 border-amber-400/65 bg-amber-500/10 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-5 w-5 text-amber-400" />
                        <h2 className="font-display text-sm font-bold text-amber-200 uppercase">
                          {activeRun.status === 'awaiting_gate_1' && 'Creator Gate 1 · Approve Lyrics & Arrangement'}
                          {activeRun.status === 'awaiting_gate_2' && 'Creator Gate 2 · Approve Final Audio & Master'}
                          {activeRun.status === 'awaiting_gate_3' && 'Creator Gate 3 · Final Creator Release Approval'}
                        </h2>
                      </div>
                      <span className="font-mono-tech text-[11px] text-cyan-300">{activeRun.title}</span>
                    </div>

                    {activeRun.status === 'awaiting_gate_1' && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-[11px] text-amber-100/80">Review / Edit Lyrics Before Audio Production</label>
                            <textarea
                              rows={6}
                              value={gateLyricsEdit}
                              onChange={(e) => setGateLyricsEdit(e.target.value)}
                              className="mx-input w-full font-mono-tech text-xs"
                            />
                          </div>
                          <div className="space-y-2.5">
                            <div>
                              <label className="mb-1 block text-[11px] text-amber-100/80">Review / Edit Style Specification</label>
                              <textarea
                                rows={3}
                                value={gateStyleEdit}
                                onChange={(e) => setGateStyleEdit(e.target.value)}
                                className="mx-input w-full text-xs"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] text-amber-100/80">Creator Sign-Off Notes (Optional)</label>
                              <input
                                value={gateNotes}
                                onChange={(e) => setGateNotes(e.target.value)}
                                placeholder="e.g., Lyrics locked, proceed to Phase 2 audio..."
                                className="mx-input w-full text-xs"
                              />
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={approvingGate}
                          onClick={() => void handleApproveGate('gate_1_lyrics_arrangement')}
                          className="mx-btn-gold inline-flex items-center gap-2 text-xs"
                        >
                          {approvingGate ? <RefreshCw className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                          {approvingGate ? 'Synthesizing Audio, 6 Stems & Master...' : 'Approve Gate 1 → Run Phase 2 Audio Production'}
                        </button>
                      </div>
                    )}

                    {activeRun.status === 'awaiting_gate_2' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2.5 text-xs">
                          <button type="button" onClick={playPipelineTrack} className="mx-btn-primary inline-flex items-center gap-1.5 text-xs">
                            <Play className="h-3.5 w-3.5" /> Play Produced Track
                          </button>
                          {typeof activeRun.artifacts?.master_url === 'string' && (
                            <a
                              href={resolveMediaUrl(activeRun.artifacts.master_url)}
                              target="_blank"
                              rel="noreferrer"
                              className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs"
                            >
                              <Download className="h-3.5 w-3.5 text-cyan-400" />
                              Download Master ({String(activeRun.artifacts.master_format || 'wav').toUpperCase()})
                            </a>
                          )}
                          <span className="font-mono-tech text-[11px] text-emerald-300">
                            {String(activeRun.artifacts?.stems_count || 0)} WAV stems · {String(activeRun.artifacts?.master_lufs ?? '-14')} LUFS
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={approvingGate}
                          onClick={() => void handleApproveGate('gate_2_final_audio')}
                          className="mx-btn-gold inline-flex items-center gap-2 text-xs"
                        >
                          {approvingGate ? <RefreshCw className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                          {approvingGate ? 'Rendering MP4, Running QC & Release Check...' : 'Approve Gate 2 → Run Phase 3 Video, QC & Release'}
                        </button>
                      </div>
                    )}

                    {activeRun.status === 'awaiting_gate_3' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2.5 text-xs">
                          <span className={`rounded-lg px-2.5 py-1 font-mono-tech text-[11px] font-bold ${
                            activeRun.artifacts?.qc_passed
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                              : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                          }`}>
                            INDEPENDENT QC: {activeRun.artifacts?.qc_passed ? 'PASSED' : 'CHECK REQUIRED'}
                          </span>
                          {typeof activeRun.artifacts?.mp4_url === 'string' && (
                            <a
                              href={resolveMediaUrl(activeRun.artifacts.mp4_url)}
                              target="_blank"
                              rel="noreferrer"
                              className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs"
                            >
                              <Film className="h-3.5 w-3.5 text-purple-400" />
                              Download Rendered MP4 ({Math.round(Number(activeRun.artifacts.mp4_bytes || 0) / 1024)} KB)
                            </a>
                          )}
                          {typeof activeRun.artifacts?.release_package_url === 'string' && (
                            <a
                              href={resolveMediaUrl(activeRun.artifacts.release_package_url)}
                              target="_blank"
                              rel="noreferrer"
                              className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs"
                            >
                              <Download className="h-3.5 w-3.5 text-amber-400" />
                              Download Release ZIP (Sandbox)
                            </a>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={approvingGate}
                          onClick={() => void handleApproveGate('gate_3_creator_release')}
                          className="mx-btn-gold inline-flex items-center gap-2 text-xs"
                        >
                          {approvingGate ? <RefreshCw className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                          Approve Gate 3 · Final Creator Release Sign-Off
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-2xl border border-emerald-500/45 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-emerald-200 font-semibold">
                      <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                      All 18 Agents &amp; 3 Creator Gates Complete for &ldquo;{activeRun.title}&rdquo; (Local / Sandbox Export Ready)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={playPipelineTrack} className="mx-btn-primary text-xs inline-flex items-center gap-1">
                        <Music className="h-3.5 w-3.5" /> Play
                      </button>
                      {typeof activeRun.artifacts?.mp4_url === 'string' && (
                        <a href={resolveMediaUrl(activeRun.artifacts.mp4_url)} target="_blank" rel="noreferrer" className="mx-btn-ghost text-xs inline-flex items-center gap-1">
                          <Film className="h-3.5 w-3.5" /> MP4
                        </a>
                      )}
                      {typeof activeRun.artifacts?.release_package_url === 'string' && (
                        <a href={resolveMediaUrl(activeRun.artifacts.release_package_url)} target="_blank" rel="noreferrer" className="mx-btn-ghost text-xs inline-flex items-center gap-1">
                          <Download className="h-3.5 w-3.5" /> Release ZIP
                        </a>
                      )}
                    </div>
                  </div>
                )}

                {/* 18-Agent Stage DAG Grid */}
                <div className="mx-panel rounded-2xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-bold">18 Specialist Agent Stages</h3>
                    <span className="font-mono-tech text-[11px] text-cyan-400">
                      {activeRun.stages.filter((s) => s.status === 'completed').length} / 18 Completed
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {activeRun.stages.map((st, idx) => (
                      <div
                        key={st.agent_id}
                        className={`rounded-xl p-3 border text-xs space-y-1 ${
                          st.status === 'completed'
                            ? 'bg-emerald-500/5 border-emerald-500/30'
                            : st.status === 'failed'
                              ? 'bg-rose-500/10 border-rose-500/40'
                              : 'bg-[var(--bg-midnight)] border-[var(--border-subtle)] opacity-70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                            #{String(idx + 1).padStart(2, '0')} · P{st.phase}
                          </span>
                          <span
                            className={`font-mono-tech text-[10px] uppercase font-bold ${
                              st.status === 'completed'
                                ? 'text-emerald-400'
                                : st.status === 'failed'
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                            }`}
                          >
                            {st.status}
                          </span>
                        </div>
                        <div className="font-semibold text-[11px] leading-snug">{st.name}</div>
                        {st.notes && <p className="text-[10px] text-[var(--text-secondary)] line-clamp-2">{st.notes}</p>}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Inter-Agent Handoff Log */}
                <div className="mx-panel rounded-2xl p-4 space-y-2">
                  <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    Inter-Agent Handoff &amp; Gate Audit Log ({activeRun.messages.length})
                  </h3>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1 font-mono-tech text-[11px]">
                    {activeRun.messages.map((m, i) => (
                      <div key={i} className="rounded-lg bg-[var(--bg-midnight)] px-3 py-1.5 border border-[var(--border-subtle)]">
                        <span className="text-cyan-400">{m.from}</span> → <span className="text-purple-300">{m.to}</span>:{' '}
                        <span className="text-[var(--text-primary)]">{m.summary}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: DIRECT SPECIALIST CHAT (ALL 18 ROLES)                          */}
      {/* ===================================================================== */}
      {activeTab === 'chat' && (
        <div className="space-y-5">
          {/* Controls Bar */}
          <div className="mx-panel rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">Specialist Role (18)</label>
              <select
                value={selectedRole}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setSelectedRole(e.target.value)}
                className="mx-input w-full text-xs"
              >
                {ASSISTANT_ROLES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1 flex items-center gap-1">
                <FolderKanban className="h-3 w-3" /> Project Context
              </label>
              <select
                value={selectedProjectId}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setSelectedProjectId(e.target.value)}
                className="mx-input w-full text-xs"
              >
                <option value="">Whole Studio Workspace</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.bpm} BPM · {p.musical_key})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">Active AI Provider</label>
              <select
                value={selectedProviderId}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setSelectedProviderId(e.target.value)}
                className="mx-input w-full text-xs"
              >
                <option value="">Auto (Best Configured / Local Advisor)</option>
                {llmProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.configured ? '(Configured)' : '(Unconfigured)'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setCompareMode((v) => !v)}
                className={`w-full rounded-xl px-3 py-2 text-xs font-semibold border cursor-pointer inline-flex items-center justify-center gap-1.5 transition ${
                  compareMode
                    ? 'bg-purple-500/20 border-purple-400 text-purple-200 mx-glow-purple'
                    : 'mx-elevated text-[var(--text-secondary)]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Compare Providers: {compareMode ? 'ON' : 'OFF'}
              </button>
            </div>
          </div>

          {pendingAction && (
            <div className="rounded-2xl border-2 border-amber-400/70 bg-amber-500/15 p-5 space-y-3 shadow-2xl">
              <div className="flex items-start gap-3">
                <ShieldAlert className="h-6 w-6 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1 flex-1">
                  <div className="font-display text-sm font-bold text-amber-300 uppercase tracking-wide">
                    Explicit User Confirmation Required — {pendingAction.action_type.replace('_', ' ')}
                  </div>
                  <div className="text-xs font-semibold">{pendingAction.summary}</div>
                  <p className="text-xs text-[var(--text-secondary)]">{pendingAction.warning}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  onClick={() => void sendMessage(`Confirm ${pendingAction.action_type}`, pendingAction.action_id)}
                  disabled={sending}
                  className="mx-btn-gold inline-flex items-center gap-1.5 text-xs"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Confirm &amp; Log Action
                </button>
                <button
                  onClick={cancelPendingAction}
                  className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs text-rose-300"
                >
                  <XCircle className="h-4 w-4" />
                  Cancel Action
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                onClick={() => void sendMessage(cmd)}
                disabled={sending}
                className="rounded-full bg-[var(--bg-panel)] border border-[var(--border-subtle)] hover:border-cyan-400/50 px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-cyan-300 cursor-pointer transition"
              >
                &ldquo;{cmd}&rdquo;
              </button>
            ))}
          </div>

          <div className="mx-panel rounded-2xl p-5 flex flex-col gap-4">
            <div className="space-y-4 max-h-[460px] overflow-y-auto pr-1">
              {messages.map((m) => (
                <div key={m.id} className={`flex flex-col gap-2 ${m.sender === 'user' ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-3xl rounded-2xl p-4 text-xs leading-relaxed border ${
                      m.sender === 'user'
                        ? 'bg-cyan-500/15 border-cyan-400/40 text-[var(--text-primary)]'
                        : 'mx-elevated text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2 mb-1.5 font-mono-tech text-[10px]">
                      {m.sender === 'user' ? (
                        <span className="inline-flex items-center gap-1 text-cyan-300 font-bold">
                          <User className="h-3 w-3" /> YOU ({m.role})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-purple-300 font-bold">
                          <Bot className="h-3 w-3" /> {m.role.toUpperCase()}
                        </span>
                      )}
                      {m.providerUsed && (
                        <span className="rounded bg-[var(--bg-midnight)] px-1.5 py-0.5 text-amber-300">
                          {m.providerUsed}
                        </span>
                      )}
                      <span className="text-[var(--text-muted)]">{m.timestamp}</span>
                    </div>

                    <div className="whitespace-pre-wrap">{m.text}</div>

                    {m.executedAction && (
                      <div className="mt-2.5 rounded-lg bg-emerald-500/15 border border-emerald-400/40 px-3 py-2 text-[11px] text-emerald-300 flex items-center gap-2">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        Action verified &amp; logged: {m.executedAction.action_type} ({m.executedAction.status})
                      </div>
                    )}

                    {m.proposedAction && (
                      <div className="mt-2.5 rounded-lg bg-amber-500/15 border border-amber-400/40 px-3 py-2 text-[11px] text-amber-200 flex items-center gap-2">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        Paused for explicit confirmation (ID: {m.proposedAction.action_id.slice(0, 8)})
                      </div>
                    )}
                  </div>

                  {m.comparisons && m.comparisons.length > 0 && (
                    <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {m.comparisons.map((cmp) => (
                        <div key={cmp.provider_id} className="rounded-xl bg-[var(--bg-midnight)] border border-[var(--border-subtle)] p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between font-mono-tech text-[10px]">
                            <span className="text-cyan-300 uppercase font-bold">{cmp.provider_id}</span>
                            <span className={cmp.status === 'live' ? 'text-emerald-400' : 'text-amber-400'}>
                              {cmp.provider_used}
                            </span>
                          </div>
                          <p className="text-[var(--text-secondary)] whitespace-pre-wrap">{cmp.reply}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="flex gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <input
                value={input}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setInput(e.target.value)}
                placeholder={`Ask ${selectedRole} anything (sensitive actions require explicit confirmation)...`}
                className="mx-input flex-1 text-xs"
                disabled={sending}
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="mx-btn-primary inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {sending ? 'Thinking...' : 'Send'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
