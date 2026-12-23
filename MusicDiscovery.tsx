import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Flame,
  Music,
  Pause,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  Trophy,
  Wand2,
} from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../api/client';
import { audioEngine } from '../audio/engine';
import { useStudio } from '../context/StudioContext';
import type { Track } from '../types';

interface DiscoveryPlaylist {
  id?: string;
  name?: string;
  title?: string;
  genre?: string;
  description?: string;
  curator?: string;
  track_count?: number;
}

interface DiscoveryContest {
  id?: string;
  title?: string;
  name?: string;
  prize?: string;
  prize_cad?: number;
  deadline?: string;
  genre?: string;
  stem_pack?: string;
  description?: string;
}

interface DiscoveryResponse {
  playlists?: DiscoveryPlaylist[];
  contests?: DiscoveryContest[];
  tracks?: Track[];
}

const FALLBACK_PLAYLISTS: DiscoveryPlaylist[] = [
  { id: 'pl_1', title: 'Late-Night Outlaw & Alt-Rock', genre: 'Alternative Rock', curator: 'MX13 Editors', track_count: 14, description: 'Live-room guitars, warm overdrive, and candid storytelling.' },
  { id: 'pl_2', title: 'Analog Synthwave Sessions', genre: 'Electronic', curator: 'MX13 Sound Lab', track_count: 12, description: 'Hardware synthesizers, crisp arpeggios, and deep sub-bass.' },
  { id: 'pl_3', title: 'Acoustic & Indie Soul Spotlight', genre: 'Indie Soul', curator: 'MX13 A&R', track_count: 18, description: 'Intimate vocal performances and warm studio instrumentation.' },
  { id: 'pl_4', title: 'Modern Score & Sync Ready', genre: 'Ambient', curator: 'MX13 Sync Desk', track_count: 10, description: 'One-stop cleared instrumentals for film and broadcast.' },
];

const FALLBACK_CONTESTS: DiscoveryContest[] = [
  {
    id: 'cnt_1',
    title: 'Monthly MX13 Remix Session — "Rabbit Holes"',
    prize: 'CAD $500 + Official MX13 EP Release Slot + 1,000 Credits',
    deadline: 'Ends 30th of This Month',
    genre: 'Alternative Rock / Open Remix',
    description: 'Download stems or remix straight in MX13 AI Music Generator & DAW.',
  },
  {
    id: 'cnt_2',
    title: 'Independent Producer Beat & Stem Challenge',
    prize: 'Sync Licensing Placement + 750 Studio Credits',
    deadline: 'Open Submissions',
    genre: 'Hip-Hop / Electronic / Rock',
    description: 'Original 90–140 BPM arrangements mastered at -14 LUFS.',
  },
];

const MX13_COVERS = [
  '/assets/album-rabbit-holes.png',
  '/assets/album-midnight-frequency.png',
  '/assets/album-glass-cedar.png',
  '/assets/album-sub-bass-meridian.png',
  '/assets/studio-console.png',
  '/assets/artist-studio-collective.png',
];

export const MusicDiscovery: React.FC = () => {
  const { tracks: studioTracks, setActiveTrack, setActiveMode, setActiveWorkspace, notify } = useStudio();

  const [playlists, setPlaylists] = useState<DiscoveryPlaylist[]>(FALLBACK_PLAYLISTS);
  const [contests, setContests] = useState<DiscoveryContest[]>(FALLBACK_CONTESTS);
  const [discoveryTracks, setDiscoveryTracks] = useState<Track[]>([]);
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [licenseFilter, setLicenseFilter] = useState<string>('all');
  const [audioState, setAudioState] = useState(audioEngine.getState());

  useEffect(() => {
    return audioEngine.subscribe(() => setAudioState(audioEngine.getState()));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadDiscovery = async () => {
      try {
        const res = await apiRequest<DiscoveryResponse>('/api/v1/business/discovery');
        if (cancelled) return;
        if (Array.isArray(res.playlists) && res.playlists.length > 0) setPlaylists(res.playlists);
        if (Array.isArray(res.contests) && res.contests.length > 0) setContests(res.contests);
        if (Array.isArray(res.tracks) && res.tracks.length > 0) setDiscoveryTracks(res.tracks);
      } catch {
        // Fallback smoothly to seeded studio tracks
      }
    };
    void loadDiscovery();
    return () => {
      cancelled = true;
    };
  }, []);

  const allTracks = useMemo(() => {
    const map = new Map<string, Track>();
    discoveryTracks.forEach((t) => map.set(t.id, t));
    studioTracks.forEach((t) => {
      if (!map.has(t.id)) map.set(t.id, t);
    });
    return Array.from(map.values());
  }, [discoveryTracks, studioTracks]);

  const genres = useMemo(() => {
    const set = new Set<string>(['All']);
    allTracks.forEach((t) => {
      if (t.genre) set.add(t.genre);
    });
    return Array.from(set);
  }, [allTracks]);

  const filteredTracks = useMemo(() => {
    return allTracks.filter((t) => {
      const matchGenre = selectedGenre === 'All' || (t.genre || '').toLowerCase().includes(selectedGenre.toLowerCase());
      const lic = (t.license_status || 'One-Stop Commercial Cleared').toLowerCase();
      const matchLicense =
        licenseFilter === 'all' ||
        (licenseFilter === 'provider_ai' && t.generation_source === 'PROVIDER_AI') ||
        (licenseFilter === 'demo_synth' && t.generation_source !== 'PROVIDER_AI') ||
        (licenseFilter === 'commercial' && !lic.includes('non-commercial'));
      return matchGenre && matchLicense;
    });
  }, [allTracks, selectedGenre, licenseFilter]);

  const handlePlay = (track: Track) => {
    setActiveTrack(track);
    audioEngine.togglePlay(track);
  };

  const handleRemix = (track: Track) => {
    setActiveTrack(track);
    sessionStorage.setItem('mx13_remix_track_id', track.id);
    setActiveMode('song_only');
    setActiveWorkspace('music-generator');
    notify(`Converted "${track.title}" into an active remix session in AI Music Generator`, 'success');
  };

  const handleEnterContest = (contest: DiscoveryContest) => {
    const seedTrack = allTracks[0];
    if (seedTrack) {
      sessionStorage.setItem('mx13_remix_track_id', seedTrack.id);
      setActiveTrack(seedTrack);
    }
    setActiveMode('song_video');
    setActiveWorkspace('music-generator');
    notify(`Entered "${contest.title || contest.name}" — remix workspace ready!`, 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">13 · Music Discovery</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Curated MX13 genre playlists, monthly remix contests &amp; staff picks — one tap turns listening into remixing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={licenseFilter}
            onChange={(e) => setLicenseFilter(e.target.value)}
            className="mx-input text-xs"
            aria-label="Filter by license or commercial rights"
          >
            <option value="all">All Rights &amp; Sources</option>
            <option value="commercial">Commercial / One-Stop Sync Cleared</option>
            <option value="provider_ai">PROVIDER_AI Only</option>
            <option value="demo_synth">DEMO_SYNTH_PREVIEW</option>
          </select>
        </div>
      </div>

      {/* Curated MX13 Genre Playlists */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-cyan-400" />
          <h2 className="font-display text-base font-bold">Curated MX13 Genre Playlists</h2>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {playlists.map((pl, idx) => {
            const name = pl.title || pl.name || `MX13 Playlist #${idx + 1}`;
            const plGenre = pl.genre || 'All';
            const active = selectedGenre === plGenre;
            return (
              <button
                key={pl.id || idx}
                type="button"
                onClick={() => setSelectedGenre(active ? 'All' : plGenre)}
                className={`mx-panel flex flex-col justify-between rounded-2xl p-4 text-left transition cursor-pointer hover:-translate-y-0.5 ${
                  active ? 'mx-glow-cyan border-cyan-400/60' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 font-mono-tech text-[10px] text-cyan-300">
                      {plGenre}
                    </span>
                    <Music className="h-4 w-4 text-purple-400" />
                  </div>
                  <h3 className="mt-3 font-display text-base font-bold">{name}</h3>
                  {pl.description && (
                    <p className="mt-1 text-xs text-[var(--text-secondary)]">{pl.description}</p>
                  )}
                </div>
                <div className="mt-4 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>{pl.curator || 'MX13 Editorial'}</span>
                  <span className="font-mono-tech text-amber-400">{pl.track_count || allTracks.length} tracks</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Monthly Remix Contests */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-400" />
          <h2 className="font-display text-base font-bold">Monthly Remix Contests</h2>
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {contests.map((c, idx) => (
            <div key={c.id || idx} className="mx-panel mx-glow-gold rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 font-mono-tech text-[10px] font-bold text-amber-300">
                    <Flame className="h-3 w-3" />
                    ACTIVE CONTEST
                  </span>
                  <span className="font-mono-tech text-[11px] text-cyan-400">{c.deadline || 'Monthly Cycle'}</span>
                </div>
                <h3 className="font-display text-lg font-bold">{c.title || c.name}</h3>
                <p className="text-xs text-[var(--text-secondary)]">{c.description}</p>
                <div className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-midnight)] px-3 py-1.5 text-xs font-semibold text-amber-300 border border-amber-400/30">
                  <Award className="h-4 w-4 shrink-0" />
                  Prize: {c.prize || (c.prize_cad ? `CAD $${c.prize_cad}` : 'Featured MX13 Release & Credits')}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleEnterContest(c)}
                className="mx-btn-gold inline-flex items-center justify-center gap-2 py-2.5 text-xs"
              >
                <Wand2 className="h-4 w-4" />
                Remix Contest Stems Now
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Staff Picks & One-Tap Play / Remix Feed */}
      <section className="mx-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-purple-400" />
            <h2 className="font-display text-base font-bold">MX13 Staff Picks &amp; Community Feed</h2>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {genres.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setSelectedGenre(g)}
                className={`rounded-full px-3 py-1 text-xs font-semibold cursor-pointer ${
                  selectedGenre === g
                    ? 'bg-cyan-400 text-black'
                    : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        {filteredTracks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-subtle)] p-8 text-center text-xs text-[var(--text-muted)]">
            No tracks match the selected genre and commercial rights filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredTracks.map((track, idx) => {
              const isPlaying = audioState.track?.id === track.id && audioState.playing;
              const cover =
                track.cover_url && !track.cover_url.includes('/assets/covers/')
                  ? resolveMediaUrl(track.cover_url)
                  : resolveMediaUrl(MX13_COVERS[idx % MX13_COVERS.length]);

              return (
                <div key={track.id} className="mx-elevated rounded-xl p-4 space-y-3">
                  <div className="flex items-center gap-3.5">
                    <img
                      src={cover}
                      onError={(e) => {
                        e.currentTarget.src = resolveMediaUrl('/assets/mx13-music-logo.png');
                      }}
                      alt={track.title}
                      className="h-16 w-16 shrink-0 rounded-xl object-cover border border-[var(--border-subtle)]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-display text-sm font-bold">{track.title}</span>
                        <span className="rounded-full bg-amber-500/15 border border-amber-400/35 px-2 py-0.5 font-mono-tech text-[9px] text-amber-300">
                          {track.generation_source || 'DEMO_SYNTH_PREVIEW'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-cyan-400">
                        {track.genre} · {track.bpm} BPM · {track.musical_key}
                      </div>
                      <div className="mt-1 inline-flex items-center gap-1 text-[10px] text-emerald-400">
                        <ShieldCheck className="h-3 w-3" />
                        {track.license_status || 'One-Stop Commercial & Remix Ready'}
                      </div>
                    </div>
                  </div>

                  {track.disclosure && (
                    <p className="text-[10px] text-[var(--text-muted)] line-clamp-2">{track.disclosure}</p>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handlePlay(track)}
                      className="mx-btn-primary flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-xs"
                    >
                      {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {isPlaying ? 'Pause' : 'Play'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemix(track)}
                      className="mx-btn-gold flex-1 inline-flex items-center justify-center gap-1.5 py-2 text-xs"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      One-Tap Remix
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
