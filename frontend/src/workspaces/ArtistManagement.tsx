import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Calendar,
  CheckCircle2,
  Disc3,
  DollarSign,
  FileSignature,
  Globe,
  Music,
  Palette,
  RefreshCw,
  Search,
  Sparkles,
  Users,
} from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../api/client';
import { useStudio } from '../context/StudioContext';
import type { Artist } from '../types';

interface ReleaseLite {
  id: string;
  artist_id?: string | null;
  title: string;
  release_type: string;
  release_date: string;
  status: string;
  distribution_mode: string;
  upc?: string;
  track_ids?: string[];
}

type ExtendedArtist = Artist & {
  persona_title?: string;
  genre?: string;
  subgenre?: string;
  roster_status?: string;
  tags?: string[];
};

const CONTRACT_STATUS_OPTIONS = [
  { value: 'active', label: 'Active Exclusive', color: 'text-emerald-400 bg-emerald-500/15 border-emerald-400/35' },
  { value: 'distribution_only', label: 'Distribution Deal', color: 'text-cyan-400 bg-cyan-500/15 border-cyan-400/35' },
  { value: 'development', label: 'A&R Development', color: 'text-amber-400 bg-amber-500/15 border-amber-400/35' },
  { value: 'inactive', label: 'Option / Inactive', color: 'text-[var(--text-muted)] bg-[var(--bg-elevated)] border-[var(--border-subtle)]' },
];

export const ArtistManagement: React.FC = () => {
  const { artists, tracks, setActiveWorkspace, refreshAll, notify } = useStudio();
  const [releases, setReleases] = useState<ReleaseLite[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [selectedArtistId, setSelectedArtistId] = useState<string>('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const loadReleases = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ releases: ReleaseLite[] }>('/api/v1/distribution/releases');
      setReleases(res.releases || []);
    } catch {
      setReleases([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReleases();
  }, [loadReleases]);

  useEffect(() => {
    if (!selectedArtistId && artists.length > 0) {
      setSelectedArtistId(artists[0].id);
    }
  }, [artists, selectedArtistId]);

  const extendedArtists: ExtendedArtist[] = artists as ExtendedArtist[];

  const filteredArtists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return extendedArtists;
    return extendedArtists.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        (a.persona_title || a.tagline || '').toLowerCase().includes(q) ||
        (a.genre || '').toLowerCase().includes(q)
    );
  }, [extendedArtists, search]);

  const selectedArtist = useMemo(
    () => extendedArtists.find((a) => a.id === selectedArtistId) || extendedArtists[0] || null,
    [extendedArtists, selectedArtistId]
  );

  const artistTracks = useMemo(
    () => (selectedArtist ? tracks.filter((t) => t.artist_id === selectedArtist.id) : []),
    [tracks, selectedArtist]
  );

  const artistReleases = useMemo(
    () => (selectedArtist ? releases.filter((r) => r.artist_id === selectedArtist.id) : []),
    [releases, selectedArtist]
  );

  const upcomingCalendar = useMemo(() => {
    return [...releases]
      .filter((r) => r.release_date)
      .sort((a, b) => a.release_date.localeCompare(b.release_date));
  }, [releases]);

  const updateContractStatus = async (artist: ExtendedArtist, nextStatus: string) => {
    setUpdatingId(artist.id);
    try {
      await apiRequest(`/api/v1/artists/${artist.id}`, {
        method: 'PUT',
        body: JSON.stringify({ roster_status: nextStatus }),
      });
      await refreshAll();
      notify(`Updated contract status for ${artist.name} to "${nextStatus}"`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to update contract status', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const getStatusBadge = (statusVal?: string) => {
    const found = CONTRACT_STATUS_OPTIONS.find((o) => o.value === statusVal) || CONTRACT_STATUS_OPTIONS[0];
    return found;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-cyan-400">
            <Briefcase className="h-4 w-4" />
            Workspace 15 · Artist Management
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">Multi-Artist Roster &amp; Career Hub</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Manage roster contracts, release schedules, catalogue assignments, and jump directly into Artist Forge, EPK Builder, or Royalties.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setActiveWorkspace('artist-forge')}
            className="mx-btn-primary inline-flex items-center gap-1.5 text-xs"
          >
            <Palette className="h-3.5 w-3.5" />
            Open Artist Forge
          </button>
          <button
            onClick={() => setActiveWorkspace('website-epk')}
            className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs"
          >
            <Globe className="h-3.5 w-3.5 text-cyan-400" />
            EPK Builder
          </button>
          <button
            onClick={() => setActiveWorkspace('royalties')}
            className="mx-btn-gold inline-flex items-center gap-1.5 text-xs"
          >
            <DollarSign className="h-3.5 w-3.5" />
            Royalties
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="mx-panel rounded-xl p-4">
          <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-cyan-400" /> Roster Artists
          </div>
          <div className="font-display text-2xl font-bold mt-1">{artists.length}</div>
        </div>
        <div className="mx-panel rounded-xl p-4">
          <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
            <FileSignature className="h-3.5 w-3.5 text-emerald-400" /> Active Contracts
          </div>
          <div className="font-display text-2xl font-bold mt-1 text-emerald-400">
            {extendedArtists.filter((a) => (a.roster_status || a.contract_status || 'active') === 'active').length}
          </div>
        </div>
        <div className="mx-panel rounded-xl p-4">
          <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
            <Music className="h-3.5 w-3.5 text-purple-400" /> Assigned Masters
          </div>
          <div className="font-display text-2xl font-bold mt-1 text-purple-400">{tracks.length}</div>
        </div>
        <div className="mx-panel rounded-xl p-4">
          <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
            <Disc3 className="h-3.5 w-3.5 text-amber-400" /> Scheduled Releases
          </div>
          <div className="font-display text-2xl font-bold mt-1 text-amber-400">{releases.length}</div>
        </div>
      </div>

      {/* Main Grid: Roster List + Artist Detail & Assignments */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Roster Column */}
        <div className="lg:col-span-5 mx-panel rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold">Signed &amp; Studio Roster</h2>
            <button onClick={() => void loadReleases()} className="mx-btn-ghost p-1.5" aria-label="Refresh roster">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]" />
            <input
              value={search}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSearch(e.target.value)}
              placeholder="Search artists or genres..."
              className="mx-input w-full pl-8 text-xs"
            />
          </div>

          {filteredArtists.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)]">
              No artists match your filter. Create a persona in Artist Forge.
            </div>
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {filteredArtists.map((art) => {
                const isSelected = selectedArtist?.id === art.id;
                const badge = getStatusBadge(art.roster_status || art.contract_status);
                const tCount = tracks.filter((t) => t.artist_id === art.id).length;
                const rCount = releases.filter((r) => r.artist_id === art.id).length;
                return (
                  <button
                    key={art.id}
                    onClick={() => setSelectedArtistId(art.id)}
                    className={`w-full rounded-xl p-3 text-left border transition cursor-pointer flex items-center gap-3 ${
                      isSelected
                        ? 'bg-cyan-500/15 border-cyan-400 mx-glow-cyan'
                        : 'mx-elevated hover:border-cyan-400/40'
                    }`}
                  >
                    <img
                      src={resolveMediaUrl(art.avatar_url)}
                      alt={art.name}
                      className="h-12 w-12 rounded-xl object-cover border border-[var(--border-subtle)] shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-sm truncate">{art.name}</div>
                      <div className="text-[11px] text-[var(--text-secondary)] truncate">
                        {art.persona_title || art.tagline || art.genre || 'MX13 Artist'}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2 text-[10px] font-mono-tech">
                        <span className={`rounded-full border px-2 py-0.5 ${badge.color}`}>{badge.label}</span>
                        <span className="text-[var(--text-muted)]">{tCount} tracks · {rCount} rel</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Artist Management Panel */}
        <div className="lg:col-span-7 space-y-5">
          {selectedArtist ? (
            <div className="mx-panel rounded-2xl p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
                <div className="flex items-center gap-3.5">
                  <img
                    src={resolveMediaUrl(selectedArtist.avatar_url)}
                    alt={selectedArtist.name}
                    className="h-16 w-16 rounded-2xl object-cover border border-amber-400/50"
                  />
                  <div>
                    <h2 className="font-display text-lg font-bold">{selectedArtist.name}</h2>
                    <div className="text-xs text-cyan-400">
                      {selectedArtist.persona_title || selectedArtist.tagline || selectedArtist.genre}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {(selectedArtist.tags || selectedArtist.genre_dna || []).slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">
                    Contract Status
                  </label>
                  <select
                    value={selectedArtist.roster_status || selectedArtist.contract_status || 'active'}
                    disabled={updatingId === selectedArtist.id}
                    onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                      void updateContractStatus(selectedArtist, e.target.value)
                    }
                    className="mx-input text-xs"
                  >
                    {CONTRACT_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {selectedArtist.bio || 'No artist biography configured yet. Edit in Artist Forge to enrich press materials.'}
              </p>

              {/* Quick Actions */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  onClick={() => setActiveWorkspace('artist-forge')}
                  className="mx-btn-ghost text-xs flex items-center justify-center gap-1.5"
                >
                  <Palette className="h-3.5 w-3.5 text-purple-400" /> Artist Forge
                </button>
                <button
                  onClick={() => setActiveWorkspace('website-epk')}
                  className="mx-btn-ghost text-xs flex items-center justify-center gap-1.5"
                >
                  <Globe className="h-3.5 w-3.5 text-cyan-400" /> Press EPK
                </button>
                <button
                  onClick={() => setActiveWorkspace('distribution')}
                  className="mx-btn-ghost text-xs flex items-center justify-center gap-1.5"
                >
                  <Disc3 className="h-3.5 w-3.5 text-amber-400" /> Distribute
                </button>
                <button
                  onClick={() => setActiveWorkspace('royalties')}
                  className="mx-btn-ghost text-xs flex items-center justify-center gap-1.5"
                >
                  <DollarSign className="h-3.5 w-3.5 text-emerald-400" /> Royalties
                </button>
              </div>

              {/* Per-Artist Catalogue Assignments */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Assigned Catalogue Masters ({artistTracks.length})
                  </h3>
                  <button
                    onClick={() => setActiveWorkspace('music-generator')}
                    className="text-xs text-cyan-400 hover:underline cursor-pointer inline-flex items-center gap-1"
                  >
                    <Sparkles className="h-3 w-3" /> New Track
                  </button>
                </div>
                {artistTracks.length === 0 ? (
                  <div className="mx-elevated rounded-xl p-4 text-xs text-[var(--text-muted)] text-center">
                    No studio tracks assigned to {selectedArtist.name} yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {artistTracks.map((tr) => (
                      <div key={tr.id} className="mx-elevated rounded-xl p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-xs truncate">{tr.title}</div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            {tr.genre} · {tr.bpm} BPM · {tr.musical_key}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 font-mono-tech text-[10px]">
                          <span className="rounded bg-[var(--bg-midnight)] px-2 py-0.5 text-cyan-300">
                            {tr.isrc || 'No ISRC'}
                          </span>
                          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                            <CheckCircle2 className="inline h-3 w-3 mr-0.5" />
                            Master Ready
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Artist Releases */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Artist Releases ({artistReleases.length})
                </h3>
                {artistReleases.length === 0 ? (
                  <div className="mx-elevated rounded-xl p-4 text-xs text-[var(--text-muted)] text-center">
                    No releases scheduled for this artist yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {artistReleases.map((rel) => (
                      <div key={rel.id} className="mx-elevated rounded-xl p-3 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-semibold">{rel.title}</div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            {rel.release_type.toUpperCase()} · Date: {rel.release_date || 'TBD'} · UPC: {rel.upc || 'Pending'}
                          </div>
                        </div>
                        <span className="font-mono-tech rounded-full bg-amber-500/15 border border-amber-400/35 px-2.5 py-0.5 text-[10px] text-amber-300">
                          {rel.status} ({rel.distribution_mode})
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="mx-panel rounded-2xl p-10 text-center text-sm text-[var(--text-secondary)]">
              Select an artist from the roster to manage contracts and catalogue assignments.
            </div>
          )}

          {/* Roster Release Calendar */}
          <div className="mx-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold flex items-center gap-2">
                <Calendar className="h-4 w-4 text-amber-400" />
                Roster Release Calendar
              </h3>
              <button
                onClick={() => setActiveWorkspace('distribution')}
                className="text-xs text-cyan-400 hover:underline cursor-pointer"
              >
                Schedule Release →
              </button>
            </div>
            {upcomingCalendar.length === 0 ? (
              <div className="mx-elevated rounded-xl p-5 text-center text-xs text-[var(--text-muted)]">
                No dated releases on the calendar yet.
              </div>
            ) : (
              <div className="space-y-2">
                {upcomingCalendar.map((rel) => {
                  const art = artists.find((a) => a.id === rel.artist_id);
                  return (
                    <div key={rel.id} className="mx-elevated rounded-xl p-3 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-3">
                        <div className="font-mono-tech rounded-lg bg-[var(--bg-midnight)] border border-cyan-400/30 px-2.5 py-1.5 text-center text-[11px] text-cyan-300 shrink-0">
                          {rel.release_date}
                        </div>
                        <div>
                          <div className="font-semibold">{rel.title}</div>
                          <div className="text-[11px] text-[var(--text-secondary)]">
                            {art?.name || 'MX13 Roster'} · {rel.release_type.toUpperCase()}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono-tech text-[10px] rounded-full bg-purple-500/15 border border-purple-400/35 px-2.5 py-0.5 text-purple-300">
                        {rel.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
