import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Gamepad2,
  Palette,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../api/client';
import { useStudio } from '../context/StudioContext';
import type { Artist } from '../types';

const MX13_AVATAR_ASSETS = [
  { label: 'Rabbit Holes Vinyl', url: '/assets/album-rabbit-holes.png' },
  { label: 'Midnight Frequency', url: '/assets/album-midnight-frequency.png' },
  { label: 'Glass & Cedar', url: '/assets/album-glass-cedar.png' },
  { label: 'Sub-Bass Meridian', url: '/assets/album-sub-bass-meridian.png' },
  { label: 'Studio Console', url: '/assets/studio-console.png' },
  { label: 'Session Collective', url: '/assets/artist-studio-collective.png' },
  { label: 'MX13 Monogram', url: '/assets/mx13-music-logo.png' },
];

const ARTIST_TYPES = [
  'Real Recording Artist',
  'Virtual AI Musician',
  'Band / Collective',
  'DJ / Electronic Producer',
  'Record Label Imprint',
  'Fictional / Animated Character Performer',
];

const CONSENT_STATUSES = [
  'Verified Rights Holder',
  'Original Synthetic Persona (No Clone)',
  'Signed Talent Agreement On File',
  'Pending Legal Verification',
];

interface ArtistFormState {
  id: string | null;
  name: string;
  artist_type: string;
  persona_title: string;
  genre: string;
  subgenre: string;
  bio: string;
  visual_identity: string;
  vocal_profile_summary: string;
  personality: string;
  avatar_url: string;
  genre_dna_text: string;
  mx13_universe_link: string;
  brand_colors: [string, string, string];
  instagram: string;
  youtube: string;
  tiktok: string;
  website: string;
  consent_status: string;
  consent_holder: string;
  roster_status: string;
}

const EMPTY_FORM: ArtistFormState = {
  id: null,
  name: '',
  artist_type: 'Virtual AI Musician',
  persona_title: '',
  genre: 'Cyber-Metal',
  subgenre: 'Industrial Arena',
  bio: '',
  visual_identity: '',
  vocal_profile_summary: '',
  personality: '',
  avatar_url: '/assets/album-rabbit-holes.png',
  genre_dna_text: 'Alternative Rock, Analog Synthwave, Indie Soul',
  mx13_universe_link: 'MX13 Records — Independent Label Roster',
  brand_colors: ['#06D6F0', '#11141C', '#D9B66C'],
  instagram: '',
  youtube: '',
  tiktok: '',
  website: '',
  consent_status: 'Original Synthetic Persona (No Clone)',
  consent_holder: 'MX13 Music Studios',
  roster_status: 'active',
};

function getDisplayAvatar(artist: Artist, idx = 0): string {
  const n = artist.name.toLowerCase();
  if (artist.avatar_url && !artist.avatar_url.includes('/assets/artists/')) {
    return resolveMediaUrl(artist.avatar_url);
  }
  if (n.includes('kaelen')) return resolveMediaUrl('/assets/album-midnight-frequency.png');
  if (n.includes('nora')) return resolveMediaUrl('/assets/album-glass-cedar.png');
  if (n.includes('vespera')) return resolveMediaUrl('/assets/album-sub-bass-meridian.png');
  if (n.includes('elena')) return resolveMediaUrl('/assets/studio-console.png');
  if (n.includes('mean streets')) return resolveMediaUrl('/assets/album-rabbit-holes.png');
  return resolveMediaUrl(MX13_AVATAR_ASSETS[idx % MX13_AVATAR_ASSETS.length].url);
}

function artistToForm(artist: Artist): ArtistFormState {
  const raw = artist as unknown as {
    persona_title?: string;
    genre?: string;
    subgenre?: string;
    visual_identity?: string;
    vocal_profile_summary?: string;
    brand_colors?: string[];
    tags?: string[];
    roster_status?: string;
  };
  const links = artist.social_links || {};
  const colors = raw.brand_colors && raw.brand_colors.length >= 3
    ? [raw.brand_colors[0], raw.brand_colors[1], raw.brand_colors[2]] as [string, string, string]
    : ['#00E5FF', '#10141F', '#F5B700'] as [string, string, string];

  const dna = raw.tags?.length ? raw.tags : artist.genre_dna || [];
  let avatar = artist.avatar_url || '/assets/mx13-music-logo.png';
  if (avatar.includes('/assets/artists/')) {
    const n = artist.name.toLowerCase();
    if (n.includes('kaelen')) avatar = '/assets/album-midnight-frequency.png';
    else if (n.includes('nora')) avatar = '/assets/album-glass-cedar.png';
    else if (n.includes('vespera')) avatar = '/assets/album-sub-bass-meridian.png';
    else if (n.includes('elena')) avatar = '/assets/studio-console.png';
    else if (n.includes('mean streets')) avatar = '/assets/album-rabbit-holes.png';
    else avatar = '/assets/mx13-music-logo.png';
  }

  return {
    id: artist.id,
    name: artist.name || '',
    artist_type: links.artist_type || artist.artist_type || 'Virtual AI Musician',
    persona_title: raw.persona_title || artist.tagline || '',
    genre: raw.genre || dna[0] || 'Cyber-Metal',
    subgenre: raw.subgenre || '',
    bio: artist.bio || '',
    visual_identity: raw.visual_identity || artist.visual_style || '',
    vocal_profile_summary: raw.vocal_profile_summary || artist.voice_identity || '',
    personality: links.personality || artist.personality || '',
    avatar_url: avatar,
    genre_dna_text: dna.join(', '),
    mx13_universe_link: links.mx13_universe_link || artist.mx13_universe_link || '',
    brand_colors: colors,
    instagram: links.instagram || '',
    youtube: links.youtube || '',
    tiktok: links.tiktok || '',
    website: links.website || '',
    consent_status: links.consent_status || artist.voice_consent_status || 'Verified Rights Holder',
    consent_holder: links.consent_holder || artist.voice_consent_holder || 'MX13 Entertainment',
    roster_status: raw.roster_status || 'active',
  };
}

export const ArtistForge: React.FC = () => {
  const { artists, refreshAll, notify } = useStudio();
  const [form, setForm] = useState<ArtistFormState>(() =>
    artists[0] ? artistToForm(artists[0]) : { ...EMPTY_FORM }
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState('');

  const filteredArtists = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return artists;
    return artists.filter((a) => a.name.toLowerCase().includes(q) || a.bio.toLowerCase().includes(q));
  }, [artists, search]);

  const handleSelectArtist = (artist: Artist) => {
    setForm(artistToForm(artist));
  };

  const handleNewArtist = () => {
    setForm({ ...EMPTY_FORM });
  };

  const handleCustomAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      notify('Avatar image must be under 3 MB for local persistence.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, avatar_url: reader.result as string }));
        notify(`Loaded custom avatar "${file.name}"`, 'success');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      notify('Artist name is required.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const tags = form.genre_dna_text
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        name: form.name.trim(),
        persona_title: form.persona_title.trim(),
        genre: form.genre.trim() || 'Electronic',
        subgenre: form.subgenre.trim(),
        bio: form.bio.trim(),
        visual_identity: form.visual_identity.trim(),
        vocal_profile_summary: form.vocal_profile_summary.trim(),
        avatar_url: form.avatar_url,
        banner_url: form.avatar_url,
        brand_colors: form.brand_colors,
        tags,
        social_links: {
          instagram: form.instagram.trim(),
          youtube: form.youtube.trim(),
          tiktok: form.tiktok.trim(),
          website: form.website.trim(),
          artist_type: form.artist_type,
          personality: form.personality.trim(),
          mx13_universe_link: form.mx13_universe_link.trim(),
          consent_status: form.consent_status,
          consent_holder: form.consent_holder.trim(),
        },
        roster_status: form.roster_status,
      };

      if (form.id) {
        await apiRequest(`/api/v1/artists/${form.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        notify(`Updated artist "${form.name}"`, 'success');
      } else {
        const res = await apiRequest<{ artist: Artist }>('/api/v1/artists', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (res.artist) setForm(artistToForm(res.artist));
        notify(`Created artist "${form.name}" in MX13 Roster`, 'success');
      }
      await refreshAll();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not save artist', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!form.id) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/v1/artists/${form.id}`, { method: 'DELETE' });
      notify(`Deleted artist "${form.name}"`, 'info');
      await refreshAll();
      setForm({ ...EMPTY_FORM });
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not delete artist', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">03 · Artist Forge</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Build &amp; persist real artists, virtual AI musicians, bands, DJs, labels, and MX13 character performers.
          </p>
        </div>
        <button onClick={handleNewArtist} className="mx-btn-primary inline-flex items-center gap-2 text-xs">
          <Plus className="h-4 w-4" />
          New Artist Persona
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Roster Sidebar */}
        <aside className="mx-panel rounded-2xl p-4 space-y-3 xl:col-span-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold">
              <Users className="h-4 w-4 text-cyan-400" />
              MX13 Roster ({artists.length})
            </span>
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter artists..."
            className="mx-input w-full text-xs"
          />
          <div className="space-y-2 max-h-[680px] overflow-y-auto pr-1">
            {filteredArtists.map((artist, idx) => {
              const selected = form.id === artist.id;
              const raw = artist as unknown as { persona_title?: string; genre?: string; brand_colors?: string[] };
              return (
                <button
                  key={artist.id}
                  onClick={() => handleSelectArtist(artist)}
                  className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition cursor-pointer ${
                    selected
                      ? 'border-cyan-400 bg-cyan-500/10'
                      : 'mx-elevated hover:border-cyan-400/40'
                  }`}
                >
                  <img
                    src={getDisplayAvatar(artist, idx)}
                    onError={(e) => {
                      e.currentTarget.src = resolveMediaUrl('/assets/mx13-music-logo.png');
                    }}
                    alt={artist.name}
                    className="h-12 w-12 shrink-0 rounded-xl object-cover border border-[var(--border-subtle)]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-display text-sm font-bold">{artist.name}</div>
                    <div className="truncate text-[11px] text-cyan-400">
                      {raw.genre || artist.genre_dna?.[0] || 'MX13'} · {raw.persona_title || artist.tagline || 'Artist'}
                    </div>
                    <div className="mt-1 flex items-center gap-1">
                      {(raw.brand_colors || ['#00E5FF', '#10141F', '#F5B700']).slice(0, 3).map((hex, cIdx) => (
                        <span
                          key={`${artist.id}-c-${cIdx}`}
                          className="h-2.5 w-2.5 rounded-full border border-white/20"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Artist Forge Editor */}
        <form onSubmit={(e) => void handleSave(e)} className="mx-panel rounded-2xl p-6 space-y-5 xl:col-span-8">
          {/* Identity Preview Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[var(--bg-midnight)] p-4 border border-[var(--border-subtle)]">
            <div className="flex items-center gap-4">
              <img
                src={resolveMediaUrl(form.avatar_url)}
                onError={(e) => {
                  e.currentTarget.src = resolveMediaUrl('/assets/mx13-music-logo.png');
                }}
                alt={form.name || 'Artist Avatar'}
                className="h-16 w-16 rounded-2xl object-cover border-2"
                style={{ borderColor: form.brand_colors[0] }}
              />
              <div>
                <div className="font-display text-lg font-bold">{form.name || 'Untitled MX13 Performer'}</div>
                <div className="text-xs text-cyan-400">{form.artist_type} · {form.genre}</div>
                <div className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                  <ShieldCheck className="h-3 w-3" />
                  {form.consent_status}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {form.id && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  disabled={deleting}
                  className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs text-rose-400 border-rose-500/30 hover:border-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="mx-btn-primary inline-flex items-center gap-2 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : form.id ? 'Save Changes' : 'Create Artist'}
              </button>
            </div>
          </div>

          {/* Avatar Selector (All 7 MX13 Assets + Custom Upload) */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">
                MX13 Official Avatar Gallery &amp; Custom Upload
              </label>
              <label className="mx-btn-ghost inline-flex items-center gap-1.5 py-1 px-2.5 text-[11px] cursor-pointer">
                <Upload className="h-3.5 w-3.5 text-cyan-400" />
                Upload Custom Image
                <input type="file" accept="image/*" className="hidden" onChange={handleCustomAvatarUpload} />
              </label>
            </div>
            <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-7">
              {MX13_AVATAR_ASSETS.map((asset) => {
                const selected = form.avatar_url === asset.url;
                return (
                  <button
                    key={asset.url}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, avatar_url: asset.url }))}
                    className={`group relative overflow-hidden rounded-xl border p-1 transition cursor-pointer ${
                      selected
                        ? 'border-cyan-400 ring-2 ring-cyan-400/40'
                        : 'border-[var(--border-subtle)] hover:border-cyan-400/50'
                    }`}
                  >
                    <img
                      src={resolveMediaUrl(asset.url)}
                      alt={asset.label}
                      className="h-14 w-full rounded-lg object-cover"
                    />
                    <div className="mt-1 truncate text-center text-[10px] font-medium text-[var(--text-secondary)]">
                      {asset.label}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Core Profile */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Artist / Act Name *</label>
              <input
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                className="mx-input w-full"
                placeholder="e.g., Kaelen Vance"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Performer Type</label>
              <select
                value={form.artist_type}
                onChange={(e) => setForm((p) => ({ ...p, artist_type: e.target.value }))}
                className="mx-input w-full"
              >
                {ARTIST_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Persona Title / Tagline</label>
              <input
                value={form.persona_title}
                onChange={(e) => setForm((p) => ({ ...p, persona_title: e.target.value }))}
                className="mx-input w-full"
                placeholder="e.g., Analog Synthwave Producer & Vocalist"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Primary Genre</label>
                <input
                  value={form.genre}
                  onChange={(e) => setForm((p) => ({ ...p, genre: e.target.value }))}
                  className="mx-input w-full"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Subgenre</label>
                <input
                  value={form.subgenre}
                  onChange={(e) => setForm((p) => ({ ...p, subgenre: e.target.value }))}
                  className="mx-input w-full"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Biography &amp; Backstory</label>
            <textarea
              rows={3}
              value={form.bio}
              onChange={(e) => setForm((p) => ({ ...p, bio: e.target.value }))}
              className="mx-input w-full"
              placeholder="Origin story, musical evolution, thematic motifs..."
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Clothing &amp; Visual Style
              </label>
              <textarea
                rows={2}
                value={form.visual_identity}
                onChange={(e) => setForm((p) => ({ ...p, visual_identity: e.target.value }))}
                className="mx-input w-full text-xs"
                placeholder="Minimalist monochrome stagewear, warm tungsten lighting, vintage modular rig..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Voice Identity &amp; Timbre
              </label>
              <textarea
                rows={2}
                value={form.vocal_profile_summary}
                onChange={(e) => setForm((p) => ({ ...p, vocal_profile_summary: e.target.value }))}
                className="mx-input w-full text-xs"
                placeholder="Commanding gritty tenor with metallic harmonics..."
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Personality &amp; Stage Energy</label>
              <input
                value={form.personality}
                onChange={(e) => setForm((p) => ({ ...p, personality: e.target.value }))}
                className="mx-input w-full text-xs"
                placeholder="Focused, intimate, late-night studio precision"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">Genre DNA Tags (comma-separated)</label>
              <input
                value={form.genre_dna_text}
                onChange={(e) => setForm((p) => ({ ...p, genre_dna_text: e.target.value }))}
                className="mx-input w-full text-xs"
                placeholder="Cyber-Metal, Dark Synth, Industrial Anthem"
              />
            </div>
          </div>

          {/* MX13 Universe Continuity */}
          <div className="mx-elevated rounded-xl p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-400">
              <Gamepad2 className="h-4 w-4" />
              Label Imprint &amp; Catalogue Affiliation
            </div>
            <input
              value={form.mx13_universe_link}
              onChange={(e) => setForm((p) => ({ ...p, mx13_universe_link: e.target.value }))}
              className="mx-input w-full text-xs"
              placeholder="e.g., MX13 Records — Independent Label Roster"
            />
          </div>

          {/* Brand Kit Colors + Social Links */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="mx-elevated rounded-xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-cyan-400">
                <Palette className="h-4 w-4" />
                Branding Kit Colors
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['Primary', 'Surface', 'Accent'] as const).map((label, idx) => (
                  <div key={label} className="space-y-1">
                    <span className="block text-[10px] text-[var(--text-muted)]">{label}</span>
                    <div className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-midnight)] p-1.5 border border-[var(--border-subtle)]">
                      <input
                        type="color"
                        value={form.brand_colors[idx]}
                        onChange={(e) => {
                          const next: [string, string, string] = [...form.brand_colors] as [string, string, string];
                          next[idx] = e.target.value;
                          setForm((p) => ({ ...p, brand_colors: next }));
                        }}
                        className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
                      />
                      <span className="font-mono-tech text-[10px]">{form.brand_colors[idx]}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mx-elevated rounded-xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-purple-400">
                <Sparkles className="h-4 w-4" />
                Social &amp; Web Links
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={form.instagram}
                  onChange={(e) => setForm((p) => ({ ...p, instagram: e.target.value }))}
                  placeholder="Instagram URL"
                  className="mx-input text-xs py-1.5"
                />
                <input
                  value={form.youtube}
                  onChange={(e) => setForm((p) => ({ ...p, youtube: e.target.value }))}
                  placeholder="YouTube URL"
                  className="mx-input text-xs py-1.5"
                />
                <input
                  value={form.tiktok}
                  onChange={(e) => setForm((p) => ({ ...p, tiktok: e.target.value }))}
                  placeholder="TikTok URL"
                  className="mx-input text-xs py-1.5"
                />
                <input
                  value={form.website}
                  onChange={(e) => setForm((p) => ({ ...p, website: e.target.value }))}
                  placeholder="Official Website / EPK"
                  className="mx-input text-xs py-1.5"
                />
              </div>
            </div>
          </div>

          {/* Rights & Consent Record */}
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
              <UserCheck className="h-4 w-4" />
              Rights, Likeness &amp; Vocal Consent Record
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Consent Status</label>
                <select
                  value={form.consent_status}
                  onChange={(e) => setForm((p) => ({ ...p, consent_status: e.target.value }))}
                  className="mx-input w-full text-xs"
                >
                  {CONSENT_STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Rights / Consent Holder</label>
                <input
                  value={form.consent_holder}
                  onChange={(e) => setForm((p) => ({ ...p, consent_holder: e.target.value }))}
                  className="mx-input w-full text-xs"
                  placeholder="MX13 Entertainment / Artist Legal Name"
                />
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-emerald-300/80">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              All vocal cloning requires verified legal consent in Voice Studio before synthesis.
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
