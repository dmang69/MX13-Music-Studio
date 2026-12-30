import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignLeft,
  BookOpen,
  Clock,
  Pause,
  Play,
  Plus,
  Save,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { audioEngine } from '../audio/engine';
import { useStudio } from '../context/StudioContext';

const STRUCTURE_TAGS = ['[Intro]', '[Verse 1]', '[Pre-Chorus]', '[Chorus]', '[Verse 2]', '[Bridge]', '[Outro]'];

const RHYME_BANK: Record<string, string[]> = {
  night: ['light', 'flight', 'ignite', 'bright', 'midnight', 'satellite', 'sight', 'fight'],
  chrome: ['home', 'throne', 'zone', 'stone', 'alone', 'tone', 'drone', 'known'],
  rain: ['chain', 'vein', 'domain', 'flame', 'name', 'strain', 'signal-gain', 'reign'],
  fire: ['wire', 'higher', 'desire', 'choir', 'spire', 'empire', 'amplifyer'],
  sky: ['high', 'fly', 'amplify', 'collide', 'alibi', 'cry', 'neon-eye'],
  code: ['overload', 'road', 'mode', 'explode', 'glowed', 'strode', 'node'],
  street: ['beat', 'heat', 'concrete', 'heartbeat', 'elite', 'repeat', 'fleet'],
  sound: ['ground', 'bound', 'around', 'found', 'crown', 'underground', 'profound'],
};

function findRhymes(word: string): string[] {
  const clean = word.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return ['ignite', 'neon', 'chrome', 'signal', 'skyline', 'voltage'];
  if (RHYME_BANK[clean]) return RHYME_BANK[clean];
  const suffix2 = clean.slice(-2);
  const suffix3 = clean.slice(-3);
  const pool = Object.values(RHYME_BANK).flat();
  const matched = pool.filter(
    (w) => w !== clean && (w.endsWith(suffix3) || w.endsWith(suffix2))
  );
  if (matched.length > 0) return Array.from(new Set(matched)).slice(0, 10);
  return ['midnight', 'voltage', 'chrome', 'skyline', 'echoes', 'shadow', 'anthem', 'pulse'];
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export const LyricsStudio: React.FC = () => {
  const { tracks, activeTrack, setActiveTrack, refreshAll, notify } = useStudio();
  const [selectedId, setSelectedId] = useState<string>(activeTrack?.id || tracks[0]?.id || '');
  const [lyrics, setLyrics] = useState<string>('');
  const [rhymeInput, setRhymeInput] = useState<string>('night');
  const [saving, setSaving] = useState(false);
  const [audioState, setAudioState] = useState(audioEngine.getState());
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const unsub = audioEngine.subscribe(() => setAudioState(audioEngine.getState()));
    const iv = window.setInterval(() => {
      if (audioEngine.getState().playing) setAudioState(audioEngine.getState());
    }, 250);
    return () => {
      unsub();
      window.clearInterval(iv);
    };
  }, []);

  useEffect(() => {
    if (!selectedId && (activeTrack?.id || tracks[0]?.id)) {
      setSelectedId(activeTrack?.id || tracks[0]?.id || '');
    }
  }, [tracks, activeTrack, selectedId]);

  const track = useMemo(
    () => tracks.find((t) => t.id === selectedId) || activeTrack || tracks[0] || null,
    [tracks, selectedId, activeTrack]
  );

  useEffect(() => {
    if (track) {
      setLyrics(track.lyrics || '');
    }
  }, [track?.id]);

  const sections = useMemo(() => {
    const lines = lyrics.split('\n');
    const found: { tag: string; lineIndex: number; charOffset: number }[] = [];
    let offset = 0;
    lines.forEach((ln, idx) => {
      const trimmed = ln.trim();
      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        found.push({ tag: trimmed, lineIndex: idx, charOffset: offset });
      }
      offset += ln.length + 1;
    });
    return found;
  }, [lyrics]);

  const syncedLines = useMemo(() => {
    const rawLines = lyrics
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('['));
    const totalDur = track?.duration_sec || 60;
    const step = rawLines.length > 0 ? totalDur / rawLines.length : 4;
    return rawLines.map((text, idx) => ({
      text,
      startSec: idx * step,
      endSec: (idx + 1) * step,
    }));
  }, [lyrics, track?.duration_sec]);

  const wordCount = useMemo(
    () => lyrics.split(/\s+/).filter((w) => w && !w.startsWith('[')).length,
    [lyrics]
  );

  const rhymes = useMemo(() => findRhymes(rhymeInput), [rhymeInput]);

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      setLyrics((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${snippet}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = lyrics.slice(0, start) + snippet + lyrics.slice(end);
    setLyrics(next);
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + snippet.length, start + snippet.length);
    });
  };

  const jumpToSection = (charOffset: number) => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(charOffset, charOffset);
    const linesBefore = lyrics.slice(0, charOffset).split('\n').length;
    el.scrollTop = Math.max(0, (linesBefore - 3) * 20);
  };

  const handleSave = async () => {
    if (!track) return;
    setSaving(true);
    try {
      await apiRequest(`/api/v1/studio/tracks/${track.id}`, {
        method: 'PUT',
        body: JSON.stringify({ lyrics }),
      });
      await refreshAll();
      notify(`Saved lyrics for "${track.title}"`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save lyrics', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePlayLine = (startSec: number) => {
    if (!track) return;
    setActiveTrack(track);
    if (audioState.track?.id !== track.id) {
      audioEngine.loadTrack(track, true);
    } else if (!audioState.playing) {
      audioEngine.play();
    }
    audioEngine.seek(startSec);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">04 · Lyrics Studio</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Structured song sections, instant rhyme suggestions, and live timestamped lyric playback sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedId}
            onChange={(e) => {
              setSelectedId(e.target.value);
              const t = tracks.find((tr) => tr.id === e.target.value);
              if (t) setActiveTrack(t);
            }}
            className="mx-input text-xs min-w-[220px]"
            aria-label="Select track for lyrics"
          >
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.bpm} BPM · {t.musical_key})
              </option>
            ))}
          </select>

          <button
            onClick={() => track && audioEngine.togglePlay(track)}
            disabled={!track}
            className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs"
          >
            {audioState.playing && audioState.track?.id === track?.id ? (
              <Pause className="h-3.5 w-3.5 text-cyan-400" />
            ) : (
              <Play className="h-3.5 w-3.5 text-cyan-400" />
            )}
            Audition
          </button>

          <button
            onClick={() => void handleSave()}
            disabled={saving || !track}
            className="mx-btn-primary inline-flex items-center gap-1.5 text-xs"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Lyrics'}
          </button>
        </div>
      </div>

      {track && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-graphite)] px-4 py-2.5 border border-[var(--border-subtle)] text-xs">
          <div className="flex items-center gap-3">
            <span className="font-display font-bold">{track.title}</span>
            <span className="font-mono-tech text-[11px] text-cyan-400">
              {track.bpm} BPM · {track.musical_key} · {track.genre}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
              {wordCount} words · {syncedLines.length} lines
            </span>
            <span className="rounded-full bg-amber-500/15 border border-amber-400/35 px-2 py-0.5 font-mono-tech text-[10px] text-amber-300">
              {track.generation_source}
            </span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Section Jump + Structured Editor */}
        <div className="space-y-4 xl:col-span-7">
          {/* Quick Section Insert Bar */}
          <div className="mx-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-400">
                <AlignLeft className="h-4 w-4" />
                Insert Structure Tag
              </span>
              <div className="flex flex-wrap gap-1.5">
                {STRUCTURE_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => insertAtCursor(`\n${tag}\n`)}
                    className="rounded-lg bg-[var(--bg-midnight)] border border-[var(--border-subtle)] px-2.5 py-1 font-mono-tech text-[11px] text-cyan-300 hover:border-cyan-400/60 cursor-pointer"
                  >
                    + {tag}
                  </button>
                ))}
              </div>
            </div>

            {/* Clickable Section Jump Pills */}
            {sections.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-3">
                <span className="text-[11px] text-[var(--text-muted)] mr-1">Jump to:</span>
                {sections.map((s, idx) => (
                  <button
                    key={`${s.tag}-${idx}`}
                    type="button"
                    onClick={() => jumpToSection(s.charOffset)}
                    className="rounded-full bg-purple-500/15 border border-purple-400/35 px-2.5 py-0.5 font-mono-tech text-[10px] font-semibold text-purple-300 hover:bg-purple-500/25 cursor-pointer"
                  >
                    {s.tag}
                  </button>
                ))}
              </div>
            )}

            <textarea
              ref={textareaRef}
              rows={16}
              value={lyrics}
              onChange={(e) => setLyrics(e.target.value)}
              onSelect={(e) => {
                const el = e.currentTarget;
                const sel = lyrics.slice(el.selectionStart, el.selectionEnd).trim();
                if (sel && !sel.includes(' ') && sel.length <= 20) {
                  setRhymeInput(sel);
                }
              }}
              className="mx-input w-full font-mono-tech text-sm leading-relaxed resize-y"
              placeholder="[Intro]&#10;Write your track lyrics here..."
            />
          </div>
        </div>

        {/* Right: Rhyme Helper + Synced Timestamp Preview */}
        <div className="space-y-6 xl:col-span-5">
          {/* Rhyme Helper */}
          <section className="mx-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <h2 className="font-display text-sm font-bold">Rhyme &amp; Hook Helper</h2>
            </div>
            <div className="flex gap-2">
              <input
                value={rhymeInput}
                onChange={(e) => setRhymeInput(e.target.value)}
                placeholder="Type or highlight a word..."
                className="mx-input flex-1 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const words = lyrics.trim().split(/\s+/).filter((w) => !w.startsWith('['));
                  if (words.length > 0) setRhymeInput(words[words.length - 1]);
                }}
                className="mx-btn-ghost text-xs inline-flex items-center gap-1"
                title="Use last word in lyrics"
              >
                <Wand2 className="h-3.5 w-3.5 text-purple-400" />
                Last Word
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {rhymes.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => insertAtCursor(` ${w}`)}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-midnight)] border border-amber-400/35 px-3 py-1 text-xs text-amber-300 hover:bg-amber-400/15 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  {w}
                </button>
              ))}
            </div>
          </section>

          {/* Synced-Lyric Timestamp Preview */}
          <section className="mx-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-cyan-400" />
                <h2 className="font-display text-sm font-bold">Synced-Lyric Timestamp Preview</h2>
              </div>
              <span className="font-mono-tech text-[11px] text-cyan-400">
                {fmtSec(audioState.currentTime)} / {fmtSec(track?.duration_sec || 0)}
              </span>
            </div>

            {syncedLines.length === 0 ? (
              <div className="rounded-xl bg-[var(--bg-midnight)] p-4 text-xs text-[var(--text-muted)]">
                <BookOpen className="mb-1.5 h-4 w-4 opacity-50" />
                Add lyric lines on the left to preview live timecoded captions for Music Video Studio.
              </div>
            ) : (
              <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
                {syncedLines.map((line, idx) => {
                  const isActive =
                    audioState.track?.id === track?.id &&
                    audioState.currentTime >= line.startSec &&
                    audioState.currentTime < line.endSec;
                  return (
                    <button
                      key={`${idx}-${line.startSec}`}
                      type="button"
                      onClick={() => handlePlayLine(line.startSec)}
                      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-xs transition cursor-pointer ${
                        isActive
                          ? 'border-cyan-400 bg-cyan-500/15 text-white'
                          : 'mx-elevated text-[var(--text-secondary)] hover:border-cyan-400/40'
                      }`}
                    >
                      <span className="font-mono-tech text-[10px] text-amber-400 shrink-0">
                        {fmtSec(line.startSec)}
                      </span>
                      <span className="flex-1 truncate font-medium">{line.text}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
