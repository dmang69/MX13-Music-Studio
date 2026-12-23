import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clapperboard,
  Download,
  Film,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Subtitles,
  Wand2,
} from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../api/client';
import { audioEngine } from '../audio/engine';
import { VideoStageCanvas } from '../components/VideoStageCanvas';
import { useStudio } from '../context/StudioContext';
import type { VideoProject, VideoScene } from '../types';

const ASPECTS: { id: '9:16' | '16:9' | '1:1'; label: string; desc: string }[] = [
  { id: '9:16', label: '9:16', desc: 'TikTok / Reels / Shorts' },
  { id: '16:9', label: '16:9', desc: 'YouTube / Cinema' },
  { id: '1:1', label: '1:1', desc: 'Social Feed' },
];

const RESOLUTIONS: ('720p' | '1080p' | '4K')[] = ['720p', '1080p', '4K'];

const CAMERAS = [
  'Wide anamorphic drone push-in',
  'Steadicam tracking close-up',
  'Dynamic crane orbit synced to downbeat',
  'Handheld gritty performance shot',
  'Macro slow-motion lighting transition',
  'High-altitude silhouette pull-back',
];

const TRANSITIONS = ['Cut on Beat', 'Crossfade', 'Glitch Flash', 'Whip Pan Blur', 'Light Leak'];
const FILTERS = ['cinematic', 'neon', 'noir', 'gold'];

interface BackendScene {
  index: number;
  section?: string;
  lyric_cue?: string;
  lyric_line?: string;
  prompt?: string;
  camera?: string;
  transition?: string;
  filter?: string;
  duration_sec?: number;
  status?: string;
  approved?: boolean;
  revision?: number;
}

export const MusicVideoStudio: React.FC = () => {
  const { videos, tracks, artists, activeTrack, setActiveTrack, refreshAll, notify } = useStudio();

  const [selectedVideoId, setSelectedVideoId] = useState<string>(videos[0]?.id || '');
  const [aspect, setAspect] = useState<'9:16' | '16:9' | '1:1'>('16:9');
  const [resolution, setResolution] = useState<'720p' | '1080p' | '4K'>('1080p');
  const [camera, setCamera] = useState(CAMERAS[0]);
  const [transition, setTransition] = useState(TRANSITIONS[0]);
  const [filter, setFilter] = useState<string>('cinematic');
  const [showSubtitles, setShowSubtitles] = useState<boolean>(true);
  const [lipSync, setLipSync] = useState<boolean>(true);
  const [greenScreen, setGreenScreen] = useState<boolean>(false);

  const [scenes, setScenes] = useState<BackendScene[]>([]);
  const [regenIdx, setRegenIdx] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [renderingMp4, setRenderingMp4] = useState(false);
  const [renderedMp4, setRenderedMp4] = useState<{
    filename: string;
    resolution: string;
    size_bytes: number;
    download_url: string;
  } | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [audioState, setAudioState] = useState(audioEngine.getState());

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
    const quickPrompt = sessionStorage.getItem('mx13_quick_prompt');
    if (quickPrompt) {
      setNewTitle(quickPrompt.slice(0, 80));
      sessionStorage.removeItem('mx13_quick_prompt');
    }
  }, []);

  useEffect(() => {
    if (!selectedVideoId && videos.length > 0) {
      setSelectedVideoId(videos[0].id);
    }
  }, [videos, selectedVideoId]);

  const currentVideo = useMemo(
    () => videos.find((v) => v.id === selectedVideoId) || videos[0] || null,
    [videos, selectedVideoId]
  );

  useEffect(() => {
    if (!currentVideo) return;
    if (currentVideo.aspect_ratio === '9:16' || currentVideo.aspect_ratio === '16:9' || currentVideo.aspect_ratio === '1:1') {
      setAspect(currentVideo.aspect_ratio);
    }
    const rawScenes = (currentVideo.scenes || []) as unknown as BackendScene[];
    setScenes(
      rawScenes.map((s, idx) => ({
        index: typeof s.index === 'number' ? s.index : idx,
        section: s.section || `Scene ${idx + 1}`,
        lyric_cue: s.lyric_cue || s.lyric_line || '',
        lyric_line: s.lyric_line || s.lyric_cue || '',
        prompt: s.prompt || '',
        camera: s.camera || CAMERAS[idx % CAMERAS.length],
        transition: s.transition || transition,
        filter: s.filter || filter,
        duration_sec: s.duration_sec || 14,
        status: s.status || 'ready',
        approved: Boolean(s.approved),
        revision: s.revision || 1,
      }))
    );
  }, [currentVideo?.id]);

  const linkedTrack = useMemo(
    () => tracks.find((t) => t.id === currentVideo?.track_id) || activeTrack || tracks[0] || null,
    [tracks, currentVideo?.track_id, activeTrack]
  );

  const linkedArtist = useMemo(
    () => artists.find((a) => a.id === (currentVideo?.artist_id || linkedTrack?.artist_id)) || artists[0] || null,
    [artists, currentVideo?.artist_id, linkedTrack?.artist_id]
  );

  const stageAvatar = useMemo(() => {
    const n = (linkedArtist?.name || '').toLowerCase();
    if (n.includes('kaelen')) return '/assets/album-midnight-frequency.png';
    if (n.includes('nora')) return '/assets/album-glass-cedar.png';
    if (n.includes('vespera')) return '/assets/album-sub-bass-meridian.png';
    if (n.includes('elena')) return '/assets/studio-console.png';
    if (n.includes('collective')) return '/assets/artist-studio-collective.png';
    return '/assets/album-rabbit-holes.png';
  }, [linkedArtist?.name]);

  const stageVideoObj: VideoProject | null = useMemo(() => {
    if (!currentVideo) return null;
    const mappedScenes: VideoScene[] = scenes.map((s, idx) => ({
      index: idx,
      section: s.section || `Scene ${idx + 1}`,
      lyric_line: s.lyric_line || s.lyric_cue || '',
      prompt: s.prompt || '',
      camera: s.camera || camera,
      transition: s.transition || transition,
      filter: s.filter || filter,
      duration_sec: s.duration_sec || 14,
      status: s.status || 'ready',
      approved: Boolean(s.approved),
    }));
    return {
      ...currentVideo,
      aspect_ratio: aspect,
      resolution,
      lip_sync: lipSync,
      subtitles_enabled: showSubtitles,
      green_screen_mode: greenScreen,
      scenes: mappedScenes,
    };
  }, [currentVideo, scenes, aspect, resolution, lipSync, showSubtitles, greenScreen, camera, transition, filter]);

  const handleSaveVideo = async () => {
    if (!currentVideo) return;
    setSaving(true);
    try {
      await apiRequest(`/api/v1/studio/videos/${currentVideo.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          aspect_ratio: aspect,
          style: `${filter} · ${resolution} · ${transition}${lipSync ? ' · Lip-Sync' : ''}${greenScreen ? ' · ChromaKey' : ''}`,
          scenes,
        }),
      });
      await refreshAll();
      notify(`Saved storyboard & stage settings for "${currentVideo.title}"`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not save video project', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateVideo = async () => {
    const titleVal = newTitle.trim() || `${linkedTrack?.title || 'MX13 Session'} — Music Video`;
    setCreating(true);
    try {
      const res = await apiRequest<{ video: VideoProject }>('/api/v1/studio/videos', {
        method: 'POST',
        body: JSON.stringify({
          title: titleVal,
          track_id: linkedTrack?.id || null,
          artist_id: linkedArtist?.id || null,
          concept: linkedTrack?.prompt || 'Cinematic MX13 music video treatment',
          aspect_ratio: aspect,
          style: `${filter} / ${resolution}`,
        }),
      });
      await refreshAll();
      if (res.video) setSelectedVideoId(res.video.id);
      setNewTitle('');
      notify(`Created video storyboard "${titleVal}"`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not create video project', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleRegenerateScene = async (sceneIndex: number) => {
    if (!currentVideo) return;
    const sc = scenes[sceneIndex];
    if (!sc) return;
    setRegenIdx(sceneIndex);
    try {
      const res = await apiRequest<{
        video: VideoProject;
        scene: BackendScene;
        generation_source: string;
        disclosure: string;
      }>(`/api/v1/studio/videos/${currentVideo.id}/scenes/${sceneIndex}/regenerate`, {
        method: 'POST',
        body: JSON.stringify({
          prompt_override: sc.prompt || undefined,
          camera: sc.camera || camera,
          duration_sec: sc.duration_sec || 14,
        }),
      });
      if (res.scene) {
        setScenes((prev) =>
          prev.map((item, idx) =>
            idx === sceneIndex
              ? {
                  ...item,
                  ...res.scene,
                  lyric_line: res.scene.lyric_cue || item.lyric_line,
                }
              : item
          )
        );
      }
      await refreshAll();
      notify(
        `Regenerated Scene ${sceneIndex + 1} (${sc.section}) only — v${res.scene?.revision || 2} (${res.generation_source})`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Scene regeneration failed', 'error');
    } finally {
      setRegenIdx(null);
    }
  };

  const toggleSceneApproval = (idx: number) => {
    setScenes((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, approved: !s.approved } : s))
    );
  };

  const updateSceneField = (idx: number, patch: Partial<BackendScene>) => {
    setScenes((prev) => prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)));
  };

  const approvedCount = scenes.filter((s) => s.approved).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">09 · Music Video Studio</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Lyric-synced live stage preview, aspect ratio &amp; filter director controls, and per-scene storyboard regeneration.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedVideoId}
            onChange={(e) => setSelectedVideoId(e.target.value)}
            className="mx-input text-xs min-w-[220px]"
            aria-label="Select video project"
          >
            {videos.map((v) => (
              <option key={v.id} value={v.id}>{v.title}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleSaveVideo()}
            disabled={saving || !currentVideo}
            className="mx-btn-primary inline-flex items-center gap-1.5 text-xs"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Storyboard'}
          </button>
          <button
            type="button"
            disabled={renderingMp4 || !currentVideo}
            onClick={async () => {
              if (!currentVideo) return;
              setRenderingMp4(true);
              try {
                const res = await apiRequest<{
                  filename: string;
                  resolution: string;
                  size_bytes: number;
                  download_url: string;
                }>(`/api/v1/studio/videos/${currentVideo.id}/render-mp4`, {
                  method: 'POST',
                  body: JSON.stringify({ aspect_ratio: aspect }),
                });
                setRenderedMp4(res);
                notify(`Rendered real MP4 music video (${res.resolution}, ${(res.size_bytes / 1024).toFixed(0)} KB)`, 'success');
              } catch (err: unknown) {
                notify(err instanceof Error ? err.message : 'MP4 render failed', 'error');
              } finally {
                setRenderingMp4(false);
              }
            }}
            className="mx-btn-gold inline-flex items-center gap-1.5 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            {renderingMp4 ? 'Rendering MP4...' : `Render MP4 (${aspect})`}
          </button>
        </div>
      </div>

      {renderedMp4 && (
        <div className="mx-panel rounded-2xl p-4 border border-emerald-500/40 bg-emerald-500/10 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 text-xs">
            <div className="font-display font-bold text-emerald-300">
              MP4 Music Video Ready ({renderedMp4.resolution} · H.264/AAC · {(renderedMp4.size_bytes / 1024).toFixed(0)} KB)
            </div>
            <video
              controls
              className="max-h-52 rounded-lg border border-emerald-500/30 bg-black mt-2"
              src={resolveMediaUrl(renderedMp4.download_url)}
            />
          </div>
          <a
            href={resolveMediaUrl(renderedMp4.download_url)}
            download={renderedMp4.filename}
            className="mx-btn-primary inline-flex items-center gap-1.5 text-xs shrink-0"
          >
            <Download className="h-3.5 w-3.5" /> Download {renderedMp4.filename}
          </a>
        </div>
      )}

      {/* Honest Generation Source Disclosure */}
      {currentVideo && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-graphite)] px-4 py-2.5 border border-[var(--border-subtle)] text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span className="font-semibold">{currentVideo.title}</span>
            <span className="rounded-full bg-amber-500/15 border border-amber-400/35 px-2 py-0.5 font-mono-tech text-[10px] text-amber-300">
              {currentVideo.generation_source}
            </span>
          </div>
          <span className="text-[11px] text-[var(--text-muted)] truncate max-w-xl">
            {currentVideo.disclosure}
          </span>
        </div>
      )}

      {/* Stage Preview + Director Controls */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="mx-panel rounded-2xl p-5 space-y-4 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Film className="h-4 w-4 text-cyan-400" />
              <span className="font-display text-sm font-bold">Live Lyric-Synced Stage</span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (linkedTrack) {
                  setActiveTrack(linkedTrack);
                  audioEngine.togglePlay(linkedTrack);
                }
              }}
              className="mx-btn-gold inline-flex items-center gap-1.5 py-1.5 px-3 text-xs"
            >
              {audioState.playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {audioState.playing ? 'Pause Stage' : 'Play Synced Preview'}
            </button>
          </div>

          <VideoStageCanvas
            video={stageVideoObj}
            track={linkedTrack}
            artistAvatar={stageAvatar}
            artistName={linkedArtist?.name || 'MX13 Artist'}
            aspect={aspect}
            filter={filter}
            showSubtitles={showSubtitles}
            playing={audioState.playing}
            currentTime={audioState.currentTime}
          />

          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono-tech text-[11px] text-cyan-400">
              {Math.floor(audioState.currentTime)}s
            </span>
            <input
              type="range"
              min={0}
              max={linkedTrack?.duration_sec || 30}
              step={0.5}
              value={audioState.currentTime}
              onChange={(e) => audioEngine.seek(Number(e.target.value))}
              className="flex-1 accent-cyan-400"
            />
            <span className="font-mono-tech text-[11px] text-[var(--text-muted)]">
              {linkedTrack?.duration_sec || 30}s
            </span>
          </div>
        </section>

        {/* Director & Export Controls */}
        <section className="mx-panel rounded-2xl p-5 space-y-4 xl:col-span-5">
          <div className="flex items-center gap-2">
            <Clapperboard className="h-4 w-4 text-purple-400" />
            <h2 className="font-display text-base font-bold">Director &amp; Stage Controls</h2>
          </div>

          {/* Aspect Ratio Switcher */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">Aspect Ratio</label>
            <div className="grid grid-cols-3 gap-2">
              {ASPECTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setAspect(a.id)}
                  className={`rounded-xl border p-2.5 text-center cursor-pointer transition ${
                    aspect === a.id
                      ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                      : 'mx-elevated text-[var(--text-secondary)]'
                  }`}
                >
                  <div className="font-mono-tech text-sm font-bold">{a.label}</div>
                  <div className="text-[10px] opacity-80">{a.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Resolution */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">Target Resolution</label>
            <div className="grid grid-cols-3 gap-2">
              {RESOLUTIONS.map((res) => (
                <button
                  key={res}
                  type="button"
                  onClick={() => setResolution(res)}
                  className={`rounded-lg py-1.5 font-mono-tech text-xs font-bold cursor-pointer ${
                    resolution === res
                      ? 'bg-amber-400 text-black'
                      : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {res}
                </button>
              ))}
            </div>
          </div>

          {/* Camera, Transitions & Filters */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Camera Movement</label>
              <select value={camera} onChange={(e) => setCamera(e.target.value)} className="mx-input w-full text-xs">
                {CAMERAS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Scene Transition</label>
              <select value={transition} onChange={(e) => setTransition(e.target.value)} className="mx-input w-full text-xs">
                {TRANSITIONS.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[var(--text-secondary)]">Visual Filter Grade</label>
            <div className="grid grid-cols-4 gap-1.5">
              {FILTERS.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`rounded-lg py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                    filter === f
                      ? 'bg-purple-500 text-white'
                      : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {/* Toggles: Subtitles, Lip-Sync, Green Screen */}
          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3 text-xs">
            <label className="flex items-center justify-between rounded-lg bg-[var(--bg-midnight)] px-3 py-2 cursor-pointer">
              <span className="inline-flex items-center gap-2">
                <Subtitles className="h-4 w-4 text-cyan-400" />
                Synced Lyric Subtitles
              </span>
              <input
                type="checkbox"
                checked={showSubtitles}
                onChange={(e) => setShowSubtitles(e.target.checked)}
                className="accent-cyan-400"
              />
            </label>
            <label className="flex items-center justify-between rounded-lg bg-[var(--bg-midnight)] px-3 py-2 cursor-pointer">
              <span className="inline-flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-400" />
                Vocal Lip-Sync Alignment
              </span>
              <input
                type="checkbox"
                checked={lipSync}
                onChange={(e) => setLipSync(e.target.checked)}
                className="accent-amber-400"
              />
            </label>
            <label className="flex items-center justify-between rounded-lg bg-[var(--bg-midnight)] px-3 py-2 cursor-pointer">
              <span className="inline-flex items-center gap-2">
                <Wand2 className="h-4 w-4 text-emerald-400" />
                Green Screen / Chroma Key Matte
              </span>
              <input
                type="checkbox"
                checked={greenScreen}
                onChange={(e) => setGreenScreen(e.target.checked)}
                className="accent-emerald-400"
              />
            </label>
          </div>

          {/* Quick Create New Video Project */}
          <div className="flex gap-2 border-t border-[var(--border-subtle)] pt-3">
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="New video project title..."
              className="mx-input flex-1 text-xs py-1.5"
            />
            <button
              type="button"
              onClick={() => void handleCreateVideo()}
              disabled={creating}
              className="mx-btn-ghost inline-flex items-center gap-1 text-xs py-1.5 px-3"
            >
              <Plus className="h-3.5 w-3.5 text-cyan-400" />
              New
            </button>
          </div>
        </section>
      </div>

      {/* Interactive Storyboard Scene Editor (Per-Scene Approve, Edit, Regenerate) */}
      <section className="mx-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold">
              Interactive Storyboard Scene Editor ({scenes.length} Scenes)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Approve, edit, or regenerate any individual scene without rebuilding the full video.
            </p>
          </div>
          <span className="rounded-full bg-emerald-500/15 border border-emerald-500/35 px-3 py-1 font-mono-tech text-xs text-emerald-400">
            {approvedCount}/{scenes.length} Scenes Approved
          </span>
        </div>

        {scenes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-8 text-center text-xs text-[var(--text-muted)]">
            No storyboard scenes yet. Create a video project or generate in Song + Video mode.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {scenes.map((sc, idx) => (
              <div
                key={`${currentVideo?.id}-sc-${idx}`}
                className={`mx-elevated rounded-xl p-4 space-y-3 border ${
                  sc.approved ? 'border-emerald-500/50' : 'border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-cyan-500/15 px-2 py-0.5 font-mono-tech text-xs font-bold text-cyan-300">
                      #{idx + 1} · {sc.section}
                    </span>
                    <span className="font-mono-tech text-[10px] text-amber-400">
                      rev v{sc.revision || 1} · {sc.duration_sec}s
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleSceneApproval(idx)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                        sc.approved
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {sc.approved ? 'Approved' : 'Approve'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRegenerateScene(idx)}
                      disabled={regenIdx === idx}
                      className="mx-btn-gold inline-flex items-center gap-1 py-1 px-2.5 text-[11px]"
                    >
                      <RefreshCw className={`h-3 w-3 ${regenIdx === idx ? 'animate-spin' : ''}`} />
                      {regenIdx === idx ? 'Regening...' : 'Regenerate Scene'}
                    </button>
                  </div>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <label className="mb-0.5 block text-[10px] text-[var(--text-muted)]">Scene Visual Prompt</label>
                    <textarea
                      rows={2}
                      value={sc.prompt || ''}
                      onChange={(e) => updateSceneField(idx, { prompt: e.target.value })}
                      className="mx-input w-full text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="mb-0.5 block text-[10px] text-[var(--text-muted)]">Camera Motion</label>
                      <select
                        value={sc.camera || CAMERAS[0]}
                        onChange={(e) => updateSceneField(idx, { camera: e.target.value })}
                        className="mx-input w-full text-xs py-1"
                      >
                        {CAMERAS.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] text-[var(--text-muted)]">Duration (s)</label>
                      <input
                        type="number"
                        min={4}
                        max={60}
                        value={sc.duration_sec || 14}
                        onChange={(e) => updateSceneField(idx, { duration_sec: Number(e.target.value) || 12 })}
                        className="mx-input w-full font-mono-tech text-xs py-1"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] text-[var(--text-muted)]">Synced Lyric Cue</label>
                    <input
                      value={sc.lyric_cue || sc.lyric_line || ''}
                      onChange={(e) =>
                        updateSceneField(idx, { lyric_cue: e.target.value, lyric_line: e.target.value })
                      }
                      className="mx-input w-full text-xs py-1"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
