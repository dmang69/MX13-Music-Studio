import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Grid,
  Layers,
  Music,
  Pause,
  Play,
  Plus,
  Redo2,
  Save,
  Scissors,
  Trash2,
  Undo2,
  Volume2,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { audioEngine } from '../audio/engine';
import { useStudio } from '../context/StudioContext';

type LaneId = 'vocals' | 'drums' | 'bass' | 'harmony' | 'fx';

interface DawClip {
  id: string;
  lane: LaneId;
  name: string;
  startBeat: number;
  lengthBeats: number;
  fadeIn: number;
  fadeOut: number;
  gain: number;
  color: string;
}

interface DawProjectRecord {
  id: string;
  title: string;
  bpm: number;
  musical_key: string;
  genre: string;
  daw_state?: Record<string, unknown>;
}

interface DawSnapshot {
  bpm: number;
  quantize: 'off' | '1/4' | '1/8' | '1/16';
  clips: DawClip[];
  drumGrid: Record<'kick' | 'snare' | 'hat' | 'clap', boolean[]>;
  midiNotes: { id: string; midi: number; step: number }[];
  automation: Record<LaneId, number[]>;
}

const LANES: { id: LaneId; label: string; color: string }[] = [
  { id: 'vocals', label: 'Vocals', color: '#00E5FF' },
  { id: 'drums', label: 'Drums', color: '#F5B700' },
  { id: 'bass', label: 'Bass', color: '#9B5CFF' },
  { id: 'harmony', label: 'Harmony', color: '#10B981' },
  { id: 'fx', label: 'FX / Foley', color: '#F43F5E' },
];

const PIANO_KEYS = [
  { midi: 72, label: 'C5', sharp: false },
  { midi: 71, label: 'B4', sharp: false },
  { midi: 70, label: 'A#4', sharp: true },
  { midi: 69, label: 'A4', sharp: false },
  { midi: 67, label: 'G4', sharp: false },
  { midi: 65, label: 'F4', sharp: false },
  { midi: 64, label: 'E4', sharp: false },
  { midi: 62, label: 'D4', sharp: false },
  { midi: 61, label: 'C#4', sharp: true },
  { midi: 60, label: 'C4', sharp: false },
  { midi: 57, label: 'A3', sharp: false },
  { midi: 55, label: 'G3', sharp: false },
];

const DRUM_ROWS: { id: 'kick' | 'snare' | 'hat' | 'clap'; label: string; color: string }[] = [
  { id: 'kick', label: 'Kick', color: '#F5B700' },
  { id: 'snare', label: 'Snare', color: '#00E5FF' },
  { id: 'hat', label: 'Hi-Hat', color: '#9B5CFF' },
  { id: 'clap', label: 'Clap', color: '#10B981' },
];

const DEFAULT_SNAPSHOT: DawSnapshot = {
  bpm: 124,
  quantize: '1/4',
  clips: [
    { id: 'c_vox_1', lane: 'vocals', name: 'Lead Vocal Hook', startBeat: 4, lengthBeats: 8, fadeIn: 0.4, fadeOut: 0.6, gain: 0.9, color: '#00E5FF' },
    { id: 'c_drm_1', lane: 'drums', name: 'Sector 13 Kit Loop', startBeat: 0, lengthBeats: 16, fadeIn: 0, fadeOut: 0.2, gain: 0.88, color: '#F5B700' },
    { id: 'c_bas_1', lane: 'bass', name: 'Analog Sub Groove', startBeat: 0, lengthBeats: 12, fadeIn: 0.2, fadeOut: 0.5, gain: 0.85, color: '#9B5CFF' },
    { id: 'c_har_1', lane: 'harmony', name: 'Dark Pad Chords', startBeat: 2, lengthBeats: 10, fadeIn: 1.0, fadeOut: 1.2, gain: 0.78, color: '#10B981' },
    { id: 'c_fx_1', lane: 'fx', name: 'Titanium Riser', startBeat: 12, lengthBeats: 4, fadeIn: 1.5, fadeOut: 0.1, gain: 0.72, color: '#F43F5E' },
  ],
  drumGrid: {
    kick: [true, false, false, false, true, false, false, false, true, false, true, false, true, false, false, false],
    snare: [false, false, false, false, true, false, false, false, false, false, false, false, true, false, false, false],
    hat: [true, false, true, false, true, false, true, false, true, false, true, false, true, false, true, true],
    clap: [false, false, false, false, false, false, false, false, false, false, false, false, true, false, false, true],
  },
  midiNotes: [
    { id: 'm1', midi: 62, step: 0 },
    { id: 'm2', midi: 65, step: 4 },
    { id: 'm3', midi: 69, step: 8 },
    { id: 'm4', midi: 72, step: 12 },
  ],
  automation: {
    vocals: [0.6, 0.85, 0.9, 0.82, 0.95, 0.88, 0.7, 0.8],
    drums: [0.85, 0.85, 0.9, 0.9, 0.92, 0.88, 0.86, 0.84],
    bass: [0.7, 0.8, 0.85, 0.82, 0.9, 0.85, 0.8, 0.75],
    harmony: [0.5, 0.65, 0.75, 0.8, 0.82, 0.78, 0.65, 0.55],
    fx: [0.2, 0.25, 0.3, 0.45, 0.6, 0.75, 0.92, 0.4],
  },
};

const TEMPLATES: { name: string; bpm: number; snapshot: Partial<DawSnapshot> }[] = [
  { name: 'Cyber-Metal Anthem (138 BPM)', bpm: 138, snapshot: {} },
  { name: 'Dark Trap 808 (142 BPM)', bpm: 142, snapshot: {} },
  { name: 'Synth-Pop Radio (118 BPM)', bpm: 118, snapshot: {} },
  { name: 'Cinematic Score (96 BPM)', bpm: 96, snapshot: {} },
];

export const DawWorkspace: React.FC = () => {
  const { activeTrack, notify } = useStudio();

  const [projects, setProjects] = useState<DawProjectRecord[]>([]);
  const [projectId, setProjectId] = useState<string>('');
  const [daw, setDaw] = useState<DawSnapshot>(DEFAULT_SNAPSHOT);
  const [undoStack, setUndoStack] = useState<DawSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<DawSnapshot[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string>('c_vox_1');
  const [showAutomation, setShowAutomation] = useState<boolean>(true);
  const [activeBottomTab, setActiveBottomTab] = useState<'sequencer' | 'pianoroll'>('sequencer');

  const [seqPlaying, setSeqPlaying] = useState<boolean>(false);
  const [currentStep, setCurrentStep] = useState<number>(-1);
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');

  // Dragging clip state
  const dragRef = useRef<{ clipId: string; startX: number; origStartBeat: number } | null>(null);
  const timelineWidthRef = useRef<number>(640);
  const timelineElRef = useRef<HTMLDivElement | null>(null);

  const TOTAL_BEATS = 16;

  const commitChange = useCallback((updater: (prev: DawSnapshot) => DawSnapshot) => {
    setDaw((prev) => {
      const next = updater(prev);
      setUndoStack((u) => [...u.slice(-24), prev]);
      setRedoStack([]);
      setSaveStatus('unsaved');
      return next;
    });
  }, []);

  const handleUndo = () => {
    setUndoStack((u) => {
      if (u.length === 0) return u;
      const last = u[u.length - 1];
      setRedoStack((r) => [...r, daw]);
      setDaw(last);
      setSaveStatus('unsaved');
      return u.slice(0, -1);
    });
  };

  const handleRedo = () => {
    setRedoStack((r) => {
      if (r.length === 0) return r;
      const next = r[r.length - 1];
      setUndoStack((u) => [...u, daw]);
      setDaw(next);
      setSaveStatus('unsaved');
      return r.slice(0, -1);
    });
  };

  // Load projects from backend
  useEffect(() => {
    let cancelled = false;
    const loadProjects = async () => {
      try {
        const res = await apiRequest<{ projects: DawProjectRecord[] }>('/api/v1/studio/projects');
        if (cancelled) return;
        const list = res.projects || [];
        setProjects(list);
        if (list.length > 0) {
          const preferred = activeTrack?.project_id
            ? list.find((p) => p.id === activeTrack.project_id) || list[0]
            : list[0];
          setProjectId(preferred.id);
        }
      } catch {
        // Fallback to local state if offline
      }
    };
    void loadProjects();
    return () => {
      cancelled = true;
    };
  }, [activeTrack?.project_id]);

  // Load DAW state for selected project + absorb any inbox clips from Recording / SFX studios
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    const loadDaw = async () => {
      try {
        const res = await apiRequest<{ project_id: string; daw_state: Record<string, unknown> }>(
          `/api/v1/studio/daw/${projectId}`
        );
        if (cancelled) return;
        const st = res.daw_state || {};
        const restored: DawSnapshot = {
          bpm: typeof st.bpm === 'number' ? st.bpm : DEFAULT_SNAPSHOT.bpm,
          quantize: (st.quantize as DawSnapshot['quantize']) || DEFAULT_SNAPSHOT.quantize,
          clips: Array.isArray(st.clips) && st.clips.length > 0 ? (st.clips as DawClip[]) : DEFAULT_SNAPSHOT.clips,
          drumGrid: (st.drumGrid as DawSnapshot['drumGrid']) || DEFAULT_SNAPSHOT.drumGrid,
          midiNotes: Array.isArray(st.midiNotes) ? (st.midiNotes as DawSnapshot['midiNotes']) : DEFAULT_SNAPSHOT.midiNotes,
          automation: (st.automation as DawSnapshot['automation']) || DEFAULT_SNAPSHOT.automation,
        };

        // Check Recording / SFX inbox
        const inboxRaw = localStorage.getItem('mx13_daw_inbox');
        if (inboxRaw) {
          const inbox = JSON.parse(inboxRaw) as { id: string; track: LaneId; name: string; duration: number; color: string }[];
          if (inbox.length > 0) {
            inbox.forEach((item, idx) => {
              restored.clips = [
                ...restored.clips,
                {
                  id: item.id,
                  lane: LANES.some((l) => l.id === item.track) ? item.track : 'fx',
                  name: item.name,
                  startBeat: (idx * 2) % 12,
                  lengthBeats: Math.max(1, Math.min(8, item.duration || 4)),
                  fadeIn: 0.1,
                  fadeOut: 0.2,
                  gain: 0.85,
                  color: item.color || '#00E5FF',
                },
              ];
            });
            localStorage.removeItem('mx13_daw_inbox');
            notify(`Imported ${inbox.length} clip(s) onto DAW timeline`, 'success');
          }
        }
        setDaw(restored);
        setSaveStatus('saved');
      } catch {
        // Keep current DAW state
      }
    };
    void loadDaw();
    return () => {
      cancelled = true;
    };
  }, [projectId, notify]);

  const persistDaw = useCallback(async (snapshot: DawSnapshot, showToast = false) => {
    if (!projectId) return;
    setSaveStatus('saving');
    try {
      await apiRequest(`/api/v1/studio/daw/${projectId}`, {
        method: 'PUT',
        body: JSON.stringify({ daw_state: snapshot }),
      });
      setSaveStatus('saved');
      if (showToast) notify('DAW session saved non-destructively', 'success');
    } catch (err: unknown) {
      setSaveStatus('unsaved');
      if (showToast) notify(err instanceof Error ? err.message : 'Failed to save DAW state', 'error');
    }
  }, [projectId, notify]);

  // Autosave debounce
  useEffect(() => {
    if (saveStatus !== 'unsaved' || !projectId) return;
    const timer = window.setTimeout(() => {
      void persistDaw(daw, false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [daw, saveStatus, projectId, persistDaw]);

  // Live 16-step sequencer + MIDI roll playback
  useEffect(() => {
    if (!seqPlaying) {
      setCurrentStep(-1);
      return;
    }
    let step = 0;
    const stepMs = Math.max(70, Math.round((60 / daw.bpm / 4) * 1000));
    const iv = window.setInterval(() => {
      const idx = step % 16;
      setCurrentStep(idx);
      if (daw.drumGrid.kick[idx]) audioEngine.playMidiNote(36, 0.14, 'sine');
      if (daw.drumGrid.snare[idx]) audioEngine.playMidiNote(50, 0.09, 'sawtooth');
      if (daw.drumGrid.hat[idx]) audioEngine.playMidiNote(88, 0.04, 'square');
      if (daw.drumGrid.clap[idx]) audioEngine.playMidiNote(66, 0.07, 'triangle');
      daw.midiNotes
        .filter((n) => n.step === idx)
        .forEach((n) => audioEngine.playMidiNote(n.midi, 0.24, 'triangle'));
      step++;
    }, stepMs);
    return () => window.clearInterval(iv);
  }, [seqPlaying, daw.bpm, daw.drumGrid, daw.midiNotes]);

  const snapValue = useCallback(
    (val: number): number => {
      if (daw.quantize === 'off') return Number(val.toFixed(2));
      const div = daw.quantize === '1/4' ? 1 : daw.quantize === '1/8' ? 0.5 : 0.25;
      return Math.round(val / div) * div;
    },
    [daw.quantize]
  );

  // Pointer drag handlers for clips
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const width = timelineElRef.current?.clientWidth || timelineWidthRef.current || 640;
      const deltaBeats = ((e.clientX - d.startX) / width) * TOTAL_BEATS;
      setDaw((prev) => ({
        ...prev,
        clips: prev.clips.map((c) => {
          if (c.id !== d.clipId) return c;
          const raw = Math.max(0, Math.min(TOTAL_BEATS - c.lengthBeats, d.origStartBeat + deltaBeats));
          return { ...c, startBeat: snapValue(raw) };
        }),
      }));
      setSaveStatus('unsaved');
    };
    const onUp = () => {
      if (dragRef.current) {
        dragRef.current = null;
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [snapValue]);

  const selectedClip = useMemo(
    () => daw.clips.find((c) => c.id === selectedClipId) || daw.clips[0] || null,
    [daw.clips, selectedClipId]
  );

  const handleSplitClip = () => {
    if (!selectedClip || selectedClip.lengthBeats < 1) return;
    const half = Number((selectedClip.lengthBeats / 2).toFixed(2));
    const rightId = `clip_${Date.now()}`;
    commitChange((prev) => ({
      ...prev,
      clips: prev.clips.flatMap((c) =>
        c.id === selectedClip.id
          ? [
              { ...c, lengthBeats: half, name: `${c.name} (A)` },
              {
                ...c,
                id: rightId,
                startBeat: Number((c.startBeat + half).toFixed(2)),
                lengthBeats: Number((c.lengthBeats - half).toFixed(2)),
                name: `${c.name} (B)`,
              },
            ]
          : [c]
      ),
    }));
    notify(`Split "${selectedClip.name}" into two clips`, 'info');
  };

  const handleDeleteClip = (id: string) => {
    commitChange((prev) => ({ ...prev, clips: prev.clips.filter((c) => c.id !== id) }));
  };

  const handleAddClip = (lane: LaneId) => {
    const laneDef = LANES.find((l) => l.id === lane) || LANES[0];
    const newClip: DawClip = {
      id: `clip_${Date.now()}`,
      lane,
      name: `${laneDef.label} Region`,
      startBeat: 0,
      lengthBeats: 4,
      fadeIn: 0.2,
      fadeOut: 0.2,
      gain: 0.85,
      color: laneDef.color,
    };
    commitChange((prev) => ({ ...prev, clips: [...prev.clips, newClip] }));
    setSelectedClipId(newClip.id);
  };

  const handleApplyTemplate = (tplBpm: number, tplName: string) => {
    commitChange((prev) => ({ ...prev, bpm: tplBpm }));
    notify(`Applied template: ${tplName}`, 'success');
  };

  const toggleDrumStep = (row: 'kick' | 'snare' | 'hat' | 'clap', step: number) => {
    commitChange((prev) => ({
      ...prev,
      drumGrid: {
        ...prev.drumGrid,
        [row]: prev.drumGrid[row].map((v, i) => (i === step ? !v : v)),
      },
    }));
  };

  const toggleMidiCell = (midi: number, step: number) => {
    const exists = daw.midiNotes.some((n) => n.midi === midi && n.step === step);
    if (!exists) audioEngine.playMidiNote(midi, 0.25, 'triangle');
    commitChange((prev) => ({
      ...prev,
      midiNotes: exists
        ? prev.midiNotes.filter((n) => !(n.midi === midi && n.step === step))
        : [...prev.midiNotes, { id: `n_${midi}_${step}_${Date.now()}`, midi, step }],
    }));
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">06 · Digital Audio Workstation</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Interactive multitrack timeline, fades, quantization, automation, 16-step drum sequencer &amp; MIDI piano roll.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="mx-input text-xs min-w-[180px]"
            aria-label="DAW project selector"
          >
            {projects.length === 0 ? (
              <option value="">Local Scratchpad Project</option>
            ) : (
              projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.bpm} BPM)
                </option>
              ))
            )}
          </select>

          <select
            defaultValue=""
            onChange={(e) => {
              const tpl = TEMPLATES.find((t) => t.name === e.target.value);
              if (tpl) handleApplyTemplate(tpl.bpm, tpl.name);
            }}
            className="mx-input text-xs"
            aria-label="Project template"
          >
            <option value="" disabled>Load Template...</option>
            {TEMPLATES.map((t) => (
              <option key={t.name} value={t.name}>{t.name}</option>
            ))}
          </select>

          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono-tech text-[10px] border ${
              saveStatus === 'saved'
                ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-400'
                : saveStatus === 'saving'
                  ? 'border-cyan-400/35 bg-cyan-500/15 text-cyan-300'
                  : 'border-amber-400/35 bg-amber-500/15 text-amber-300'
            }`}
          >
            <CheckCircle2 className="h-3 w-3" />
            {saveStatus === 'saved' ? 'Autosaved' : saveStatus === 'saving' ? 'Saving...' : 'Unsaved'}
          </span>

          <button
            type="button"
            onClick={() => void persistDaw(daw, true)}
            className="mx-btn-primary inline-flex items-center gap-1.5 text-xs"
          >
            <Save className="h-3.5 w-3.5" />
            Save DAW
          </button>
        </div>
      </div>

      {/* Transport & Tool Strip */}
      <div className="mx-panel flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSeqPlaying((p) => !p)}
            className="mx-btn-gold inline-flex items-center gap-1.5 py-1.5 px-3.5 text-xs"
          >
            {seqPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {seqPlaying ? 'Stop Transport' : 'Play Pattern'}
          </button>

          <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-midnight)] px-2.5 py-1 border border-[var(--border-subtle)] text-xs">
            <span className="text-[var(--text-muted)]">BPM</span>
            <input
              type="number"
              min={60}
              max={200}
              value={daw.bpm}
              onChange={(e) => commitChange((p) => ({ ...p, bpm: Number(e.target.value) || 120 }))}
              className="w-12 bg-transparent font-mono-tech text-cyan-400 outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[var(--bg-midnight)] p-1 border border-[var(--border-subtle)] text-[11px]">
            <Grid className="mx-1 h-3.5 w-3.5 text-cyan-400" />
            {(['off', '1/4', '1/8', '1/16'] as const).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => commitChange((p) => ({ ...p, quantize: q }))}
                className={`rounded px-2 py-0.5 font-mono-tech cursor-pointer ${
                  daw.quantize === q ? 'bg-cyan-400 text-black font-bold' : 'text-[var(--text-secondary)]'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSplitClip}
            disabled={!selectedClip}
            className="mx-btn-ghost inline-flex items-center gap-1 py-1.5 px-2.5 text-xs disabled:opacity-40"
            title="Split selected clip"
          >
            <Scissors className="h-3.5 w-3.5 text-amber-400" />
            Split Clip
          </button>
          <button
            type="button"
            onClick={() => setShowAutomation((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer ${
              showAutomation ? 'border-purple-400 bg-purple-500/15 text-purple-300' : 'mx-btn-ghost'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Automation
          </button>
          <button
            type="button"
            onClick={handleUndo}
            disabled={undoStack.length === 0}
            className="mx-btn-ghost p-1.5 disabled:opacity-35"
            aria-label="Undo"
            title="Undo"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={redoStack.length === 0}
            className="mx-btn-ghost p-1.5 disabled:opacity-35"
            aria-label="Redo"
            title="Redo"
          >
            <Redo2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Multitrack Timeline + Clip Inspector */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="mx-panel rounded-2xl p-4 xl:col-span-9 overflow-x-auto">
          {/* Beat Ruler */}
          <div className="mb-2 flex items-center">
            <div className="w-36 shrink-0 text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">
              Track Lane (Drag Clips)
            </div>
            <div ref={timelineElRef} className="grid flex-1 grid-cols-16 border-b border-[var(--border-subtle)] pb-1">
              {Array.from({ length: 16 }).map((_, i) => (
                <div
                  key={i}
                  className={`font-mono-tech text-[10px] ${
                    currentStep === i ? 'text-amber-400 font-bold' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {i + 1}
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {LANES.map((lane) => {
              const laneClips = daw.clips.filter((c) => c.lane === lane.id);
              const autoPoints = daw.automation[lane.id] || [0.8, 0.8, 0.8, 0.8];
              return (
                <div key={lane.id} className="flex items-stretch gap-2">
                  {/* Track Header */}
                  <div className="mx-elevated flex w-36 shrink-0 flex-col justify-between rounded-xl p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-bold">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: lane.color }} />
                        {lane.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAddClip(lane.id)}
                        className="rounded p-0.5 text-[var(--text-secondary)] hover:text-cyan-400 cursor-pointer"
                        title={`Add clip to ${lane.label}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                      {laneClips.length} clip(s)
                    </span>
                  </div>

                  {/* Timeline Track Strip */}
                  <div className="relative min-h-[58px] flex-1 overflow-hidden rounded-xl bg-[var(--bg-midnight)] border border-[var(--border-subtle)]">
                    {/* Beat Grid Lines */}
                    <div className="pointer-events-none absolute inset-0 grid grid-cols-16">
                      {Array.from({ length: 16 }).map((_, idx) => (
                        <div
                          key={idx}
                          className={`border-r border-white/5 ${
                            currentStep === idx ? 'bg-cyan-400/10' : ''
                          }`}
                        />
                      ))}
                    </div>

                    {/* Automation Curve Overlay */}
                    {showAutomation && (
                      <svg
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        className="pointer-events-none absolute inset-0 h-full w-full opacity-50"
                      >
                        <polyline
                          fill="none"
                          stroke={lane.color}
                          strokeWidth="1.8"
                          strokeDasharray="3 2"
                          points={autoPoints
                            .map((val, idx) => `${(idx / (autoPoints.length - 1)) * 100},${(1 - val) * 90 + 5}`)
                            .join(' ')}
                        />
                      </svg>
                    )}

                    {/* Draggable Clips */}
                    {laneClips.map((clip) => {
                      const leftPct = (clip.startBeat / TOTAL_BEATS) * 100;
                      const widthPct = (clip.lengthBeats / TOTAL_BEATS) * 100;
                      const isSel = selectedClip?.id === clip.id;
                      return (
                        <div
                          key={clip.id}
                          onMouseDown={(e) => {
                            setSelectedClipId(clip.id);
                            dragRef.current = {
                              clipId: clip.id,
                              startX: e.clientX,
                              origStartBeat: clip.startBeat,
                            };
                          }}
                          className={`absolute top-1.5 bottom-1.5 flex cursor-grab items-center justify-between overflow-hidden rounded-lg px-2 text-[11px] font-semibold select-none transition-shadow ${
                            isSel ? 'ring-2 ring-white shadow-lg' : 'opacity-90'
                          }`}
                          style={{
                            left: `${leftPct}%`,
                            width: `${Math.max(6, widthPct)}%`,
                            backgroundColor: `${clip.color}2e`,
                            border: `1px solid ${clip.color}`,
                          }}
                        >
                          {/* Fade-in visual wedge */}
                          {clip.fadeIn > 0 && (
                            <div
                              className="pointer-events-none absolute left-0 top-0 bottom-0 bg-gradient-to-r from-black/60 to-transparent"
                              style={{ width: `${Math.min(45, (clip.fadeIn / clip.lengthBeats) * 100)}%` }}
                            />
                          )}
                          {/* Fade-out visual wedge */}
                          {clip.fadeOut > 0 && (
                            <div
                              className="pointer-events-none absolute right-0 top-0 bottom-0 bg-gradient-to-l from-black/60 to-transparent"
                              style={{ width: `${Math.min(45, (clip.fadeOut / clip.lengthBeats) * 100)}%` }}
                            />
                          )}
                          <span className="relative truncate text-white drop-shadow">{clip.name}</span>
                          <span className="relative ml-1 font-mono-tech text-[9px] text-white/80">
                            {clip.lengthBeats}b
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Clip Inspector (Trim, Fade-In, Fade-Out, Gain) */}
        <aside className="mx-panel rounded-2xl p-4 space-y-3 xl:col-span-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold">
              <Layers className="h-4 w-4 text-cyan-400" />
              Clip Inspector
            </span>
            {selectedClip && (
              <button
                type="button"
                onClick={() => handleDeleteClip(selectedClip.id)}
                className="text-rose-400 hover:text-rose-300 cursor-pointer"
                aria-label="Delete selected clip"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>

          {!selectedClip ? (
            <p className="text-xs text-[var(--text-muted)]">Select a clip on the timeline to trim or adjust fades.</p>
          ) : (
            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Clip Name</label>
                <input
                  value={selectedClip.name}
                  onChange={(e) =>
                    commitChange((p) => ({
                      ...p,
                      clips: p.clips.map((c) => (c.id === selectedClip.id ? { ...c, name: e.target.value } : c)),
                    }))
                  }
                  className="mx-input w-full text-xs py-1.5"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Start Beat</span>
                  <span className="font-mono-tech text-cyan-400">{selectedClip.startBeat}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, TOTAL_BEATS - selectedClip.lengthBeats)}
                  step={0.25}
                  value={selectedClip.startBeat}
                  onChange={(e) =>
                    commitChange((p) => ({
                      ...p,
                      clips: p.clips.map((c) =>
                        c.id === selectedClip.id ? { ...c, startBeat: snapValue(Number(e.target.value)) } : c
                      ),
                    }))
                  }
                  className="w-full accent-cyan-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Trim Length (beats)</span>
                  <span className="font-mono-tech text-amber-400">{selectedClip.lengthBeats}</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={TOTAL_BEATS - selectedClip.startBeat}
                  step={0.5}
                  value={selectedClip.lengthBeats}
                  onChange={(e) =>
                    commitChange((p) => ({
                      ...p,
                      clips: p.clips.map((c) =>
                        c.id === selectedClip.id ? { ...c, lengthBeats: Number(e.target.value) } : c
                      ),
                    }))
                  }
                  className="w-full accent-amber-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Fade-In</span>
                  <span className="font-mono-tech">{selectedClip.fadeIn.toFixed(1)}b</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.min(4, selectedClip.lengthBeats / 2)}
                  step={0.1}
                  value={selectedClip.fadeIn}
                  onChange={(e) =>
                    commitChange((p) => ({
                      ...p,
                      clips: p.clips.map((c) =>
                        c.id === selectedClip.id ? { ...c, fadeIn: Number(e.target.value) } : c
                      ),
                    }))
                  }
                  className="w-full accent-purple-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Fade-Out</span>
                  <span className="font-mono-tech">{selectedClip.fadeOut.toFixed(1)}b</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.min(4, selectedClip.lengthBeats / 2)}
                  step={0.1}
                  value={selectedClip.fadeOut}
                  onChange={(e) =>
                    commitChange((p) => ({
                      ...p,
                      clips: p.clips.map((c) =>
                        c.id === selectedClip.id ? { ...c, fadeOut: Number(e.target.value) } : c
                      ),
                    }))
                  }
                  className="w-full accent-emerald-400"
                />
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Bottom Dock: 16-Step Drum Sequencer & MIDI Piano Roll */}
      <section className="mx-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveBottomTab('sequencer')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                activeBottomTab === 'sequencer'
                  ? 'bg-amber-400 text-black'
                  : 'mx-btn-ghost'
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" />
              16-Step Drum Sequencer
            </button>
            <button
              type="button"
              onClick={() => setActiveBottomTab('pianoroll')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                activeBottomTab === 'pianoroll'
                  ? 'bg-cyan-400 text-black'
                  : 'mx-btn-ghost'
              }`}
            >
              <Music className="h-3.5 w-3.5" />
              Interactive MIDI Piano Roll
            </button>
          </div>
          <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">
            Live Web Audio engine · Click keys or grid cells to audition
          </span>
        </div>

        {activeBottomTab === 'sequencer' ? (
          <div className="space-y-2 overflow-x-auto">
            {DRUM_ROWS.map((row) => (
              <div key={row.id} className="flex items-center gap-2 min-w-[640px]">
                <div className="w-20 shrink-0 font-mono-tech text-xs font-bold" style={{ color: row.color }}>
                  {row.label}
                </div>
                <div className="grid flex-1 grid-cols-16 gap-1">
                  {daw.drumGrid[row.id].map((active, stepIdx) => {
                    const isHead = currentStep === stepIdx;
                    return (
                      <button
                        key={stepIdx}
                        type="button"
                        onClick={() => toggleDrumStep(row.id, stepIdx)}
                        className={`h-8 rounded-md border transition cursor-pointer ${
                          isHead ? 'ring-2 ring-white' : ''
                        } ${stepIdx % 4 === 0 ? 'border-white/25' : 'border-[var(--border-subtle)]'}`}
                        style={{
                          backgroundColor: active ? row.color : 'var(--bg-midnight)',
                          opacity: active ? 0.95 : 0.7,
                        }}
                        aria-label={`${row.label} step ${stepIdx + 1}`}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-1 overflow-x-auto">
            {PIANO_KEYS.map((key) => (
              <div key={key.midi} className="flex items-center gap-1.5 min-w-[680px]">
                <button
                  type="button"
                  onClick={() => audioEngine.playMidiNote(key.midi, 0.35, 'triangle')}
                  className={`w-16 shrink-0 rounded px-2 py-1 text-left font-mono-tech text-[11px] font-bold cursor-pointer transition hover:brightness-110 ${
                    key.sharp
                      ? 'bg-[#07090E] text-cyan-300 border border-slate-700'
                      : 'bg-slate-200 text-slate-900'
                  }`}
                >
                  {key.label}
                </button>
                <div className="grid flex-1 grid-cols-16 gap-1">
                  {Array.from({ length: 16 }).map((_, stepIdx) => {
                    const placed = daw.midiNotes.some((n) => n.midi === key.midi && n.step === stepIdx);
                    const isHead = currentStep === stepIdx;
                    return (
                      <button
                        key={stepIdx}
                        type="button"
                        onClick={() => toggleMidiCell(key.midi, stepIdx)}
                        className={`h-6 rounded border cursor-pointer transition ${
                          placed
                            ? 'bg-cyan-400 border-cyan-200'
                            : isHead
                              ? 'bg-purple-500/25 border-purple-400/50'
                              : 'bg-[var(--bg-midnight)] border-[var(--border-subtle)] hover:border-cyan-400/40'
                        }`}
                        aria-label={`MIDI ${key.label} step ${stepIdx + 1}`}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
