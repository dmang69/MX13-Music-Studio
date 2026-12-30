import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Download,
  FileCheck2,
  Globe,
  Image as ImageIcon,
  Layers,
  Music,
  Percent,
  Plus,
  RefreshCw,
  Scale,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { API_BASE, apiRequest, getAuthToken, resolveMediaUrl } from '../api/client';
import { useStudio } from '../context/StudioContext';
import { OriginBadge, StateBanner } from '../components/StudioPrimitives';
import type { Track } from '../types';

interface StoreDeliveryItem {
  id: string;
  release_id: string;
  dsp_name: string;
  distribution_mode: string;
  status: string;
  external_reference?: string | null;
  updated_at?: string | null;
}

interface ReleaseRecord {
  id: string;
  artist_id?: string | null;
  title: string;
  release_type: string;
  upc: string;
  label_name: string;
  genre: string;
  language: string;
  release_date: string;
  explicit: boolean;
  copyright_c: string;
  copyright_p: string;
  artwork_id?: string | null;
  cover_art_url: string;
  track_ids: string[];
  target_dsps: string[];
  territories: string[];
  distribution_mode: string;
  status: string;
  user_approved: boolean;
  package_url?: string;
  submitted_at?: string | null;
  store_deliveries?: StoreDeliveryItem[];
}

interface ValidationReport {
  valid: boolean;
  errors: string[];
  warnings: string[];
  pricing_summary?: {
    release_type: string;
    track_count: number;
    optional_distribution_fee_cad: number;
    sandbox_packaging_fee_cad: number;
    royalty_retention_percent: number;
    note: string;
  };
}

interface SplitRow {
  collaborator_name: string;
  collaborator_email: string;
  role: string;
  percentage: number;
  accepted: boolean;
}

interface CatalogueItem {
  track_id: string;
  title: string;
  artist_id?: string | null;
  artist_name: string;
  genre: string;
  bpm: number;
  musical_key: string;
  isrc?: string;
  upc?: string | null;
  release_id?: string | null;
  release_status: string;
  generation_source: string;
  version_number: number;
  duplicate_warning: boolean;
}

interface CatalogueDuplicate {
  track_id: string;
  title: string;
  isrc?: string;
  reason: string;
}

interface CatalogueResponse {
  items: CatalogueItem[];
  duplicates: CatalogueDuplicate[];
  totals: {
    tracks: number;
    releases: number;
    assigned_isrcs: number;
    duplicate_flags: number;
  };
}

const WIZARD_STEPS = [
  { id: 1, label: 'Release Type', short: 'Type' },
  { id: 2, label: 'Mastered Tracks', short: 'Tracks' },
  { id: 3, label: 'Metadata & AI Disclosure', short: 'Metadata' },
  { id: 4, label: 'Artist Profiles', short: 'Artists' },
  { id: 5, label: 'Cover Artwork', short: 'Artwork' },
  { id: 6, label: 'Rights & Ownership', short: 'Rights' },
  { id: 7, label: 'Credits & Splits', short: 'Splits' },
  { id: 8, label: 'Territories & DSPs', short: 'DSPs' },
  { id: 9, label: 'Release Date', short: 'Date' },
  { id: 10, label: 'Pre-Flight Validation', short: 'Validate' },
  { id: 11, label: 'Pricing & 3-Yr Cost', short: 'Pricing' },
  { id: 12, label: 'User Approval', short: 'Approve' },
  { id: 13, label: 'Submit / Export', short: 'Submit' },
  { id: 14, label: 'Store Timelines', short: 'Status' },
] as const;

const RELEASE_TYPES = [
  { id: 'single', label: 'Single', desc: '1–3 tracks, under 30 minutes', feeCad: 14 },
  { id: 'ep', label: 'EP', desc: '2–6 tracks, extended play', feeCad: 29 },
  { id: 'album', label: 'Album', desc: '7+ tracks, full-length LP', feeCad: 49 },
  { id: 'compilation', label: 'Compilation', desc: 'Multi-artist or catalogue collection', feeCad: 49 },
  { id: 'deluxe', label: 'Deluxe Edition', desc: 'Expanded album with bonus cuts / stems', feeCad: 49 },
] as const;

const DSP_DESTINATIONS = [
  'Spotify',
  'Apple Music',
  'Amazon Music',
  'YouTube Music',
  'TikTok',
  'Instagram / Facebook',
  'Deezer',
  'TIDAL',
  'Pandora',
  'Bandcamp',
  'SoundCloud',
  'Qobuz',
];

const TERRITORY_PRESETS = [
  'Worldwide',
  'Canada (CA)',
  'United States (US)',
  'United Kingdom (GB)',
  'European Union (EU)',
  'Japan (JP)',
  'Australia & NZ (ANZ)',
  'Latin America (LATAM)',
];

const LIFECYCLE_STATES = [
  { key: 'draft', label: 'Draft' },
  { key: 'metadata_checked', label: 'Metadata Validated' },
  { key: 'rights_verified', label: 'Rights & Splits Cleared' },
  { key: 'user_approved', label: 'User Approved' },
  { key: 'sandbox_packaged', label: 'Sandbox Packaged' },
  { key: 'partner_queued', label: 'Partner Queued' },
  { key: 'dsp_ingested', label: 'DSP Ingested' },
  { key: 'qa_review', label: 'Store QA Review' },
  { key: 'scheduled', label: 'Scheduled for Release' },
  { key: 'partner_confirmed_live', label: 'Partner Confirmed Live' },
  { key: 'takedown_archived', label: 'Takedown / Archived' },
] as const;

function getTrackCover(track: Track): string {
  const extended = track as Track & { cover_art_url?: string };
  return track.cover_url || extended.cover_art_url || '/assets/album-rabbit-holes.png';
}

export const DistributionCentre: React.FC = () => {
  const { artists, tracks, setActiveWorkspace, notify } = useStudio();

  const [activeTab, setActiveTab] = useState<'wizard' | 'catalogue'>('wizard');
  const [step, setStep] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [validating, setValidating] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [downloadingZip, setDownloadingZip] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [releases, setReleases] = useState<ReleaseRecord[]>([]);
  const [selectedReleaseId, setSelectedReleaseId] = useState<string | null>(null);

  // Form state for current release
  const [title, setTitle] = useState<string>('New MX13 Release');
  const [releaseType, setReleaseType] = useState<string>('single');
  const [artistId, setArtistId] = useState<string>('');
  const [labelName, setLabelName] = useState<string>('MX13 Entertainment');
  const [genre, setGenre] = useState<string>('Dark Synth-Rock');
  const [language, setLanguage] = useState<string>('en');
  const [upc, setUpc] = useState<string>('');
  const [releaseDate, setReleaseDate] = useState<string>('2026-07-15');
  const [explicit, setExplicit] = useState<boolean>(false);
  const [aiContentDeclaration, setAiContentDeclaration] = useState<string>('Human-Directed AI Assisted (Disclosure Recorded)');
  const [aiDisclosureConfirmed, setAiDisclosureConfirmed] = useState<boolean>(true);
  const [copyrightC, setCopyrightC] = useState<string>('© 2026 MX13 Entertainment');
  const [copyrightP, setCopyrightP] = useState<string>('℗ 2026 MX13 Entertainment');
  const [coverArtUrl, setCoverArtUrl] = useState<string>('/assets/album-rabbit-holes.png');
  const [trackIds, setTrackIds] = useState<string[]>([]);
  const [targetDsps, setTargetDsps] = useState<string[]>([
    'Spotify',
    'Apple Music',
    'Amazon Music',
    'YouTube Music',
    'TikTok',
    'Instagram / Facebook',
    'Deezer',
    'TIDAL',
    'Pandora',
    'Bandcamp',
  ]);
  const [territories, setTerritories] = useState<string[]>(['Worldwide']);

  // Splits state
  const [splits, setSplits] = useState<SplitRow[]>([
    { collaborator_name: 'Dan Owings', collaborator_email: 'dan@mx13studios.com', role: 'Executive Producer / Songwriter', percentage: 70, accepted: true },
    { collaborator_name: 'MX13 Publishing', collaborator_email: 'publishing@mx13studios.com', role: 'Label & Administration', percentage: 30, accepted: true },
  ]);
  const [savingSplits, setSavingSplits] = useState<boolean>(false);

  // Validation & Submission state
  const [validationReport, setValidationReport] = useState<ValidationReport | null>(null);
  const [userApproved, setUserApproved] = useState<boolean>(false);
  const [rightsAttested, setRightsAttested] = useState<boolean>(true);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);

  // Catalogue state
  const [catalogue, setCatalogue] = useState<CatalogueResponse | null>(null);
  const [catQuery, setCatQuery] = useState<string>('');

  const hydrateRelease = useCallback((rel: ReleaseRecord) => {
    setSelectedReleaseId(rel.id);
    setTitle(rel.title || '');
    setReleaseType(rel.release_type || 'single');
    setArtistId(rel.artist_id || '');
    setLabelName(rel.label_name || 'MX13 Entertainment');
    setGenre(rel.genre || 'Electronic');
    setLanguage(rel.language || 'en');
    setUpc(rel.upc || '');
    setReleaseDate(rel.release_date || '2026-07-15');
    setExplicit(Boolean(rel.explicit));
    setCopyrightC(rel.copyright_c || '© 2026 MX13 Entertainment');
    setCopyrightP(rel.copyright_p || '℗ 2026 MX13 Entertainment');
    setCoverArtUrl(rel.cover_art_url || '/assets/album-rabbit-holes.png');
    setTrackIds(Array.isArray(rel.track_ids) ? rel.track_ids : []);
    setTargetDsps(Array.isArray(rel.target_dsps) && rel.target_dsps.length > 0 ? rel.target_dsps : DSP_DESTINATIONS.slice(0, 10));
    setTerritories(Array.isArray(rel.territories) && rel.territories.length > 0 ? rel.territories : ['Worldwide']);
    setUserApproved(Boolean(rel.user_approved));
    setValidationReport(null);
    setSubmitNotice(null);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [relRes, catRes] = await Promise.all([
        apiRequest<{ releases: ReleaseRecord[] }>('/api/v1/distribution/releases'),
        apiRequest<CatalogueResponse>('/api/v1/distribution/catalogue'),
      ]);
      const list = relRes.releases || [];
      setReleases(list);
      setCatalogue(catRes);
      if (list.length > 0 && !selectedReleaseId) {
        hydrateRelease(list[0]);
      } else if (list.length === 0 && tracks.length > 0 && trackIds.length === 0) {
        setTrackIds([tracks[0].id]);
        if (artists[0]) setArtistId(artists[0].id);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load distribution workspace';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  }, [artists, hydrateRelease, selectedReleaseId, trackIds.length, tracks]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedReleaseId) return;
    let active = true;
    apiRequest<{ splits: SplitRow[] }>(`/api/v1/business/splits/${selectedReleaseId}`)
      .then((res) => {
        if (active && Array.isArray(res.splits) && res.splits.length > 0) {
          setSplits(res.splits);
        }
      })
      .catch(() => {
        // Keep current splits draft if none persisted yet
      });
    return () => {
      active = false;
    };
  }, [selectedReleaseId]);

  const currentRelease = useMemo(
    () => releases.find((r) => r.id === selectedReleaseId) || null,
    [releases, selectedReleaseId]
  );

  const splitsTotal = useMemo(
    () => Math.round(splits.reduce((acc, s) => acc + (Number(s.percentage) || 0), 0) * 100) / 100,
    [splits]
  );

  const selectedTracks = useMemo(
    () => tracks.filter((t) => trackIds.includes(t.id)),
    [tracks, trackIds]
  );

  const startNewReleaseDraft = () => {
    setSelectedReleaseId(null);
    setTitle('Untitled MX13 Release');
    setReleaseType('single');
    setArtistId(artists[0]?.id || '');
    setLabelName('MX13 Entertainment');
    setGenre(tracks[0]?.genre || 'Dark Synth-Rock');
    setLanguage('en');
    setUpc('');
    setReleaseDate('2026-08-01');
    setExplicit(false);
    setCopyrightC('© 2026 MX13 Entertainment');
    setCopyrightP('℗ 2026 MX13 Entertainment');
    setCoverArtUrl(tracks[0] ? getTrackCover(tracks[0]) : '/assets/album-rabbit-holes.png');
    setTrackIds(tracks[0] ? [tracks[0].id] : []);
    setTargetDsps(DSP_DESTINATIONS.slice(0, 10));
    setTerritories(['Worldwide']);
    setUserApproved(false);
    setValidationReport(null);
    setSubmitNotice(null);
    setStep(1);
    notify('Started new release draft', 'info');
  };

  const persistReleaseDraft = async (): Promise<ReleaseRecord> => {
    setSaving(true);
    try {
      const payload = {
        title: title.trim() || 'Untitled MX13 Release',
        artist_id: artistId || null,
        release_type: releaseType,
        upc: upc.trim(),
        label_name: labelName.trim() || 'MX13 Entertainment',
        genre: genre.trim() || 'Electronic',
        language: language.trim() || 'en',
        release_date: releaseDate,
        explicit,
        copyright_c: copyrightC,
        copyright_p: copyrightP,
        cover_art_url: coverArtUrl,
        track_ids: trackIds,
        target_dsps: targetDsps,
        territories,
      };
      let saved: ReleaseRecord;
      if (selectedReleaseId) {
        const res = await apiRequest<{ release: ReleaseRecord }>(`/api/v1/distribution/releases/${selectedReleaseId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        saved = res.release;
      } else {
        const res = await apiRequest<{ release: ReleaseRecord }>('/api/v1/distribution/releases', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        saved = res.release;
        setSelectedReleaseId(saved.id);
      }
      setUpc(saved.upc || upc);
      setReleases((prev) => {
        const idx = prev.findIndex((r) => r.id === saved.id);
        if (idx === -1) return [saved, ...prev];
        const copy = [...prev];
        copy[idx] = { ...prev[idx], ...saved };
        return copy;
      });
      return saved;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraftClick = async () => {
    try {
      const saved = await persistReleaseDraft();
      notify(`Saved release draft "${saved.title}"`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not save release draft', 'error');
    }
  };

  const handleSaveSplits = async () => {
    if (Math.abs(splitsTotal - 100) > 0.01) {
      notify(`Royalty splits must total 100% (currently ${splitsTotal}%)`, 'error');
      return;
    }
    setSavingSplits(true);
    try {
      const rel = await persistReleaseDraft();
      await apiRequest(`/api/v1/business/splits/${rel.id}`, {
        method: 'PUT',
        body: JSON.stringify({ splits }),
      });
      notify('Royalty splits locked at 100%', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save royalty splits', 'error');
    } finally {
      setSavingSplits(false);
    }
  };

  const handleRunValidation = async () => {
    setValidating(true);
    setValidationReport(null);
    try {
      const rel = await persistReleaseDraft();
      const report = await apiRequest<ValidationReport>(`/api/v1/distribution/releases/${rel.id}/validate`, {
        method: 'POST',
      });
      setValidationReport(report);
      notify(
        report.valid
          ? 'Pre-flight validation passed — ready for approval & sandbox packaging'
          : `Validation found ${report.errors.length} blocking error(s)`,
        report.valid ? 'success' : 'warning'
      );
      await loadData();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Validation request failed', 'error');
    } finally {
      setValidating(false);
    }
  };

  const handleSubmitRelease = async () => {
    if (!userApproved) {
      notify('Explicit user approval checkbox (Step 12) is required before packaging.', 'warning');
      setStep(12);
      return;
    }
    setSubmitting(true);
    setSubmitNotice(null);
    try {
      const rel = await persistReleaseDraft();
      const res = await apiRequest<{ release: ReleaseRecord; notice: string }>(
        `/api/v1/distribution/releases/${rel.id}/submit`,
        {
          method: 'POST',
          body: JSON.stringify({ user_approved: true }),
        }
      );
      setSubmitNotice(res.notice);
      setReleases((prev) => {
        const idx = prev.findIndex((r) => r.id === res.release.id);
        if (idx === -1) return [res.release, ...prev];
        const copy = [...prev];
        copy[idx] = res.release;
        return copy;
      });
      notify('Release packaged in SANDBOX mode (not live on external DSPs)', 'success');
      setStep(14);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Release submission failed', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPackage = async (releaseId?: string) => {
    const targetId = releaseId || selectedReleaseId;
    if (!targetId) {
      notify('Save a release draft first to export its ZIP package.', 'warning');
      return;
    }
    setDownloadingZip(true);
    try {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}/api/v1/distribution/releases/${targetId}/package`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        throw new Error(`Package export failed (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeName = (title || 'mx13_release').replace(/[^a-zA-Z0-9_-]+/g, '_');
      a.href = url;
      a.download = `${safeName}_release_package.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify('Downloaded complete Release Package (.zip) with DDEX XML, WAVs & manifests', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not download release package', 'error');
    } finally {
      setDownloadingZip(false);
    }
  };

  const toggleTrack = (id: string) => {
    setTrackIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleDsp = (dsp: string) => {
    setTargetDsps((prev) => (prev.includes(dsp) ? prev.filter((x) => x !== dsp) : [...prev, dsp]));
  };

  const toggleTerritory = (t: string) => {
    if (t === 'Worldwide') {
      setTerritories(['Worldwide']);
      return;
    }
    setTerritories((prev) => {
      const withoutWorld = prev.filter((x) => x !== 'Worldwide');
      const next = withoutWorld.includes(t) ? withoutWorld.filter((x) => x !== t) : [...withoutWorld, t];
      return next.length === 0 ? ['Worldwide'] : next;
    });
  };

  const lifecycleIndex = useMemo(() => {
    const st = currentRelease?.status || 'draft';
    if (st === 'sandbox_packaged') return 4;
    if (st === 'validated') return 2;
    if (st === 'submitted_partner') return 5;
    if (st === 'partner_confirmed_live') return 9;
    return 0;
  }, [currentRelease]);

  const filteredCatalogue = useMemo(() => {
    const items = catalogue?.items || [];
    const q = catQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        it.artist_name.toLowerCase().includes(q) ||
        (it.isrc || '').toLowerCase().includes(q) ||
        (it.upc || '').toLowerCase().includes(q)
    );
  }, [catalogue, catQuery]);

  const selectedReleaseTypeMeta = RELEASE_TYPES.find((r) => r.id === releaseType) || RELEASE_TYPES[0];
  const isPartnerLive = currentRelease?.distribution_mode === 'partner_live' && currentRelease?.status === 'partner_confirmed_live';

  return (
    <div className="space-y-6">
      {/* Header + Honest Mode Banner */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-cyan-400">
            <Disc3 className="h-4 w-4" />
            Workspace 14 · Distribution Centre
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">Release Distribution & DDEX Packager</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            14-step guided release workflow with real metadata validation, 100% split verification, DDEX ERN 4.3 ZIP export, and catalogue ISRC/UPC auditing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setActiveTab('wizard')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer transition ${
              activeTab === 'wizard'
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                : 'mx-btn-ghost'
            }`}
          >
            14-Step Release Wizard
          </button>
          <button
            onClick={() => setActiveTab('catalogue')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg cursor-pointer transition flex items-center gap-1.5 ${
              activeTab === 'catalogue'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                : 'mx-btn-ghost'
            }`}
          >
            <Archive className="h-3.5 w-3.5" />
            Catalogue & Duplicate Check
            {(catalogue?.totals.duplicate_flags || 0) > 0 && (
              <span className="rounded-full bg-rose-500/25 px-1.5 py-0.5 text-[10px] text-rose-300">
                {catalogue?.totals.duplicate_flags}
              </span>
            )}
          </button>
          <button
            onClick={() => void handleDownloadPackage()}
            disabled={downloadingZip || !selectedReleaseId}
            className="mx-btn-gold inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {downloadingZip ? 'Exporting ZIP...' : 'Download Release Package (.zip)'}
          </button>
        </div>
      </div>

      {/* Mandatory Sandbox Honesty Banner */}
      <StateBanner
        kind={isPartnerLive ? 'success' : 'sandbox'}
        title={
          isPartnerLive
            ? 'Authorized Partner Live Mode'
            : 'Sandbox Package Exporter Mode — NOT Live on External DSPs'
        }
        description={
          isPartnerLive
            ? 'Authorized distribution partner connector confirmed.'
            : 'No authorized third-party DSP aggregator credential is connected. Submitting a release validates all metadata and produces a downloadable DDEX ERN 4.3 + master WAV ZIP package marked sandbox_packaged. It will never falsely claim to be "live" on Spotify or Apple Music.'
        }
        badge={
          <OriginBadge
            origin={isPartnerLive ? 'LIVE_PARTNER' : 'SANDBOX_DEMO'}
            prefix="MODE:"
          />
        }
      />

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 flex items-center justify-between text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-rose-400" />
            {errorMsg}
          </div>
          <button onClick={() => void loadData()} className="mx-btn-ghost text-xs py-1 px-2.5">
            Retry
          </button>
        </div>
      )}

      {activeTab === 'wizard' ? (
        <div className="space-y-5">
          {/* Release Selector Bar */}
          <div className="mx-panel rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="text-xs font-semibold text-[var(--text-secondary)]">Active Release:</label>
              <select
                value={selectedReleaseId || ''}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                  const found = releases.find((r) => r.id === e.target.value);
                  if (found) hydrateRelease(found);
                }}
                className="mx-input text-xs min-w-[240px]"
              >
                {!selectedReleaseId && <option value="">+ Unsaved New Release Draft</option>}
                {releases.map((rel) => (
                  <option key={rel.id} value={rel.id}>
                    {rel.title} ({rel.release_type.toUpperCase()} · {rel.status})
                  </option>
                ))}
              </select>
              {currentRelease && (
                <span className="font-mono-tech rounded-full bg-cyan-500/15 border border-cyan-400/30 px-2.5 py-1 text-[11px] text-cyan-300">
                  UPC: {currentRelease.upc || 'Pending'}
                </span>
              )}
              {currentRelease && (
                <span className="font-mono-tech rounded-full bg-purple-500/15 border border-purple-400/30 px-2.5 py-1 text-[11px] text-purple-300">
                  STATUS: {currentRelease.status}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button onClick={startNewReleaseDraft} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                New Release
              </button>
              <button
                onClick={() => void handleSaveDraftClick()}
                disabled={saving}
                className="mx-btn-primary inline-flex items-center gap-1.5 text-xs"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : 'Save Draft'}
              </button>
            </div>
          </div>

          {/* 14-Step Stepper */}
          <div className="mx-panel rounded-2xl p-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
              {WIZARD_STEPS.map((s) => {
                const isCurrent = step === s.id;
                const isDone = step > s.id;
                return (
                  <button
                    key={s.id}
                    onClick={() => setStep(s.id)}
                    className={`rounded-xl px-2.5 py-2 text-left text-xs transition cursor-pointer border ${
                      isCurrent
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200 mx-glow-cyan'
                        : isDone
                          ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                          : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-cyan-400/40'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono-tech text-[10px]">
                      <span>{String(s.id).padStart(2, '0')}</span>
                      {isDone && <Check className="h-3 w-3 text-emerald-400" />}
                    </div>
                    <div className="mt-0.5 truncate font-semibold">{s.short}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Wizard Content Card */}
          <div className="mx-panel rounded-2xl p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
              <div>
                <div className="font-mono-tech text-xs text-cyan-400">
                  STEP {step} OF 14
                </div>
                <h2 className="font-display text-xl font-bold mt-0.5">
                  {WIZARD_STEPS[step - 1].label}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setStep((s) => Math.max(1, s - 1))}
                  disabled={step === 1}
                  className="mx-btn-ghost inline-flex items-center gap-1 text-xs disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Back
                </button>
                <button
                  onClick={() => setStep((s) => Math.min(14, s + 1))}
                  disabled={step === 14}
                  className="mx-btn-primary inline-flex items-center gap-1 text-xs disabled:opacity-40"
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {loading ? (
              <div className="py-12 text-center text-sm text-[var(--text-secondary)]">
                Loading distribution workspace & catalogue...
              </div>
            ) : (
              <>
                {/* STEP 1: Release Type */}
                {step === 1 && (
                  <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
                    {RELEASE_TYPES.map((rt) => {
                      const active = releaseType === rt.id;
                      return (
                        <button
                          key={rt.id}
                          onClick={() => setReleaseType(rt.id)}
                          className={`rounded-xl p-4 text-left border cursor-pointer transition ${
                            active
                              ? 'bg-cyan-500/15 border-cyan-400 mx-glow-cyan'
                              : 'mx-elevated hover:border-cyan-400/40'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-display font-bold text-sm">{rt.label}</span>
                            {active && <CheckCircle2 className="h-4 w-4 text-cyan-400" />}
                          </div>
                          <p className="mt-1.5 text-xs text-[var(--text-secondary)]">{rt.desc}</p>
                          <div className="mt-3 pt-2 border-t border-[var(--border-subtle)] font-mono-tech text-[11px] text-amber-400">
                            Sandbox: $0 · Partner Opt: CAD ${rt.feeCad}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* STEP 2: Mastered Tracks */}
                {step === 2 && (
                  <div className="space-y-3">
                    <p className="text-xs text-[var(--text-secondary)]">
                      Select one or more mastered tracks from your studio library. Each track&apos;s WAV master, SHA-256 hash, ISRC, and provenance disclosure are bundled in the DDEX release package.
                    </p>
                    {tracks.length === 0 ? (
                      <div className="mx-elevated rounded-xl p-8 text-center">
                        <Music className="mx-auto h-8 w-8 text-cyan-400 mb-2" />
                        <div className="text-sm font-semibold">No tracks found in workspace</div>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">
                          Generate or upload a track in AI Music Generator first.
                        </p>
                        <button
                          onClick={() => setActiveWorkspace('music-generator')}
                          className="mx-btn-primary mt-4 text-xs"
                        >
                          Open AI Music Generator
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {tracks.map((tr) => {
                          const checked = trackIds.includes(tr.id);
                          return (
                            <label
                              key={tr.id}
                              className={`flex items-start gap-3 rounded-xl p-3.5 border cursor-pointer transition ${
                                checked
                                  ? 'bg-cyan-500/15 border-cyan-400'
                                  : 'mx-elevated hover:border-cyan-400/40'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleTrack(tr.id)}
                                className="mt-1 accent-cyan-400"
                              />
                              <img
                                src={resolveMediaUrl(getTrackCover(tr))}
                                alt={tr.title}
                                className="h-12 w-12 rounded-lg object-cover border border-[var(--border-subtle)]"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="font-semibold text-sm truncate">{tr.title}</div>
                                <div className="text-xs text-[var(--text-secondary)]">
                                  {tr.genre} · {tr.bpm} BPM · {tr.musical_key}
                                </div>
                                <div className="mt-1 flex flex-wrap gap-1.5 font-mono-tech text-[10px]">
                                  <span className="rounded bg-[var(--bg-midnight)] px-1.5 py-0.5 text-cyan-300">
                                    ISRC: {tr.isrc || 'Unassigned'}
                                  </span>
                                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                                    {tr.generation_source}
                                  </span>
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 3: Metadata + Explicit & AI Declaration */}
                {step === 3 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold mb-1">Release Title *</label>
                      <input
                        value={title}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
                        className="mx-input w-full"
                        placeholder="e.g. Rabbit Holes (Single)"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Record Label / Imprint</label>
                      <input
                        value={labelName}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLabelName(e.target.value)}
                        className="mx-input w-full"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Primary Genre *</label>
                      <input
                        value={genre}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setGenre(e.target.value)}
                        className="mx-input w-full"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">Metadata Language</label>
                      <select
                        value={language}
                        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setLanguage(e.target.value)}
                        className="mx-input w-full"
                      >
                        <option value="en">English (en)</option>
                        <option value="fr">French (fr)</option>
                        <option value="es">Spanish (es)</option>
                        <option value="de">German (de)</option>
                        <option value="ja">Japanese (ja)</option>
                        <option value="zxx">Instrumental (zxx)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1">UPC / EAN Barcode (auto-assigned if blank)</label>
                      <input
                        value={upc}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUpc(e.target.value)}
                        className="mx-input w-full font-mono-tech"
                        placeholder="Auto-generated 12-digit UPC"
                      />
                    </div>
                    <div className="flex items-center gap-3 pt-5">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={explicit}
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setExplicit(e.target.checked)}
                          className="accent-rose-500"
                        />
                        Explicit Lyrics / Parental Advisory Required
                      </label>
                    </div>
                    <div className="md:col-span-2 rounded-xl border border-purple-400/35 bg-purple-500/10 p-4 space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-bold text-purple-300">
                        <Sparkles className="h-4 w-4" />
                        AI-Generated / AI-Assisted Content Declaration (DSP Transparency)
                      </div>
                      <select
                        value={aiContentDeclaration}
                        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setAiContentDeclaration(e.target.value)}
                        className="mx-input w-full text-xs"
                      >
                        <option value="100% Human Performed & Recorded">100% Human Performed & Recorded</option>
                        <option value="Human-Directed AI Assisted (Disclosure Recorded)">Human-Directed AI Assisted (Disclosure Recorded)</option>
                        <option value="AI-Generated Master with Human Lyrics & Arrangement">AI-Generated Master with Human Lyrics & Arrangement</option>
                        <option value="Fully AI-Generated Audio (Full DSP Disclosure)">Fully AI-Generated Audio (Full DSP Disclosure)</option>
                      </select>
                      <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={aiDisclosureConfirmed}
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAiDisclosureConfirmed(e.target.checked)}
                          className="accent-purple-400"
                        />
                        I confirm this AI content disclosure is truthful and matches the Creation Record provenance attached to each track.
                      </label>
                    </div>
                  </div>
                )}

                {/* STEP 4: Artist Profiles */}
                {step === 4 && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-[var(--text-secondary)]">
                        Assign the primary artist profile to link Spotify / Apple Music artist IDs, branding, and credits.
                      </p>
                      <button
                        onClick={() => setActiveWorkspace('artist-forge')}
                        className="mx-btn-ghost text-xs inline-flex items-center gap-1.5"
                      >
                        <UserCheck className="h-3.5 w-3.5 text-cyan-400" />
                        Open Artist Forge
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {artists.map((art) => {
                        const active = artistId === art.id;
                        const ext = art as typeof art & { persona_title?: string; genre?: string };
                        return (
                          <button
                            key={art.id}
                            onClick={() => setArtistId(art.id)}
                            className={`rounded-xl p-4 text-left border flex items-center gap-3 cursor-pointer transition ${
                              active ? 'bg-cyan-500/15 border-cyan-400 mx-glow-cyan' : 'mx-elevated hover:border-cyan-400/40'
                            }`}
                          >
                            <img
                              src={resolveMediaUrl(art.avatar_url)}
                              alt={art.name}
                              className="h-12 w-12 rounded-xl object-cover border border-[var(--border-subtle)]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-sm truncate">{art.name}</div>
                              <div className="text-xs text-[var(--text-secondary)] truncate">
                                {ext.persona_title || art.tagline || ext.genre || 'MX13 Artist'}
                              </div>
                            </div>
                            {active && <CheckCircle2 className="h-4 w-4 text-cyan-400 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* STEP 5: Artwork */}
                {step === 5 && (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <div className="mx-elevated rounded-2xl p-4 flex flex-col items-center justify-center">
                      <img
                        src={resolveMediaUrl(coverArtUrl)}
                        alt="Cover Preview"
                        className="h-56 w-56 rounded-xl object-cover border border-cyan-400/40 shadow-2xl"
                      />
                      <div className="mt-3 font-mono-tech text-[11px] text-emerald-400">
                        3000 × 3000 px · 1:1 RGB · PNG/JPG
                      </div>
                    </div>
                    <div className="lg:col-span-2 space-y-4">
                      <div>
                        <label className="block text-xs font-semibold mb-1">Cover Artwork Asset Path or URL</label>
                        <input
                          value={coverArtUrl}
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCoverArtUrl(e.target.value)}
                          className="mx-input w-full font-mono-tech text-xs"
                        />
                      </div>
                      <div>
                        <div className="text-xs font-semibold mb-2">Quick Select Studio Covers</div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {[
                            { label: 'Rabbit Holes', url: '/assets/album-rabbit-holes.png' },
                            { label: 'Midnight Frequency', url: '/assets/album-midnight-frequency.png' },
                            { label: 'Glass & Cedar', url: '/assets/album-glass-cedar.png' },
                            { label: 'Sub-Bass Meridian', url: '/assets/album-sub-bass-meridian.png' },
                          ].map((cov) => (
                            <button
                              key={cov.url}
                              onClick={() => setCoverArtUrl(cov.url)}
                              className={`rounded-xl p-2 border text-center cursor-pointer transition ${
                                coverArtUrl === cov.url
                                  ? 'border-cyan-400 bg-cyan-500/15'
                                  : 'mx-elevated hover:border-cyan-400/40'
                              }`}
                            >
                              <img
                                src={resolveMediaUrl(cov.url)}
                                alt={cov.label}
                                className="h-20 w-full rounded-lg object-cover"
                              />
                              <div className="mt-1 text-[11px] truncate">{cov.label}</div>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[var(--bg-midnight)] p-3.5 border border-[var(--border-subtle)] text-xs space-y-1">
                        <div className="font-semibold text-cyan-400 flex items-center gap-1.5">
                          <ImageIcon className="h-3.5 w-3.5" /> DSP Cover Specification Checklist
                        </div>
                        <div className="text-[var(--text-secondary)]">• Exact 1:1 square ratio, minimum 1400×1400 (recommended 3000×3000 RGB).</div>
                        <div className="text-[var(--text-secondary)]">• No store logos, URLs, social handles, pricing, or release dates on artwork.</div>
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 6: Rights & Ownership */}
                {step === 6 && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold mb-1">© Composition Copyright Line (C-Line)</label>
                        <input
                          value={copyrightC}
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCopyrightC(e.target.value)}
                          className="mx-input w-full"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold mb-1">℗ Sound Recording Copyright Line (P-Line)</label>
                        <input
                          value={copyrightP}
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCopyrightP(e.target.value)}
                          className="mx-input w-full"
                        />
                      </div>
                    </div>
                    <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-2 text-xs">
                      <div className="font-bold text-emerald-300 flex items-center gap-2">
                        <Scale className="h-4 w-4" /> Ownership & Clearance Attestation
                      </div>
                      <label className="flex items-start gap-2.5 cursor-pointer text-[var(--text-secondary)]">
                        <input
                          type="checkbox"
                          checked={rightsAttested}
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRightsAttested(e.target.checked)}
                          className="mt-0.5 accent-emerald-400"
                        />
                        <span>
                          I confirm all master recordings, lyrics, uncleared samples, voice consents, and AI model terms for the {selectedTracks.length} selected track(s) are properly cleared and documented in MX13 Rights &amp; Licensing.
                        </span>
                      </label>
                      <button
                        onClick={() => setActiveWorkspace('rights-licensing')}
                        className="mx-btn-ghost text-xs mt-1"
                      >
                        Inspect Creation Records &amp; Rights Hub →
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 7: Credits & Royalty Splits */}
                {step === 7 && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs text-[var(--text-secondary)]">
                        Configure contractual splits for this release. Total must equal exactly <strong className="text-cyan-400">100%</strong>.
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-mono-tech rounded-full px-3 py-1 text-xs font-bold border ${
                            Math.abs(splitsTotal - 100) <= 0.01
                              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                              : 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                          }`}
                        >
                          Total: {splitsTotal}%
                        </span>
                        <button
                          onClick={() =>
                            setSplits((prev) => [
                              ...prev,
                              { collaborator_name: '', collaborator_email: '', role: 'Producer', percentage: Math.max(0, 100 - splitsTotal), accepted: false },
                            ])
                          }
                          className="mx-btn-ghost text-xs inline-flex items-center gap-1"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add Payee
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {splits.map((sp, idx) => (
                        <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center mx-elevated rounded-xl p-3">
                          <input
                            value={sp.collaborator_name}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                              setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, collaborator_name: e.target.value } : r)))
                            }
                            placeholder="Collaborator Name"
                            className="mx-input md:col-span-3 text-xs"
                          />
                          <input
                            value={sp.collaborator_email}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                              setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, collaborator_email: e.target.value } : r)))
                            }
                            placeholder="Email"
                            className="mx-input md:col-span-3 text-xs"
                          />
                          <input
                            value={sp.role}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                              setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, role: e.target.value } : r)))
                            }
                            placeholder="Role"
                            className="mx-input md:col-span-3 text-xs"
                          />
                          <div className="md:col-span-2 flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={0.5}
                              value={sp.percentage}
                              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                setSplits((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, percentage: Number(e.target.value) } : r))
                                )
                              }
                              className="mx-input w-full text-xs font-mono-tech"
                            />
                            <Percent className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
                          </div>
                          <div className="md:col-span-1 flex justify-end">
                            <button
                              onClick={() => setSplits((prev) => prev.filter((_, i) => i !== idx))}
                              disabled={splits.length <= 1}
                              className="mx-btn-ghost p-2 text-rose-400 disabled:opacity-30"
                              aria-label="Remove split payee"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <button
                      onClick={() => void handleSaveSplits()}
                      disabled={savingSplits || Math.abs(splitsTotal - 100) > 0.01}
                      className="mx-btn-primary text-xs disabled:opacity-50"
                    >
                      {savingSplits ? 'Saving Splits...' : 'Save & Lock 100% Splits'}
                    </button>
                  </div>
                )}

                {/* STEP 8: Territories & 10+ DSP Destinations */}
                {step === 8 && (
                  <div className="space-y-5">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <div className="text-xs font-semibold flex items-center gap-1.5">
                          <Globe className="h-4 w-4 text-cyan-400" />
                          Target DSP Destinations ({targetDsps.length} selected)
                        </div>
                        <button
                          onClick={() => setTargetDsps(DSP_DESTINATIONS)}
                          className="text-xs text-cyan-400 hover:underline cursor-pointer"
                        >
                          Select All ({DSP_DESTINATIONS.length})
                        </button>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                        {DSP_DESTINATIONS.map((dsp) => {
                          const active = targetDsps.includes(dsp);
                          return (
                            <button
                              key={dsp}
                              onClick={() => toggleDsp(dsp)}
                              className={`rounded-xl px-3 py-2.5 text-left text-xs font-semibold border cursor-pointer flex items-center justify-between transition ${
                                active
                                  ? 'bg-cyan-500/15 border-cyan-400 text-cyan-200'
                                  : 'mx-elevated text-[var(--text-secondary)]'
                              }`}
                            >
                              <span>{dsp}</span>
                              {active && <Check className="h-3.5 w-3.5 text-cyan-400" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div className="text-xs font-semibold mb-2">Territories ({territories.join(', ')})</div>
                      <div className="flex flex-wrap gap-2">
                        {TERRITORY_PRESETS.map((terr) => {
                          const active = territories.includes(terr);
                          return (
                            <button
                              key={terr}
                              onClick={() => toggleTerritory(terr)}
                              className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer transition ${
                                active
                                  ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                                  : 'mx-elevated text-[var(--text-secondary)]'
                              }`}
                            >
                              {terr}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 9: Release Date */}
                {step === 9 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
                    <div>
                      <label className="block text-xs font-semibold mb-1.5 flex items-center gap-1.5">
                        <Calendar className="h-4 w-4 text-cyan-400" />
                        Scheduled Street / Release Date (YYYY-MM-DD)
                      </label>
                      <input
                        type="date"
                        value={releaseDate}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReleaseDate(e.target.value)}
                        className="mx-input w-full font-mono-tech"
                      />
                      <p className="mt-2 text-xs text-[var(--text-secondary)]">
                        Recommended lead time is at least 14–21 days ahead for Spotify Editorial playlist pitching, Smart Link pre-saves, and DSP metadata QA.
                      </p>
                    </div>
                    <div className="mx-elevated rounded-xl p-4 space-y-2 text-xs">
                      <div className="font-semibold text-amber-400">Release Rollout Timeline Guide</div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-secondary)]">T-21 Days</span>
                        <span>Lock Masters, Cover Art &amp; 100% Splits</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-secondary)]">T-14 Days</span>
                        <span>Generate Smart Link &amp; Press EPK</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--text-secondary)]">Release Day ({releaseDate})</span>
                        <span className="text-cyan-400 font-semibold">Launch Campaign &amp; Track Analytics</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* STEP 10: Real Validation */}
                {step === 10 && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-[var(--text-secondary)]">
                        Runs live server-side validation via <code className="font-mono-tech text-cyan-400">POST /api/v1/distribution/releases/&#123;id&#125;/validate</code> checking tracks, WAV masters, ISRCs, cover specs, DSP targets, and 100% splits.
                      </p>
                      <button
                        onClick={() => void handleRunValidation()}
                        disabled={validating}
                        className="mx-btn-primary inline-flex items-center gap-2 text-xs"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${validating ? 'animate-spin' : ''}`} />
                        {validating ? 'Validating...' : 'Run Real Pre-Flight Validation'}
                      </button>
                    </div>

                    {validationReport ? (
                      <div className="space-y-3">
                        <div
                          className={`rounded-xl p-4 border flex items-center gap-3 ${
                            validationReport.valid
                              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                              : 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                          }`}
                        >
                          {validationReport.valid ? (
                            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                          ) : (
                            <AlertCircle className="h-5 w-5 text-rose-400 shrink-0" />
                          )}
                          <div className="text-xs">
                            <div className="font-bold">
                              {validationReport.valid ? 'PASSED — Ready for Approval & Packaging' : 'BLOCKED — Resolve Errors Before Submitting'}
                            </div>
                            <div className="opacity-85 mt-0.5">
                              {validationReport.errors.length} error(s), {validationReport.warnings.length} warning(s)
                            </div>
                          </div>
                        </div>

                        {validationReport.errors.length > 0 && (
                          <div className="mx-elevated rounded-xl p-4 space-y-1.5">
                            <div className="text-xs font-bold text-rose-400">Blocking Errors</div>
                            {validationReport.errors.map((err, i) => (
                              <div key={i} className="text-xs text-rose-200 flex items-start gap-2">
                                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-rose-400" />
                                <span>{err}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {validationReport.warnings.length > 0 && (
                          <div className="mx-elevated rounded-xl p-4 space-y-1.5">
                            <div className="text-xs font-bold text-amber-400">Warnings</div>
                            {validationReport.warnings.map((w, i) => (
                              <div key={i} className="text-xs text-amber-200 flex items-start gap-2">
                                <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-400" />
                                <span>{w}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="mx-elevated rounded-xl p-6 text-center text-xs text-[var(--text-secondary)]">
                        Click &ldquo;Run Real Pre-Flight Validation&rdquo; to verify this release against backend distribution rules.
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 11: Pricing & 3-Year Cost Transparency vs DistroKid Extras */}
                {step === 11 && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="mx-elevated rounded-xl p-4 border-emerald-400/35">
                        <div className="text-xs text-[var(--text-secondary)]">Sandbox DDEX ZIP Export</div>
                        <div className="font-display text-2xl font-bold text-emerald-400 mt-1">CAD $0</div>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">
                          Always free. Includes DDEX ERN 4.3 XML, master WAVs, split sheet JSON &amp; provenance records.
                        </p>
                      </div>
                      <div className="mx-elevated rounded-xl p-4 border-cyan-400/35">
                        <div className="text-xs text-[var(--text-secondary)]">Optional Per-Release Partner ({selectedReleaseTypeMeta.label})</div>
                        <div className="font-display text-2xl font-bold text-cyan-400 mt-1">
                          CAD ${selectedReleaseTypeMeta.feeCad}
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">
                          One-time optional fee only when an authorized aggregator partner is connected. 100% creator royalties.
                        </p>
                      </div>
                      <div className="mx-elevated rounded-xl p-4 border-amber-400/35">
                        <div className="text-xs text-[var(--text-secondary)]">Annual Unlimited Pass (Optional)</div>
                        <div className="font-display text-2xl font-bold text-amber-400 mt-1">CAD $39 / yr</div>
                        <p className="text-xs text-[var(--text-secondary)] mt-1">
                          Zero per-track add-on traps. No extra Shazam, Store Maximizer, or Leave-a-Legacy surcharges.
                        </p>
                      </div>
                    </div>

                    <div className="mx-elevated rounded-xl overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] uppercase font-mono-tech text-[10px]">
                            <th className="p-3">3-Year Cost Transparency (3 Singles + 1 Album)</th>
                            <th className="p-3 text-cyan-400">MX13 Sandbox</th>
                            <th className="p-3 text-amber-400">MX13 Unlimited Pass</th>
                            <th className="p-3 text-rose-300">Typical DistroKid + Common Extras</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]">
                          <tr>
                            <td className="p-3 font-medium">Base Distribution (3 Years)</td>
                            <td className="p-3 font-mono-tech">CAD $0</td>
                            <td className="p-3 font-mono-tech">CAD $117 ($39 × 3)</td>
                            <td className="p-3 font-mono-tech">~CAD $165 (Musician Plus)</td>
                          </tr>
                          <tr>
                            <td className="p-3 font-medium">Content ID / Store Maximizer / Shazam Add-ons</td>
                            <td className="p-3 font-mono-tech text-emerald-400">$0 (Included in manifest)</td>
                            <td className="p-3 font-mono-tech text-emerald-400">$0 (Included)</td>
                            <td className="p-3 font-mono-tech text-rose-300">~CAD $148 / 3 yrs</td>
                          </tr>
                          <tr>
                            <td className="p-3 font-medium">Leave-a-Legacy (4 Releases)</td>
                            <td className="p-3 font-mono-tech text-emerald-400">$0 (Local ZIP forever)</td>
                            <td className="p-3 font-mono-tech text-emerald-400">$0</td>
                            <td className="p-3 font-mono-tech text-rose-300">~CAD $185 one-time</td>
                          </tr>
                          <tr className="bg-[var(--bg-midnight)] font-bold">
                            <td className="p-3">Estimated 3-Year Total</td>
                            <td className="p-3 font-mono-tech text-emerald-400">CAD $0</td>
                            <td className="p-3 font-mono-tech text-amber-400">CAD $117</td>
                            <td className="p-3 font-mono-tech text-rose-400">~CAD $498</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* STEP 12: Explicit User Approval */}
                {step === 12 && (
                  <div className="space-y-4">
                    <div className="mx-elevated rounded-xl p-5 space-y-3 border border-amber-400/40">
                      <div className="flex items-center gap-2 font-display font-bold text-amber-300">
                        <ShieldCheck className="h-5 w-5" />
                        Mandatory Human Sign-Off Gate
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">
                        MX13 never submits, charges, or packages a release automatically. Review your summary below and check the explicit approval box before Step 13.
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2">
                        <div className="rounded-lg bg-[var(--bg-midnight)] p-3">
                          <div className="text-[var(--text-muted)]">Title</div>
                          <div className="font-semibold mt-0.5 truncate">{title}</div>
                        </div>
                        <div className="rounded-lg bg-[var(--bg-midnight)] p-3">
                          <div className="text-[var(--text-muted)]">Tracks</div>
                          <div className="font-semibold mt-0.5">{trackIds.length} track(s)</div>
                        </div>
                        <div className="rounded-lg bg-[var(--bg-midnight)] p-3">
                          <div className="text-[var(--text-muted)]">Target DSPs</div>
                          <div className="font-semibold mt-0.5">{targetDsps.length} stores</div>
                        </div>
                        <div className="rounded-lg bg-[var(--bg-midnight)] p-3">
                          <div className="text-[var(--text-muted)]">Mode</div>
                          <div className="font-semibold text-amber-400 mt-0.5">SANDBOX PACKAGE</div>
                        </div>
                      </div>
                      <label className="flex items-start gap-3 pt-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={userApproved}
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setUserApproved(e.target.checked)}
                          className="mt-1 h-4 w-4 accent-amber-400"
                        />
                        <span className="text-xs leading-relaxed">
                          <strong>I explicitly approve this release</strong> (`user_approved: true`). I confirm all metadata, AI disclosures ({aiContentDeclaration}), rights lines ({copyrightC} / {copyrightP}), and royalty splits ({splitsTotal}%) are accurate, and I understand that without an authorized partner connector this creates a local <strong>Sandbox Package</strong> (`sandbox_packaged`) and does NOT publish live to DSPs.
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                {/* STEP 13: Submit via Authorized Partner or Sandbox Package Exporter */}
                {step === 13 && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="mx-elevated rounded-xl p-5 border border-amber-400/40 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-display font-bold text-sm text-amber-300">Sandbox Package Exporter (Active)</span>
                          <span className="font-mono-tech text-[10px] rounded-full bg-amber-400/20 px-2 py-0.5 text-amber-300">READY</span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Validates your release on the server, marks it <code className="font-mono-tech text-amber-300">sandbox_packaged</code>, stages per-store sandbox records, and enables instant download of the complete DDEX ERN 4.3 + master WAV ZIP package.
                        </p>
                        <button
                          onClick={() => void handleSubmitRelease()}
                          disabled={submitting || !userApproved}
                          className="mx-btn-gold w-full inline-flex items-center justify-center gap-2 text-xs disabled:opacity-50"
                        >
                          <Send className="h-4 w-4" />
                          {submitting ? 'Packaging Release...' : 'Submit & Build Sandbox Release Package'}
                        </button>
                      </div>

                      <div className="mx-elevated rounded-xl p-5 opacity-75 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-display font-bold text-sm">Authorized Partner Live API</span>
                          <span className="font-mono-tech text-[10px] rounded-full bg-[var(--bg-midnight)] px-2 py-0.5 text-[var(--text-muted)]">
                            NOT CONFIGURED
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Direct live delivery to Spotify, Apple Music, Amazon, and TIDAL requires an authorized DDEX aggregator partner credential configured in Label / Admin integrations.
                        </p>
                        <button
                          onClick={() => setActiveWorkspace('settings')}
                          className="mx-btn-ghost w-full text-xs"
                        >
                          Configure Integrations in Settings
                        </button>
                      </div>
                    </div>

                    {submitNotice && (
                      <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-4 text-xs text-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <span>{submitNotice}</span>
                        <button
                          onClick={() => void handleDownloadPackage()}
                          className="mx-btn-gold shrink-0 inline-flex items-center gap-1.5 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download ZIP Package
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* STEP 14: Per-Store Delivery Status Timelines across all 11 lifecycle states */}
                {step === 14 && (
                  <div className="space-y-5">
                    <div className="mx-elevated rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-bold text-cyan-400 flex items-center gap-1.5">
                          <Layers className="h-4 w-4" />
                          11-Stage Distribution Lifecycle Timeline
                        </div>
                        <span className="font-mono-tech text-[11px] text-amber-300">
                          Current State: {currentRelease?.status || 'draft'} ({currentRelease?.distribution_mode || 'sandbox'})
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                        {LIFECYCLE_STATES.map((st, idx) => {
                          const reached = idx <= lifecycleIndex;
                          const isCurrent = idx === lifecycleIndex;
                          return (
                            <div
                              key={st.key}
                              className={`rounded-lg p-2.5 border text-[11px] ${
                                isCurrent
                                  ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-bold'
                                  : reached
                                    ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                                    : 'bg-[var(--bg-midnight)] border-[var(--border-subtle)] text-[var(--text-muted)]'
                              }`}
                            >
                              <div className="font-mono-tech text-[10px]">
                                {String(idx + 1).padStart(2, '0')}
                              </div>
                              <div className="mt-0.5 leading-tight">{st.label}</div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold">Per-Store Delivery Status</h3>
                        <button
                          onClick={() => void handleDownloadPackage()}
                          disabled={!selectedReleaseId || downloadingZip}
                          className="mx-btn-gold inline-flex items-center gap-1.5 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download Release Package (.zip)
                        </button>
                      </div>
                      {currentRelease?.store_deliveries && currentRelease.store_deliveries.length > 0 ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {currentRelease.store_deliveries.map((sd) => (
                            <div key={sd.id} className="mx-elevated rounded-xl p-3.5 flex items-center justify-between">
                              <div>
                                <div className="font-semibold text-xs">{sd.dsp_name}</div>
                                <div className="font-mono-tech text-[10px] text-[var(--text-muted)] mt-0.5">
                                  Ref: {sd.external_reference || 'N/A'}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="font-mono-tech text-[10px] text-[var(--text-secondary)] uppercase">
                                  {sd.status}
                                </span>
                                <OriginBadge
                                  origin={
                                    sd.distribution_mode === 'partner_live'
                                      ? 'LIVE_PARTNER'
                                      : 'SANDBOX_DEMO'
                                  }
                                  compact
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="mx-elevated rounded-xl p-6 text-center text-xs text-[var(--text-secondary)]">
                          No store delivery records staged yet. Complete Step 12 &amp; Step 13 to generate Sandbox store staging records.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        /* CATALOGUE & DUPLICATE ISRC/UPC CHECK TAB */
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="mx-panel rounded-xl p-4">
              <div className="text-xs text-[var(--text-muted)]">Total Tracks</div>
              <div className="font-display text-2xl font-bold mt-1">{catalogue?.totals.tracks ?? 0}</div>
            </div>
            <div className="mx-panel rounded-xl p-4">
              <div className="text-xs text-[var(--text-muted)]">Releases</div>
              <div className="font-display text-2xl font-bold mt-1 text-cyan-400">{catalogue?.totals.releases ?? 0}</div>
            </div>
            <div className="mx-panel rounded-xl p-4">
              <div className="text-xs text-[var(--text-muted)]">Assigned ISRCs</div>
              <div className="font-display text-2xl font-bold mt-1 text-emerald-400">{catalogue?.totals.assigned_isrcs ?? 0}</div>
            </div>
            <div className="mx-panel rounded-xl p-4">
              <div className="text-xs text-[var(--text-muted)]">Duplicate ISRC/Title Flags</div>
              <div className={`font-display text-2xl font-bold mt-1 ${(catalogue?.totals.duplicate_flags || 0) > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {catalogue?.totals.duplicate_flags ?? 0}
              </div>
            </div>
          </div>

          {(catalogue?.duplicates.length || 0) > 0 && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 space-y-2">
              <div className="text-xs font-bold text-rose-300 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-400" />
                Duplicate ISRC / Track Collisions Detected
              </div>
              {catalogue?.duplicates.map((dup) => (
                <div key={dup.track_id} className="text-xs text-rose-200 flex items-center justify-between">
                  <span>{dup.title} ({dup.isrc || 'No ISRC'})</span>
                  <span className="font-mono-tech text-rose-400">{dup.reason}</span>
                </div>
              ))}
            </div>
          )}

          <div className="mx-panel rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1 max-w-md">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
                <input
                  value={catQuery}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCatQuery(e.target.value)}
                  placeholder="Filter by title, artist, ISRC, or UPC..."
                  className="mx-input w-full pl-9 text-xs"
                />
              </div>
              <button onClick={() => void loadData()} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs">
                <RefreshCw className="h-3.5 w-3.5" /> Refresh Audit
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-mono-tech text-[10px] uppercase">
                    <th className="py-2.5 px-3">Track</th>
                    <th className="py-2.5 px-3">Artist</th>
                    <th className="py-2.5 px-3">ISRC</th>
                    <th className="py-2.5 px-3">UPC</th>
                    <th className="py-2.5 px-3">Release Status</th>
                    <th className="py-2.5 px-3">Source</th>
                    <th className="py-2.5 px-3">Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filteredCatalogue.map((item) => (
                    <tr key={item.track_id} className="hover:bg-[var(--bg-elevated)]/60">
                      <td className="py-2.5 px-3 font-semibold">{item.title}</td>
                      <td className="py-2.5 px-3 text-[var(--text-secondary)]">{item.artist_name}</td>
                      <td className="py-2.5 px-3 font-mono-tech text-cyan-300">{item.isrc || '—'}</td>
                      <td className="py-2.5 px-3 font-mono-tech text-amber-300">{item.upc || '—'}</td>
                      <td className="py-2.5 px-3">
                        <span className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 font-mono-tech text-[10px]">
                          {item.release_status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono-tech text-[10px] text-purple-300">{item.generation_source}</td>
                      <td className="py-2.5 px-3">
                        {item.duplicate_warning ? (
                          <span className="text-rose-400 font-semibold">Duplicate Flag</span>
                        ) : (
                          <span className="text-emerald-400 font-semibold">Clean</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredCatalogue.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-[var(--text-muted)]">
                        No catalogue entries match your search.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
