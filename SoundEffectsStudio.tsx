import React, { useCallback, useEffect, useState } from 'react';
import {
  Layers,
  Play,
  Plus,
  Sparkles,
  Volume2,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { audioEngine } from '../audio/engine';
import { WaveformCanvas } from '../components/WaveformCanvas';
import { useStudio } from '../context/StudioContext';

type SfxPresetId = 'riser' | 'impact' | 'laser' | 'thunder' | 'vinyl' | 'glitch';

interface SoundEffectRecord {
  id: string;
  title: string;
  category: string;
  prompt: string;
  duration_sec: number;
  generation_source: string;
  created_at?: string;
}

const SFX_PADS: {
  id: SfxPresetId;
  label: string;
  category: string;
  color: string;
  desc: string;
}[] = [
  { id: 'riser', label: 'Cyber Riser', category: 'Transition Riser', color: '#00E5FF', desc: '1.2s sawtooth pitch sweep up' },
  { id: 'impact', label: 'Sub Impact', category: 'Cinematic Impact', color: '#F5B700', desc: 'Deep 160Hz→28Hz boom + burst' },
  { id: 'laser', label: 'Plasma Laser', category: 'Sci-Fi FX', color: '#9B5CFF', desc: 'Sharp square-wave zap sweep' },
  { id: 'thunder', label: 'Dark Thunder', category: 'Atmosphere', color: '#10B981', desc: 'Low-rumble filtered storm noise' },
  { id: 'vinyl', label: 'Vinyl Crackle', category: 'Lo-Fi Texture', color: '#F43F5E', desc: 'Warm analog dust & crackle' },
  { id: 'glitch', label: 'Data Glitch', category: 'Digital Stutter', color: '#38BDF8', desc: 'Rapid quantized synth arpeggio burst' },
];

const SFX_TAGS = ['Cinematic Impact', 'Transition Riser', 'Sci-Fi FX', 'Atmosphere', 'Foley', 'UI / Game', 'Lo-Fi Texture'];

function inferPreset(category: string, title: string): SfxPresetId {
  const s = `${category} ${title}`.toLowerCase();
  if (s.includes('riser') || s.includes('sweep')) return 'riser';
  if (s.includes('laser') || s.includes('sci')) return 'laser';
  if (s.includes('thunder') || s.includes('storm') || s.includes('atmo')) return 'thunder';
  if (s.includes('vinyl') || s.includes('lo-fi')) return 'vinyl';
  if (s.includes('glitch') || s.includes('stutter')) return 'glitch';
  return 'impact';
}

export const SoundEffectsStudio: React.FC = () => {
  const { setActiveWorkspace, notify } = useStudio();

  const [sfxList, setSfxList] = useState<SoundEffectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [activePad, setActivePad] = useState<SfxPresetId | null>(null);

  const [title, setTitle] = useState('Sector 13 Titanium Drop');
  const [category, setCategory] = useState('Cinematic Impact');
  const [prompt, setPrompt] = useState('Heavy sub-bass drop with metallic clang and dark reverb tail');
  const [durationSec, setDurationSec] = useState(2.5);
  const [tags, setTags] = useState<string[]>(['Cinematic Impact']);
  const [creating, setCreating] = useState(false);

  const loadSfx = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ sfx: SoundEffectRecord[] }>('/api/v1/studio/sfx');
      setSfxList(res.sfx || []);
    } catch {
      setSfxList([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSfx();
  }, [loadSfx]);

  const triggerPad = (preset: SfxPresetId) => {
    audioEngine.playSfxPreset(preset);
    setActivePad(preset);
    window.setTimeout(() => {
      setActivePad((curr) => (curr === preset ? null : curr));
    }, 900);
  };

  const handleCreateSfx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('Enter a sound effect title.', 'warning');
      return;
    }
    setCreating(true);
    try {
      const res = await apiRequest<{ sfx: SoundEffectRecord }>('/api/v1/studio/sfx', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          category,
          prompt: `${prompt.trim()}${tags.length ? ` [Tags: ${tags.join(', ')}]` : ''}`,
          duration_sec: durationSec,
        }),
      });
      if (res.sfx) {
        setSfxList((prev) => [res.sfx, ...prev]);
        triggerPad(inferPreset(res.sfx.category, res.sfx.title));
        notify(`Synthesized & saved SFX "${res.sfx.title}" (${res.sfx.generation_source})`, 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to create SFX', 'error');
    } finally {
      setCreating(false);
    }
  };

  const sendToDaw = (name: string, dur: number) => {
    const existingRaw = localStorage.getItem('mx13_daw_inbox');
    const inbox: { id: string; track: string; name: string; duration: number; color: string }[] = existingRaw
      ? JSON.parse(existingRaw)
      : [];
    inbox.push({
      id: `sfx_${Date.now()}`,
      track: 'fx',
      name,
      duration: Math.max(1, Math.min(6, Math.round(dur))),
      color: '#F43F5E',
    });
    localStorage.setItem('mx13_daw_inbox', JSON.stringify(inbox));
    notify(`Sent "${name}" to DAW FX lane`, 'success');
    setActiveWorkspace('daw');
  };

  const toggleTag = (t: string) => {
    setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">11 · Sound Effects Studio</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Interactive procedural Web Audio SFX synthesizer, persistent studio library &amp; direct DAW routing.
          </p>
        </div>
        <span className="rounded-full bg-cyan-500/15 border border-cyan-400/35 px-3 py-1 font-mono-tech text-[11px] text-cyan-300">
          REAL-TIME WEB AUDIO SYNTH ENGINE
        </span>
      </div>

      {/* Procedural Web Audio Pad Deck */}
      <section className="mx-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-400" />
            <h2 className="font-display text-base font-bold">Procedural SFX Performance Pads</h2>
          </div>
          <span className="text-xs text-[var(--text-muted)]">Click any pad to trigger live Web Audio synthesis</span>
        </div>

        <WaveformCanvas height={58} barCount={48} playing={activePad !== null} />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {SFX_PADS.map((pad) => {
            const firing = activePad === pad.id;
            return (
              <div
                key={pad.id}
                className={`mx-elevated rounded-xl p-3.5 flex flex-col justify-between transition ${
                  firing ? 'ring-2 ring-cyan-400 scale-[0.98]' : ''
                }`}
                style={{ borderTop: `3px solid ${pad.color}` }}
              >
                <div>
                  <div className="font-display text-sm font-bold" style={{ color: pad.color }}>
                    {pad.label}
                  </div>
                  <div className="mt-1 text-[10px] text-[var(--text-muted)]">{pad.desc}</div>
                </div>
                <div className="mt-3 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => triggerPad(pad.id)}
                    className="mx-btn-primary flex-1 py-1.5 text-[11px] inline-flex items-center justify-center gap-1"
                  >
                    <Play className="h-3 w-3" />
                    Fire
                  </button>
                  <button
                    type="button"
                    onClick={() => sendToDaw(pad.label, 2)}
                    className="mx-btn-ghost p-1.5"
                    title="Send to DAW FX lane"
                  >
                    <Layers className="h-3.5 w-3.5 text-amber-400" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Create Custom SFX + Persistent Library */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <form onSubmit={(e) => void handleCreateSfx(e)} className="mx-panel rounded-2xl p-5 space-y-4 xl:col-span-5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-base font-bold">Synthesize &amp; Save Custom SFX</h2>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">SFX Title</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="mx-input w-full text-xs" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="mx-input w-full text-xs">
                {SFX_TAGS.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Duration ({durationSec}s)</label>
              <input
                type="range"
                min={0.5}
                max={10}
                step={0.5}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="mt-2 w-full accent-amber-400"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs text-[var(--text-secondary)]">Sound Design Prompt</label>
            <textarea
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="mx-input w-full text-xs"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs text-[var(--text-secondary)]">Tags</label>
            <div className="flex flex-wrap gap-1.5">
              {SFX_TAGS.map((t) => {
                const on = tags.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => toggleTag(t)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] cursor-pointer ${
                      on
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/45'
                        : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                    }`}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={creating}
            className="mx-btn-gold w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs"
          >
            <Plus className="h-4 w-4" />
            {creating ? 'Synthesizing WAV...' : 'Generate & Save to SFX Vault'}
          </button>
        </form>

        <section className="mx-panel rounded-2xl p-5 space-y-3 xl:col-span-7">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Volume2 className="h-4 w-4 text-purple-400" />
              <h2 className="font-display text-base font-bold">Persistent SFX Library ({sfxList.length})</h2>
            </div>
          </div>

          {loading ? (
            <p className="text-xs text-[var(--text-muted)]">Loading SFX vault...</p>
          ) : sfxList.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No sound effects saved yet.</p>
          ) : (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {sfxList.map((item) => {
                const preset = inferPreset(item.category, item.title);
                return (
                  <div key={item.id} className="mx-elevated flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold">{item.title}</span>
                        <span className="rounded bg-purple-500/15 px-2 py-0.5 font-mono-tech text-[10px] text-purple-300">
                          {item.category}
                        </span>
                        <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono-tech text-[10px] text-amber-300">
                          {item.generation_source}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs text-[var(--text-secondary)]">{item.prompt}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tech text-[11px] text-cyan-400">{item.duration_sec}s</span>
                      <button
                        type="button"
                        onClick={() => triggerPad(preset)}
                        className="mx-btn-primary inline-flex items-center gap-1 py-1.5 px-3 text-xs"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Play
                      </button>
                      <button
                        type="button"
                        onClick={() => sendToDaw(item.title, item.duration_sec)}
                        className="mx-btn-ghost inline-flex items-center gap-1 py-1.5 px-3 text-xs"
                      >
                        <Layers className="h-3.5 w-3.5 text-amber-400" />
                        To DAW
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
