import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ListMusic,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Sliders,
  Volume2,
} from 'lucide-react';
import { audioEngine } from '../audio/engine';
import { resolveMediaUrl } from '../api/client';
import { WaveformCanvas } from './WaveformCanvas';
import { OriginBadge } from './StudioPrimitives';
import type { Track, WorkspaceId } from '../types';

interface PersistentPlayerProps {
  tracks: Track[];
  onNavigate: (id: WorkspaceId) => void;
  simple?: boolean;
}

function fmt(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export const PersistentPlayer: React.FC<PersistentPlayerProps> = ({ tracks, onNavigate, simple = false }) => {
  const [state, setState] = useState(audioEngine.getState());
  const [showStems, setShowStems] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [repeat, setRepeat] = useState(false);

  useEffect(() => {
    const unsub = audioEngine.subscribe(() => setState(audioEngine.getState()));
    const timer = window.setInterval(() => {
      const s = audioEngine.getState();
      if (s.playing) {
        if (repeat && s.duration > 0 && s.currentTime >= s.duration - 0.35) {
          audioEngine.seek(0);
        }
        setState(s);
      }
    }, 300);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, [repeat]);

  const track = state.track || tracks[0] || null;
  if (!track) return null;

  const currentIdx = tracks.findIndex((t) => t.id === track.id);
  const stepTrack = (delta: number) => {
    if (tracks.length === 0) return;
    const next = tracks[(currentIdx + delta + tracks.length) % tracks.length];
    if (next) audioEngine.loadTrack(next, true);
  };

  return (
    <footer
      className="fixed bottom-0 left-0 right-0 z-40 min-h-[72px] border-t border-[var(--border-subtle)] bg-[var(--bg-midnight)]/95 backdrop-blur-xl px-4 py-2.5 text-[var(--text-primary)] flex flex-col justify-center"
      role="region"
      aria-label="Persistent music player"
    >
      {/* Expandable Mini-Player Visualizer Panel */}
      {expanded && (
        <div className="mx-auto mb-3 max-w-[1440px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-midnight)] p-4 flex flex-col md:flex-row items-center gap-4">
          <img
            src={resolveMediaUrl(track.cover_url || track.cover_art_url)}
            alt={track.title}
            className="h-20 w-20 rounded-lg object-cover border border-[var(--border-subtle)]"
          />
          <div className="flex-1 w-full space-y-2">
            <div className="flex items-center justify-between text-xs">
              <div>
                <span className="font-display font-bold text-sm">{track.title}</span>
                <span className="ml-2 text-[var(--text-secondary)]">{track.artist_name || 'MX13 Artist'}</span>
              </div>
              <span className="font-mono-tech text-[11px] text-[var(--accent-gold)]">
                {track.genre} · {track.bpm} BPM · {track.musical_key}
              </span>
            </div>
            <WaveformCanvas height={48} barCount={64} playing={state.playing} accent="#06D6F0" />
          </div>
        </div>
      )}

      {/* Playback Queue Popover */}
      {showQueue && (
        <div className="absolute bottom-full right-4 mb-2 w-80 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-3.5 shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-display text-xs font-semibold uppercase tracking-wider text-[var(--accent-cyan)]">
              Playback Queue ({tracks.length})
            </span>
            <button onClick={() => setShowQueue(false)} className="text-[11px] text-[var(--text-muted)] cursor-pointer">
              Close
            </button>
          </div>
          <div className="max-h-56 overflow-y-auto space-y-1">
            {tracks.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  audioEngine.loadTrack(t, true);
                  setShowQueue(false);
                }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs cursor-pointer ${
                  t.id === track.id ? 'bg-cyan-500/15 text-[var(--accent-cyan)]' : 'hover:bg-[var(--bg-elevated)]'
                }`}
              >
                <img src={resolveMediaUrl(t.cover_url || t.cover_art_url)} alt={t.title} className="h-7 w-7 rounded object-cover" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{t.title}</div>
                  <div className="truncate text-[10px] text-[var(--text-muted)]">{t.artist_name || t.genre}</div>
                </div>
                <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">{t.bpm}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Quick Stem Mixer Popover */}
      {!simple && showStems && (
        <div className="absolute bottom-full right-4 mb-2 w-80 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-3.5 shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-display text-xs font-semibold uppercase tracking-wider text-[var(--accent-cyan)]">
              Live 4-Stem Quick Mixer
            </span>
            <button
              onClick={() => {
                setShowStems(false);
                onNavigate('mixing-mastering');
              }}
              className="text-xs text-[var(--accent-gold)] hover:underline cursor-pointer"
            >
              Open Console →
            </button>
          </div>
          <div className="space-y-2">
            {state.stems.map((s) => (
              <div key={s.id} className="flex items-center gap-2 text-xs">
                <span className="w-24 truncate text-[var(--text-secondary)]">{s.name}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={s.volume}
                  onChange={(e) => audioEngine.updateStem(s.id, { volume: Number(e.target.value) })}
                  className="flex-1 accent-cyan-400"
                />
                <button
                  onClick={() => audioEngine.updateStem(s.id, { mute: !s.mute })}
                  className={`rounded px-1.5 py-0.5 font-mono-tech text-[10px] cursor-pointer ${
                    s.mute ? 'bg-rose-500 text-white' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  M
                </button>
                <button
                  onClick={() => audioEngine.updateStem(s.id, { solo: !s.solo })}
                  className={`rounded px-1.5 py-0.5 font-mono-tech text-[10px] cursor-pointer ${
                    s.solo ? 'bg-amber-400 text-black' : 'bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
                  }`}
                >
                  S
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {state.playbackError && <p className="text-xs text-[var(--accent-rose)]" role="status">{state.playbackError}</p>}
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <img
            src={resolveMediaUrl(track.cover_url || track.cover_art_url)}
            alt={track.title}
            className="h-10 w-10 rounded-lg object-cover border border-[var(--border-subtle)]"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-display text-sm font-semibold">{track.title}</span>
              {simple ? <span className="muted text-xs">{track.generation_source === "DEMO_SYNTH_PREVIEW" ? "Preview sketch" : track.generation_source === "USER_UPLOAD" ? "Recording" : "AI audio"}</span> : <OriginBadge origin={track.generation_source} compact className="hidden sm:inline-flex" />}
            </div>
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <span className="truncate">{track.artist_name || 'MX13 Artist'}</span>
              <span>·</span>
              {!simple && <span className="font-mono-tech text-[11px] text-[var(--accent-cyan)]">{track.bpm} BPM · {track.musical_key}</span>}
            </div>
          </div>
        </div>

        <div className="flex flex-1 max-w-xl flex-col items-center gap-1">
          <div className="flex items-center gap-3">
            <button
              onClick={() => stepTrack(-1)}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Previous track"
            >
              <SkipBack className="h-4 w-4" />
            </button>
            <button
              onClick={() => audioEngine.togglePlay(track)}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent-cyan)] player-play font-bold cursor-pointer hover:opacity-90"
              aria-label={state.playing ? 'Pause' : 'Play'}
            >
              {state.playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
            </button>
            <button
              onClick={() => stepTrack(1)}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Next track"
            >
              <SkipForward className="h-4 w-4" />
            </button>
            <button
              onClick={() => setRepeat((v) => !v)}
              className={`cursor-pointer ${repeat ? 'text-[var(--accent-gold)]' : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'}`}
              aria-label="Toggle repeat"
              title="Repeat track"
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex w-full items-center gap-2">
            <span className="font-mono-tech text-[11px] text-[var(--text-muted)] w-9 text-right tabular-nums">
              {fmt(state.currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={state.duration || 180}
              step={1}
              value={state.currentTime}
              onChange={(e) => audioEngine.seek(Number(e.target.value))}
              className="flex-1 accent-cyan-400 h-1"
              aria-label="Playback position"
            />
            <span className="font-mono-tech text-[11px] text-[var(--text-muted)] w-9 tabular-nums">
              {fmt(state.duration)}
            </span>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2">
          <button
            onClick={() => {
              setShowQueue((v) => !v);
              setShowStems(false);
            }}
            className={`mx-btn-ghost p-1.5 ${showQueue ? 'border-[var(--accent-cyan)] text-[var(--accent-cyan)]' : ''}`}
            title="Playback queue"
            aria-label="Playback queue"
          >
            <ListMusic className="h-4 w-4" />
          </button>
          {!simple && <button
            onClick={() => {
              setShowStems((v) => !v);
              setShowQueue(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border cursor-pointer ${
              showStems
                ? 'border-[var(--accent-cyan)] bg-cyan-500/10 text-[var(--accent-cyan)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            Stems
          </button>}
          <div className="flex items-center gap-1.5">
            <Volume2 className="h-4 w-4 text-[var(--text-muted)]" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={state.masterVolume}
              onChange={(e) => audioEngine.setMasterVolume(Number(e.target.value))}
              className="w-20 accent-cyan-400"
              aria-label="Master volume"
            />
          </div>
          <button
            onClick={() => setExpanded((v) => !v)}
            className="mx-btn-ghost p-1.5"
            title={expanded ? 'Collapse mini-player' : 'Expand visualizer mini-player'}
            aria-label="Toggle expanded player"
          >
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </footer>
  );
};
