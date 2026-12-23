import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  ExternalLink,
  Globe,
  Mail,
  Music,
  Plus,
  Quote,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { API_BASE, apiRequest, getAuthToken, resolveMediaUrl } from '../api/client';
import { useStudio } from '../context/StudioContext';

interface EpkRecord {
  id: string;
  artist_id?: string | null;
  title: string;
  headline: string;
  bio: string;
  press_quotes: string[];
  highlights: string[];
  contact_email: string;
  hero_image_url: string;
  export_url?: string;
  created_at?: string;
}

export const WebsiteEpkBuilder: React.FC = () => {
  const { artists, tracks, notify } = useStudio();
  const [epks, setEpks] = useState<EpkRecord[]>([]);
  const [selectedEpkId, setSelectedEpkId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [exporting, setExporting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Builder fields
  const [artistId, setArtistId] = useState<string>('');
  const [title, setTitle] = useState<string>('Mean Streets of 13th Street — Official Press Kit');
  const [headline, setHeadline] = useState<string>('Noir Synth-Rock & Cinematic Anthems from MX13 Entertainment');
  const [bio, setBio] = useState<string>(
    'Blending analog synthesis, dark cinematic storytelling, and studio-grade mastering inside MX13 Music Studios.'
  );
  const [contactEmail, setContactEmail] = useState<string>('press@mx13studios.com');
  const [heroImageUrl, setHeroImageUrl] = useState<string>('/assets/artist-studio-collective.png');
  const [pressQuotes, setPressQuotes] = useState<string[]>([
    '"A towering neon-noir anthem built with razor precision." — Sector 13 Zine',
  ]);
  const [highlights, setHighlights] = useState<string[]>([
    'One-Stop Master & Publishing Sync Cleared via MX13 Entertainment',
    'Full 16:9 Neo-Noir Music Video Storyboard & 24-bit WAV Stems Ready',
  ]);
  const [newQuote, setNewQuote] = useState<string>('');
  const [newHighlight, setNewHighlight] = useState<string>('');

  const hydrate = useCallback((epk: EpkRecord) => {
    setSelectedEpkId(epk.id);
    setArtistId(epk.artist_id || '');
    setTitle(epk.title || '');
    setHeadline(epk.headline || '');
    setBio(epk.bio || '');
    setContactEmail(epk.contact_email || 'press@mx13studios.com');
    setHeroImageUrl(epk.hero_image_url || '/assets/artist-studio-collective.png');
    setPressQuotes(Array.isArray(epk.press_quotes) ? epk.press_quotes : []);
    setHighlights(Array.isArray(epk.highlights) ? epk.highlights : []);
  }, []);

  const loadEpks = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ epks: EpkRecord[] }>('/api/v1/business/epks');
      const list = res.epks || [];
      setEpks(list);
      if (list.length > 0 && !selectedEpkId) {
        hydrate(list[0]);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load EPK pages');
    } finally {
      setLoading(false);
    }
  }, [hydrate, selectedEpkId]);

  useEffect(() => {
    void loadEpks();
  }, [loadEpks]);

  const featuredTracks = useMemo(() => {
    if (!artistId) return tracks.slice(0, 3);
    const matching = tracks.filter((t) => t.artist_id === artistId);
    return (matching.length > 0 ? matching : tracks).slice(0, 3);
  }, [artistId, tracks]);

  const handleCreateEpk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('Enter an EPK / Website title.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ epk: EpkRecord }>('/api/v1/business/epks', {
        method: 'POST',
        body: JSON.stringify({
          artist_id: artistId || null,
          title: title.trim(),
          headline: headline.trim(),
          bio: bio.trim(),
          press_quotes: pressQuotes,
          highlights,
          contact_email: contactEmail.trim() || 'press@mx13studios.com',
          hero_image_url: heroImageUrl.trim(),
        }),
      });
      setEpks((prev) => [res.epk, ...prev]);
      setSelectedEpkId(res.epk.id);
      notify(`Saved EPK "${res.epk.title}" — ready for standalone HTML export`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save EPK', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleExportHtml = async (id?: string) => {
    const targetId = id || selectedEpkId;
    if (!targetId) {
      notify('Save your EPK first to export standalone HTML.', 'warning');
      return;
    }
    setExporting(true);
    try {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}/api/v1/business/epks/${targetId}/export.html`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        throw new Error(`Export failed (HTTP ${res.status})`);
      }
      const htmlText = await res.text();
      const blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = (title || 'mx13_epk').replace(/[^a-zA-Z0-9_-]+/g, '_');
      a.href = url;
      a.download = `${slug}_epk.html`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('Downloaded standalone HTML Website & EPK package', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not export EPK HTML', 'error');
    } finally {
      setExporting(false);
    }
  };

  const applyArtistPreset = (nextArtistId: string) => {
    setArtistId(nextArtistId);
    const art = artists.find((a) => a.id === nextArtistId);
    if (!art) return;
    const ext = art as typeof art & { persona_title?: string; genre?: string };
    setTitle(`${art.name} — Official Press Kit`);
    setHeadline(`${ext.persona_title || art.tagline || ext.genre || 'MX13 Roster Artist'} · MX13 Entertainment`);
    if (art.bio) setBio(art.bio);
    if (art.avatar_url) setHeroImageUrl(art.avatar_url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-cyan-400">
            <Globe className="h-4 w-4" />
            Workspace 20 · Website &amp; EPK Builder
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">Artist Website &amp; Electronic Press Kit Studio</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Build press-ready artist websites with live preview and export self-contained standalone HTML files for promoters, sync agents, and blogs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void loadEpks()} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            onClick={() => void handleExportHtml()}
            disabled={exporting || !selectedEpkId}
            className="mx-btn-gold inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? 'Exporting HTML...' : 'Export Standalone HTML'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-rose-400" /> {errorMsg}
        </div>
      )}

      {/* Saved EPKs Bar */}
      <div className="mx-panel rounded-2xl p-3.5 flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-[var(--text-secondary)] mr-1">Saved EPKs ({epks.length}):</span>
        {epks.map((ep) => (
          <button
            key={ep.id}
            onClick={() => hydrate(ep)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer transition ${
              selectedEpkId === ep.id
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'mx-elevated text-[var(--text-secondary)] hover:border-cyan-400/40'
            }`}
          >
            {ep.title}
          </button>
        ))}
        <button
          onClick={() => {
            setSelectedEpkId(null);
            setTitle('New Artist EPK');
          }}
          className="mx-btn-ghost text-xs inline-flex items-center gap-1"
        >
          <Plus className="h-3.5 w-3.5" /> New EPK
        </button>
      </div>

      {/* Split Editor + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left Editor */}
        <form onSubmit={handleCreateEpk} className="xl:col-span-5 mx-panel rounded-2xl p-5 space-y-4">
          <h2 className="font-display text-sm font-bold flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-cyan-400" />
            EPK &amp; Site Configuration
          </h2>

          <div>
            <label className="block text-xs font-semibold mb-1">Autofill from Roster Artist</label>
            <select
              value={artistId}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => applyArtistPreset(e.target.value)}
              className="mx-input w-full text-xs"
            >
              <option value="">Custom / Standalone Artist</option>
              {artists.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Page Title *</label>
            <input
              value={title}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
              className="mx-input w-full text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Hero Headline</label>
            <input
              value={headline}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setHeadline(e.target.value)}
              className="mx-input w-full text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Press Biography</label>
            <textarea
              rows={4}
              value={bio}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setBio(e.target.value)}
              className="mx-input w-full text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Booking &amp; Press Email</label>
              <input
                type="email"
                value={contactEmail}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setContactEmail(e.target.value)}
                className="mx-input w-full text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Hero Image Path / URL</label>
              <input
                value={heroImageUrl}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setHeroImageUrl(e.target.value)}
                className="mx-input w-full text-xs font-mono-tech"
              />
            </div>
          </div>

          {/* Highlights */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold">Career &amp; Sync Highlights</label>
            <div className="flex gap-2">
              <input
                value={newHighlight}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewHighlight(e.target.value)}
                placeholder="Add highlight bullet..."
                className="mx-input flex-1 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newHighlight.trim()) return;
                  setHighlights((prev) => [...prev, newHighlight.trim()]);
                  setNewHighlight('');
                }}
                className="mx-btn-ghost text-xs"
              >
                Add
              </button>
            </div>
            <div className="space-y-1">
              {highlights.map((h, i) => (
                <div key={i} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-midnight)] px-3 py-1.5 text-xs">
                  <span className="truncate">{h}</span>
                  <button
                    type="button"
                    onClick={() => setHighlights((prev) => prev.filter((_, idx) => idx !== i))}
                    className="text-rose-400 cursor-pointer"
                    aria-label="Remove highlight"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Press Quotes */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold">Press Quotes</label>
            <div className="flex gap-2">
              <input
                value={newQuote}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewQuote(e.target.value)}
                placeholder='Add quote ("..." — Publication)'
                className="mx-input flex-1 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newQuote.trim()) return;
                  setPressQuotes((prev) => [...prev, newQuote.trim()]);
                  setNewQuote('');
                }}
                className="mx-btn-ghost text-xs"
              >
                Add
              </button>
            </div>
            <div className="space-y-1">
              {pressQuotes.map((q, i) => (
                <div key={i} className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-midnight)] px-3 py-1.5 text-xs">
                  <span className="truncate">{q}</span>
                  <button
                    type="button"
                    onClick={() => setPressQuotes((prev) => prev.filter((_, idx) => idx !== i))}
                    className="text-rose-400 cursor-pointer"
                    aria-label="Remove quote"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <button type="submit" disabled={saving} className="mx-btn-primary w-full text-xs">
            {saving ? 'Saving EPK...' : 'Save EPK Snapshot to Studio'}
          </button>
        </form>

        {/* Right Live Interactive Preview */}
        <div className="xl:col-span-7 mx-panel rounded-2xl overflow-hidden flex flex-col">
          <div className="bg-[var(--bg-graphite)] border-b border-[var(--border-subtle)] px-4 py-2.5 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              <span className="ml-2 font-mono-tech text-[11px] text-[var(--text-muted)]">
                preview://mx13studios.com/epk/{selectedEpkId ? selectedEpkId.slice(0, 8) : 'draft'}
              </span>
            </div>
            <span className="font-mono-tech text-[10px] text-cyan-400">LIVE PREVIEW</span>
          </div>

          <div className="p-6 md:p-8 space-y-6 bg-[#090c14] text-slate-100 flex-1">
            {/* Hero */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 border-b border-slate-800 pb-6">
              <img
                src={resolveMediaUrl(heroImageUrl)}
                alt={title}
                onError={(e) => {
                  const fallback = resolveMediaUrl('/assets/artist-studio-collective.png');
                  if (e.currentTarget.src !== fallback) {
                    e.currentTarget.src = fallback;
                  }
                }}
                className="h-28 w-28 rounded-2xl object-cover border-2 border-cyan-400/50 shadow-2xl shrink-0"
              />
              <div>
                <span className="inline-block rounded-full bg-amber-500/15 border border-amber-400/40 px-3 py-0.5 font-mono-tech text-[10px] uppercase tracking-widest text-amber-300">
                  MX13 Entertainment · Official EPK
                </span>
                <h2 className="font-display text-2xl font-bold mt-2 text-white">{title || 'Untitled Artist EPK'}</h2>
                <p className="text-sm text-cyan-300 mt-1">{headline}</p>
              </div>
            </div>

            {/* Bio */}
            <div className="space-y-2">
              <h3 className="font-mono-tech text-[11px] uppercase tracking-widest text-slate-400">Biography</h3>
              <p className="text-sm leading-relaxed text-slate-200">{bio}</p>
            </div>

            {/* Featured Tracks */}
            <div className="space-y-2.5">
              <h3 className="font-mono-tech text-[11px] uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                <Music className="h-3.5 w-3.5 text-cyan-400" /> Featured Studio Tracks
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {featuredTracks.map((tr) => (
                  <div key={tr.id} className="rounded-xl bg-slate-900/90 border border-slate-800 p-3">
                    <div className="font-semibold text-xs text-white truncate">{tr.title}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {tr.genre} · {tr.bpm} BPM
                    </div>
                    <div className="font-mono-tech text-[10px] text-cyan-400 mt-1.5">
                      {tr.isrc || 'Studio Master'}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Highlights */}
            {highlights.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-mono-tech text-[11px] uppercase tracking-widest text-slate-400">Highlights &amp; Sync</h3>
                <ul className="space-y-1.5 text-xs text-slate-200">
                  {highlights.map((h, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="text-amber-400">▸</span>
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Press Quotes */}
            {pressQuotes.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-mono-tech text-[11px] uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                  <Quote className="h-3.5 w-3.5 text-purple-400" /> Press Acclaim
                </h3>
                <div className="space-y-2">
                  {pressQuotes.map((q, i) => (
                    <blockquote
                      key={i}
                      className="rounded-r-xl border-l-2 border-cyan-400 bg-slate-900/80 px-4 py-2.5 text-xs italic text-slate-200"
                    >
                      {q}
                    </blockquote>
                  ))}
                </div>
              </div>
            )}

            {/* Footer / MX13 Brand Links */}
            <div className="border-t border-slate-800 pt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-400">
              <div className="flex items-center gap-2">
                <Mail className="h-3.5 w-3.5 text-amber-400" />
                <span>Booking &amp; Press: <strong className="text-white">{contactEmail}</strong></span>
              </div>
              <div className="flex items-center gap-3 font-mono-tech text-[11px] text-[var(--accent-cyan)]">
                <span className="inline-flex items-center gap-1">MX13 Records <ExternalLink className="h-3 w-3" /></span>
                <span className="inline-flex items-center gap-1">MX13 Distribution <ExternalLink className="h-3 w-3" /></span>
                <span className="inline-flex items-center gap-1 text-amber-400">MX13 Music</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
