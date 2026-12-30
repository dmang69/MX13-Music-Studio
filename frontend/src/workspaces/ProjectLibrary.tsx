import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Disc3,
  Download,
  Film,
  FolderKanban,
  GitBranch,
  Layers,
  Pause,
  Play,
  Search,
  Send,
  Tag,
  Upload,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../api/client';
import { audioEngine } from '../audio/engine';
import { useStudio } from '../context/StudioContext';
import type { Track, TrackVersion } from '../types';

interface ProjectItem {
  id: string;
  title: string;
  genre: string;
  bpm: number;
  musical_key: string;
  status: string;
  updated_at?: string;
}

interface CatalogueItem {
  track_id: string;
  title: string;
  artist_name: string;
  isrc?: string;
  upc?: string | null;
  release_status: string;
  generation_source: string;
  duplicate_warning: boolean;
}

interface DuplicateFlag {
  track_id: string;
  title: string;
  isrc?: string;
  reason: string;
}

interface UploadedMediaItem {
  id: string;
  stored_filename: string;
  original_filename: string;
  media_kind: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  download_url: string;
  uploaded_at?: string | null;
}

export const ProjectLibrary: React.FC = () => {
  const {
    tracks,
    videos,
    artists,
    setActiveTrack,
    setActiveMode,
    setActiveWorkspace,
    refreshAll,
    notify,
  } = useStudio();

  const [tab, setTab] = useState<'songs' | 'videos' | 'projects' | 'artists' | 'uploads'>(() => {
    const requested = sessionStorage.getItem('mx13_library_tab');
    if (requested === 'uploads') {
      sessionStorage.removeItem('mx13_library_tab');
      return 'uploads';
    }
    return 'songs';
  });
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [uploads, setUploads] = useState<UploadedMediaItem[]>([]);
  const [uploadingLocal, setUploadingLocal] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [catalogueMap, setCatalogueMap] = useState<Record<string, CatalogueItem>>({});
  const [duplicates, setDuplicates] = useState<DuplicateFlag[]>([]);

  // Bulk status tagging
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkStatus, setBulkStatus] = useState<string>('mastered');
  const [applyingBulk, setApplyingBulk] = useState(false);

  // Version history drawer
  const [drawerTrack, setDrawerTrack] = useState<Track | null>(null);
  const [drawerVersions, setDrawerVersions] = useState<TrackVersion[]>([]);
  const [loadingDrawer, setLoadingDrawer] = useState(false);

  const [audioState, setAudioState] = useState(audioEngine.getState());

  useEffect(() => {
    return audioEngine.subscribe(() => setAudioState(audioEngine.getState()));
  }, []);

  const loadExtra = useCallback(async () => {
    try {
      const [projRes, catRes, upRes] = await Promise.all([
        apiRequest<{ projects: ProjectItem[] }>('/api/v1/studio/projects').catch(() => ({ projects: [] })),
        apiRequest<{ items: CatalogueItem[]; duplicates: DuplicateFlag[] }>('/api/v1/distribution/catalogue').catch(
          () => ({ items: [], duplicates: [] })
        ),
        apiRequest<{ uploads: UploadedMediaItem[] }>('/api/v1/studio/uploads').catch(() => ({ uploads: [] })),
      ]);
      setProjects(projRes.projects || []);
      setUploads(upRes.uploads || []);
      const map: Record<string, CatalogueItem> = {};
      (catRes.items || []).forEach((item) => {
        map[item.track_id] = item;
      });
      setCatalogueMap(map);
      setDuplicates(catRes.duplicates || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadExtra();
  }, [loadExtra, tracks.length]);

  const filteredTracks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tracks.filter((t) => {
      const cat = catalogueMap[t.id];
      const matchesQ =
        !q ||
        t.title.toLowerCase().includes(q) ||
        (t.genre || '').toLowerCase().includes(q) ||
        (t.isrc || '').toLowerCase().includes(q) ||
        (cat?.upc || '').toLowerCase().includes(q) ||
        (cat?.artist_name || t.artist_name || '').toLowerCase().includes(q);
      const matchesMode = modeFilter === 'all' || (t.mode || 'song_video') === modeFilter;
      const matchesSource = sourceFilter === 'all' || t.generation_source === sourceFilter;
      return matchesQ && matchesMode && matchesSource;
    });
  }, [tracks, search, modeFilter, sourceFilter, catalogueMap]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulkTag = async () => {
    if (selectedIds.length === 0) return;
    setApplyingBulk(true);
    try {
      await Promise.all(
        selectedIds.map((id) =>
          apiRequest(`/api/v1/studio/tracks/${id}`, {
            method: 'PUT',
            body: JSON.stringify({ status: bulkStatus }),
          })
        )
      );
      await refreshAll();
      await loadExtra();
      notify(`Updated status to "${bulkStatus}" on ${selectedIds.length} track(s)`, 'success');
      setSelectedIds([]);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Bulk status update failed', 'error');
    } finally {
      setApplyingBulk(false);
    }
  };

  const openVersionDrawer = async (track: Track) => {
    setDrawerTrack(track);
    setLoadingDrawer(true);
    try {
      const res = await apiRequest<{ versions: TrackVersion[] }>(`/api/v1/studio/tracks/${track.id}`);
      setDrawerVersions(res.versions || []);
    } catch {
      setDrawerVersions([]);
    } finally {
      setLoadingDrawer(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">12 · Project Library &amp; Catalogue</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Searchable master catalogue of Songs, Videos, DAW Projects &amp; Artists with ISRC/UPC tracking, duplicate checks &amp; version history.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['songs', `Songs (${tracks.length})`, Disc3],
              ['videos', `Videos (${videos.length})`, Film],
              ['projects', `Projects (${projects.length})`, FolderKanban],
              ['artists', `Artists (${artists.length})`, Users],
              ['uploads', `Uploads (${uploads.length})`, Upload],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold cursor-pointer ${
                tab === id ? 'bg-cyan-400 text-black' : 'mx-btn-ghost'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Duplicate Detection Banner */}
      {duplicates.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/45 bg-amber-500/10 p-3.5 text-xs text-amber-100">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              <strong>Duplicate Detection Alert:</strong> {duplicates.length} catalogue conflict(s) found (
              {duplicates.map((d) => `${d.title}: ${d.reason}`).join(' · ')}).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveWorkspace('distribution')}
            className="rounded-lg bg-amber-400/20 px-2.5 py-1 font-semibold text-amber-300 cursor-pointer"
          >
            Resolve in Distribution →
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>Catalogue integrity check clean — zero duplicate ISRC or duplicate Title/Artist collisions detected.</span>
        </div>
      )}

      {/* Search, Filters & Bulk Tagging Bar */}
      <div className="mx-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div className="flex flex-wrap flex-1 items-center gap-2 min-w-[260px]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, artist, genre, ISRC, UPC..."
              className="mx-input w-full pl-9 text-xs"
            />
          </div>

          {tab === 'songs' && (
            <>
              <select
                value={modeFilter}
                onChange={(e) => setModeFilter(e.target.value)}
                className="mx-input text-xs"
                aria-label="Filter by mode"
              >
                <option value="all">All Modes</option>
                <option value="song_video">Song + Video</option>
                <option value="song_only">Song Only</option>
                <option value="video_only">Video Only</option>
              </select>
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
                className="mx-input text-xs"
                aria-label="Filter by generation source"
              >
                <option value="all">All Sources / Licenses</option>
                <option value="PROVIDER_AI">PROVIDER_AI</option>
                <option value="DEMO_SYNTH_PREVIEW">DEMO_SYNTH_PREVIEW</option>
              </select>
            </>
          )}
        </div>

        {tab === 'songs' && selectedIds.length > 0 && (
          <div className="flex items-center gap-2 rounded-xl bg-[var(--bg-midnight)] px-3 py-1.5 border border-cyan-400/40">
            <Tag className="h-3.5 w-3.5 text-cyan-400" />
            <span className="text-xs font-semibold">{selectedIds.length} selected</span>
            <select
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value)}
              className="mx-input py-1 text-xs"
            >
              <option value="draft">draft</option>
              <option value="ready">ready</option>
              <option value="mastered">mastered</option>
              <option value="archived">archived</option>
            </select>
            <button
              type="button"
              onClick={() => void handleBulkTag()}
              disabled={applyingBulk}
              className="mx-btn-primary py-1 px-2.5 text-xs"
            >
              {applyingBulk ? 'Tagging...' : 'Apply Status'}
            </button>
          </div>
        )}
      </div>

      {/* Tab Content */}
      {tab === 'songs' && (
        <div className="space-y-2.5">
          {filteredTracks.length === 0 ? (
            <div className="mx-panel rounded-2xl p-10 text-center text-xs text-[var(--text-muted)]">
              No tracks match the current search or filters.
            </div>
          ) : (
            filteredTracks.map((track) => {
              const cat = catalogueMap[track.id];
              const isPlaying = audioState.track?.id === track.id && audioState.playing;
              const statusVal = (track as unknown as { status?: string }).status || 'ready';
              return (
                <div key={track.id} className="mx-panel rounded-2xl p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(track.id)}
                        onChange={() => toggleSelect(track.id)}
                        className="accent-cyan-400"
                        aria-label={`Select ${track.title}`}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm font-bold">{track.title}</span>
                          <span className="rounded-full bg-cyan-500/15 border border-cyan-400/30 px-2 py-0.5 font-mono-tech text-[10px] text-cyan-300">
                            {statusVal}
                          </span>
                          <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 font-mono-tech text-[10px] text-emerald-300">
                            OWNED · NO CAPS
                          </span>
                          <span className="rounded-full bg-amber-500/15 border border-amber-400/35 px-2 py-0.5 font-mono-tech text-[10px] text-amber-300">
                            {track.generation_source}
                          </span>
                          {cat?.duplicate_warning && (
                            <span className="rounded-full bg-rose-500/20 px-2 py-0.5 font-mono-tech text-[10px] text-rose-300">
                              DUPLICATE FLAG
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                          <span>{cat?.artist_name || track.artist_name || 'MX13 Artist'}</span>
                          <span>•</span>
                          <span>{track.genre} · {track.bpm} BPM · {track.musical_key}</span>
                          <span>•</span>
                          <span className="font-mono-tech text-cyan-400">ISRC: {track.isrc || 'UNASSIGNED'}</span>
                          <span>•</span>
                          <span className="font-mono-tech text-purple-300">UPC: {cat?.upc || 'Draft / Unlinked'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTrack(track);
                          audioEngine.togglePlay(track);
                        }}
                        className="mx-btn-primary inline-flex items-center gap-1 py-1.5 px-3 text-xs"
                      >
                        {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        {isPlaying ? 'Pause' : 'Play'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTrack(track);
                          sessionStorage.setItem('mx13_remix_track_id', track.id);
                          setActiveMode('song_only');
                          setActiveWorkspace('music-generator');
                        }}
                        className="mx-btn-ghost inline-flex items-center gap-1 py-1.5 px-2.5 text-xs"
                      >
                        <Wand2 className="h-3.5 w-3.5 text-purple-400" />
                        Remix
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTrack(track);
                          setActiveWorkspace('daw');
                        }}
                        className="mx-btn-ghost inline-flex items-center gap-1 py-1.5 px-2.5 text-xs"
                      >
                        <Layers className="h-3.5 w-3.5 text-cyan-400" />
                        DAW
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTrack(track);
                          setActiveWorkspace('video-studio');
                        }}
                        className="mx-btn-ghost inline-flex items-center gap-1 py-1.5 px-2.5 text-xs"
                      >
                        <Film className="h-3.5 w-3.5 text-amber-400" />
                        Video
                      </button>
                      <button
                        type="button"
                        onClick={() => void openVersionDrawer(track)}
                        className="mx-btn-ghost inline-flex items-center gap-1 py-1.5 px-2.5 text-xs"
                      >
                        <GitBranch className="h-3.5 w-3.5 text-emerald-400" />
                        Versions
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTrack(track);
                          setActiveWorkspace('distribution');
                        }}
                        className="mx-btn-gold inline-flex items-center gap-1 py-1.5 px-2.5 text-xs"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Distribute
                      </button>
                    </div>
                  </div>
                  {track.disclosure && (
                    <p className="border-t border-[var(--border-subtle)] pt-1.5 text-[10px] text-[var(--text-muted)]">
                      {track.disclosure}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'videos' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {videos.map((v) => (
            <div key={v.id} className="mx-panel rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold truncate">{v.title}</span>
                <span className="font-mono-tech text-[10px] text-cyan-400">{v.aspect_ratio}</span>
              </div>
              <div className="text-xs text-[var(--text-secondary)]">{v.scenes?.length || 0} storyboard scenes</div>
              <div className="font-mono-tech text-[10px] text-amber-300">{v.generation_source}</div>
              <button
                type="button"
                onClick={() => setActiveWorkspace('video-studio')}
                className="mx-btn-primary w-full py-1.5 text-xs"
              >
                Open in Music Video Studio
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'projects' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <div key={p.id} className="mx-panel rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm font-bold truncate">{p.title}</span>
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 font-mono-tech text-[10px] text-emerald-400">
                  {p.status}
                </span>
              </div>
              <div className="font-mono-tech text-xs text-cyan-400">
                {p.genre} · {p.bpm} BPM · {p.musical_key}
              </div>
              <button
                type="button"
                onClick={() => setActiveWorkspace('daw')}
                className="mx-btn-ghost w-full py-1.5 text-xs"
              >
                Open Project in DAW
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'artists' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {artists.map((a) => (
            <div key={a.id} className="mx-panel flex items-center gap-3 rounded-2xl p-4">
              <img
                src={resolveMediaUrl(a.avatar_url || '/assets/mx13-music-logo.png')}
                onError={(e) => {
                  e.currentTarget.src = resolveMediaUrl('/assets/mx13-music-logo.png');
                }}
                alt={a.name}
                className="h-14 w-14 rounded-xl object-cover border border-[var(--border-subtle)]"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate font-display text-sm font-bold">{a.name}</div>
                <div className="truncate text-xs text-[var(--text-secondary)]">{a.bio}</div>
                <button
                  type="button"
                  onClick={() => setActiveWorkspace('artist-forge')}
                  className="mt-1.5 text-xs text-cyan-400 hover:underline cursor-pointer"
                >
                  Edit in Artist Forge →
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'uploads' && (
        <div className="space-y-4">
          <div className="mx-panel rounded-2xl p-5 border-2 border-dashed border-cyan-500/35 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-sm font-bold text-cyan-300">Centralized Studio Media Importer</h2>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Import audio stems/masters (.wav, .mp3, .flac, .m4a, .ogg), video clips (.mp4, .mov, .webm), cover art (.png, .jpg, .webp), or lyrics (.txt, .md, .lrc).
              </p>
            </div>
            <div>
              <button
                type="button"
                disabled={uploadingLocal}
                onClick={() => uploadInputRef.current?.click()}
                className="mx-btn-primary inline-flex items-center gap-1.5 text-xs"
              >
                <Upload className="h-3.5 w-3.5" />
                {uploadingLocal ? 'Uploading...' : 'Select Media Files'}
              </button>
              <input
                ref={uploadInputRef}
                type="file"
                multiple
                accept=".wav,.mp3,.flac,.ogg,.m4a,.aac,.png,.jpg,.jpeg,.webp,.mp4,.mov,.webm,.txt,.md,.lrc,.json"
                className="hidden"
                onChange={async (e) => {
                  const files = Array.from(e.target.files || []);
                  e.target.value = '';
                  if (!files.length) return;
                  setUploadingLocal(true);
                  let count = 0;
                  for (const file of files) {
                    const fd = new FormData();
                    fd.append('file', file, file.name);
                    try {
                      await apiRequest('/api/v1/studio/uploads', { method: 'POST', body: fd });
                      count += 1;
                    } catch (err: unknown) {
                      notify(err instanceof Error ? err.message : `Failed to upload ${file.name}`, 'error');
                    }
                  }
                  setUploadingLocal(false);
                  if (count > 0) {
                    notify(`Uploaded ${count} file(s) to Studio Library`, 'success');
                    await loadExtra();
                  }
                }}
              />
            </div>
          </div>

          {uploads.length === 0 ? (
            <div className="mx-panel rounded-2xl p-10 text-center text-xs text-[var(--text-muted)]">
              No uploaded media files yet. Use Select Media Files above or drag &amp; drop files anywhere in the studio.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {uploads.map((u) => (
                <div key={u.id} className="mx-panel rounded-2xl p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-display font-bold truncate">{u.original_filename}</div>
                      <div className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                        {u.media_kind.toUpperCase()} · {(u.size_bytes / 1024).toFixed(1)} KB
                      </div>
                    </div>
                    <a
                      href={resolveMediaUrl(u.download_url)}
                      download={u.original_filename}
                      className="mx-btn-ghost p-1.5 shrink-0"
                      title="Download file"
                    >
                      <Download className="h-3.5 w-3.5 text-cyan-400" />
                    </a>
                  </div>
                  {u.media_kind === 'image' && (
                    <img
                      src={resolveMediaUrl(u.download_url)}
                      alt={u.original_filename}
                      className="h-32 w-full rounded-lg object-cover border border-[var(--border-subtle)]"
                    />
                  )}
                  {u.media_kind === 'audio' && (
                    <audio controls className="w-full h-8" src={resolveMediaUrl(u.download_url)} />
                  )}
                  {u.media_kind === 'video' && (
                    <video controls className="max-h-36 w-full rounded-lg bg-black" src={resolveMediaUrl(u.download_url)} />
                  )}
                  <div className="flex gap-1.5 pt-1">
                    {u.media_kind === 'audio' && (
                      <button type="button" onClick={() => setActiveWorkspace('daw')} className="mx-btn-ghost flex-1 py-1 text-[11px]">
                        Open DAW
                      </button>
                    )}
                    {u.media_kind === 'video' && (
                      <button type="button" onClick={() => setActiveWorkspace('video-studio')} className="mx-btn-ghost flex-1 py-1 text-[11px]">
                        Video Studio
                      </button>
                    )}
                    {u.media_kind === 'image' && (
                      <button type="button" onClick={() => setActiveWorkspace('artwork-studio')} className="mx-btn-ghost flex-1 py-1 text-[11px]">
                        Artwork Studio
                      </button>
                    )}
                    {u.media_kind === 'document' && (
                      <button type="button" onClick={() => setActiveWorkspace('lyrics-studio')} className="mx-btn-ghost flex-1 py-1 text-[11px]">
                        Lyrics Studio
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Version History Slide-Over Drawer */}
      {drawerTrack && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm">
          <div className="mx-panel flex h-full w-full max-w-md flex-col justify-between p-6 overflow-y-auto">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                <div>
                  <h2 className="font-display text-lg font-bold">Version History</h2>
                  <p className="text-xs text-cyan-400">{drawerTrack.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerTrack(null)}
                  className="mx-btn-ghost p-1.5"
                  aria-label="Close version history"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {loadingDrawer ? (
                <p className="text-xs text-[var(--text-muted)]">Loading versions...</p>
              ) : drawerVersions.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No version snapshots recorded yet.</p>
              ) : (
                <div className="space-y-3">
                  {drawerVersions.map((v) => (
                    <div key={v.id} className="mx-elevated rounded-xl p-3.5 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-mono-tech font-bold text-cyan-400">
                          v{v.version_number} · {v.label}
                        </span>
                        <span className="rounded bg-amber-500/15 px-2 py-0.5 font-mono-tech text-[10px] text-amber-300">
                          {v.generation_source}
                        </span>
                      </div>
                      {v.notes && <p className="text-[var(--text-secondary)]">{v.notes}</p>}
                      <div className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                        {v.created_at ? new Date(v.created_at).toLocaleString() : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveTrack(drawerTrack);
                setDrawerTrack(null);
                setActiveWorkspace('music-generator');
              }}
              className="mx-btn-primary mt-4 w-full py-2.5 text-xs"
            >
              Open Track in AI Generator for New Version
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
