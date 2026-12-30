import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  Disc3,
  Film,
  Layers,
  Music2,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { resolveMediaUrl } from '../api/client';
import { audioEngine } from '../audio/engine';
import { useStudio } from '../context/StudioContext';
import { EmptyStateCard, OriginBadge } from '../components/StudioPrimitives';
import type { CreationMode } from '../types';

export const HomeDashboard: React.FC = () => {
  const {
    tracks,
    artists,
    jobs,
    hardware,
    activeMode,
    setActiveMode,
    setActiveWorkspace,
    setActiveTrack,
  } = useStudio();

  const [quickPrompt, setQuickPrompt] = useState('');

  const launchMode = (mode: CreationMode, promptText?: string) => {
    setActiveMode(mode);
    if (promptText && promptText.trim()) {
      sessionStorage.setItem('mx13_quick_prompt', promptText.trim());
    }
    setActiveWorkspace(mode === 'video_only' ? 'video-studio' : 'music-generator');
  };

  const handleQuickCreate = (e: React.FormEvent) => {
    e.preventDefault();
    launchMode(activeMode, quickPrompt);
  };

  const modes: { id: CreationMode; title: string; subtitle: string; icon: React.ComponentType<{ className?: string }>; accent: string }[] = [
    {
      id: 'song_video',
      title: 'Song + Video',
      subtitle: 'Compose audio and lyric-synced video in one session',
      icon: Sparkles,
      accent: 'text-[var(--accent-cyan)]',
    },
    {
      id: 'song_only',
      title: 'Song Only',
      subtitle: 'Generate, record, mix, master, and export stems',
      icon: Music2,
      accent: 'text-[var(--accent-gold)]',
    },
    {
      id: 'video_only',
      title: 'Video Only',
      subtitle: 'Direct storyboards and visualizers for any track',
      icon: Film,
      accent: 'text-[var(--accent-purple)]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Focused Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
        <div>
          <h1 className="font-display text-2xl font-bold">MX13 Music Studios &amp; Distribution</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Leave the outdated behind. Licensed AI music production — song and video together, and you own it all.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveWorkspace('daw')}
            className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs"
          >
            <Layers className="h-3.5 w-3.5 text-[var(--accent-cyan)]" />
            Open DAW
          </button>
          <button
            type="button"
            onClick={() => setActiveWorkspace('distribution')}
            className="mx-btn-gold inline-flex items-center gap-1.5 text-xs"
          >
            <Disc3 className="h-3.5 w-3.5" />
            New Release
          </button>
        </div>
      </div>

      {/* Prompt-First Quick-Create Hero & Ownership Promises */}
      <section className="mx-panel rounded-2xl p-4 sm:p-5 space-y-3.5 border border-[var(--border-strong)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {modes.map((m) => {
              const Icon = m.icon;
              const selected = activeMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setActiveMode(m.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition ${
                    selected
                      ? 'bg-[var(--accent-cyan)] text-[#090B10]'
                      : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {m.title}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 text-emerald-300 font-medium">
              <ShieldCheck className="h-3 w-3" /> Licensed models · Own everything · No download caps
            </span>
            <span className="hidden md:inline font-mono-tech text-[10px] text-[var(--accent-gold)]">
              Rollover credits · Packs never expire
            </span>
          </div>
        </div>

        <form onSubmit={handleQuickCreate} className="flex flex-col sm:flex-row gap-2.5">
          <input
            value={quickPrompt}
            onChange={(e) => setQuickPrompt(e.target.value)}
            placeholder={
              activeMode === 'video_only'
                ? 'Describe your music video concept, camera mood, or visual story...'
                : activeMode === 'song_only'
                  ? 'Describe the song, genre, mood, or paste opening lyrics...'
                  : 'Describe your song + vertical music video idea in one prompt...'
            }
            className="mx-input flex-1 text-sm py-2.5"
            aria-label="Quick creation prompt"
          />
          <button
            type="submit"
            className="mx-btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold shrink-0"
          >
            <Sparkles className="h-4 w-4" />
            Create {activeMode === 'song_video' ? 'Song + Video' : activeMode === 'song_only' ? 'Song' : 'Video'}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </form>
      </section>

      {/* Three Equal Creation Modes */}
      <section aria-label="Creation modes" className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {modes.map((m) => {
          const Icon = m.icon;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => launchMode(m.id, quickPrompt)}
              className="mx-panel rounded-xl p-4 text-left transition hover:border-[var(--border-strong)] cursor-pointer flex items-start gap-3.5"
            >
              <div className="rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-subtle)] p-2.5 shrink-0">
                <Icon className={`h-5 w-5 ${m.accent}`} />
              </div>
              <div className="min-w-0">
                <div className="font-display text-sm font-semibold">{m.title}</div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{m.subtitle}</p>
              </div>
            </button>
          );
        })}
      </section>

      {/* Main Split: Recent Projects + Active Production Jobs */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Recent Projects / Tracks */}
        <section className="mx-panel rounded-xl p-4 lg:col-span-8 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold">Recent Projects &amp; Masters</h2>
            <button
              type="button"
              onClick={() => setActiveWorkspace('project-library')}
              className="text-xs text-[var(--accent-cyan)] hover:underline cursor-pointer"
            >
              View Catalogue →
            </button>
          </div>
          {tracks.length === 0 ? (
            <EmptyStateCard
              icon={Music2}
              title="No tracks in your studio yet"
              description="Start with Song + Video, Song Only, or drop an existing WAV/MP3 straight onto the studio canvas."
              primaryLabel="Generate First Track"
              onPrimary={() => launchMode('song_video')}
              secondaryLabel="Open DAW"
              onSecondary={() => setActiveWorkspace('daw')}
            />
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {tracks.slice(0, 6).map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={resolveMediaUrl(t.cover_url)}
                      alt={t.title}
                      className="h-10 w-10 rounded-lg object-cover border border-[var(--border-subtle)]"
                    />
                    <div className="min-w-0">
                      <div className="truncate font-medium text-sm">{t.title}</div>
                      <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                        <span>{t.artist_name || 'MX13 Studio'}</span>
                        <span>·</span>
                        <span className="font-mono-tech tabular-nums">{t.bpm} BPM · {t.musical_key}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="hidden md:inline-flex items-center gap-1 rounded-md bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 font-mono-tech text-[10px] text-emerald-300">
                      <ShieldCheck className="h-2.5 w-2.5" /> OWNED
                    </span>
                    <OriginBadge origin={t.generation_source} compact className="hidden sm:inline-flex" />
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTrack(t);
                        audioEngine.togglePlay(t);
                      }}
                      className="mx-btn-ghost p-1.5"
                      aria-label={`Play ${t.title}`}
                    >
                      <Play className="h-3.5 w-3.5 text-[var(--accent-cyan)]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTrack(t);
                        sessionStorage.setItem('mx13_remix_track_id', t.id);
                        setActiveMode('song_only');
                        setActiveWorkspace('music-generator');
                      }}
                      className="mx-btn-ghost px-2 py-1 text-[11px]"
                      title="Remix this track in AI Music Generator"
                    >
                      Remix
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTrack(t);
                        setActiveWorkspace('daw');
                      }}
                      className="mx-btn-ghost px-2 py-1 text-[11px]"
                    >
                      DAW
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Active Production Jobs & Studio Status */}
        <section className="mx-panel rounded-xl p-4 lg:col-span-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold">Active Production Jobs</h2>
            <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">{jobs.length} total</span>
          </div>
          {jobs.length === 0 ? (
            <div className="rounded-lg bg-[var(--bg-midnight)] border border-[var(--border-subtle)] p-4 text-xs text-[var(--text-secondary)]">
              No active render or generation jobs. Start a session in AI Music Generator or Mixing &amp; Mastering.
            </div>
          ) : (
            <div className="space-y-2">
              {jobs.slice(0, 4).map((j) => (
                <div key={j.id} className="rounded-lg bg-[var(--bg-midnight)] border border-[var(--border-subtle)] p-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium truncate">{j.title}</span>
                    <span className="font-mono-tech text-[10px] uppercase text-[var(--accent-cyan)]">{j.status}</span>
                  </div>
                  <div className="mt-1.5 h-1 rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                    <div className="h-full bg-[var(--accent-cyan)]" style={{ width: `${j.progress || 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="border-t border-[var(--border-subtle)] pt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5"><Activity className="h-3.5 w-3.5 text-emerald-400" /> Local Compute</span>
              <span className="font-mono-tech text-[11px]">{hardware?.cpu_cores ?? 8} cores</span>
            </div>
            <div className="flex items-center justify-between text-[var(--text-secondary)]">
              <span>Artists on Roster</span>
              <span className="font-mono-tech text-[11px]">{artists.length}</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveWorkspace('artist-forge')}
              className="mx-btn-ghost w-full inline-flex items-center justify-center gap-1.5 text-xs mt-1"
            >
              <Plus className="h-3.5 w-3.5" /> New Artist Profile
            </button>
          </div>
        </section>
      </div>

      {/* Album Artwork Gallery & Recent Releases */}
      <section className="mx-panel rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold">Album Artwork Gallery &amp; Recent Releases</h2>
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => setActiveWorkspace('artwork-studio')}
              className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer inline-flex items-center gap-1"
            >
              <Wand2 className="h-3.5 w-3.5" /> Artwork Studio
            </button>
            <button
              type="button"
              onClick={() => setActiveWorkspace('distribution')}
              className="text-[var(--accent-gold)] hover:underline cursor-pointer"
            >
              Distribution →
            </button>
          </div>
        </div>
        {tracks.length === 0 ? (
          <EmptyStateCard
            icon={Wand2}
            title="Album artwork appears as you create"
            description="Generated tracks and uploaded masters automatically showcase their cover art here."
            primaryLabel="Open Artwork Studio"
            onPrimary={() => setActiveWorkspace('artwork-studio')}
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {tracks.slice(0, 6).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTrack(t);
                  audioEngine.loadTrack(t, true);
                }}
                className="group rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-midnight)] p-2 text-left transition hover:border-[var(--accent-cyan)] cursor-pointer"
              >
                <div className="aspect-square overflow-hidden rounded-md mb-2">
                  <img
                    src={resolveMediaUrl(t.cover_url)}
                    alt={t.title}
                    className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                  />
                </div>
                <div className="truncate text-xs font-semibold">{t.title}</div>
                <div className="truncate text-[10px] text-[var(--text-muted)]">{t.genre}</div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
