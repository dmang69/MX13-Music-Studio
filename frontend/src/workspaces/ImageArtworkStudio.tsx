import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Image as ImageIcon,
  Palette,
  Plus,
  ShieldCheck,
  Sparkles,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiRequest, resolveMediaUrl } from '../api/client';
import { useStudio } from '../context/StudioContext';

interface ArtworkItem {
  id: string;
  title: string;
  artist_id?: string | null;
  prompt: string;
  width: number;
  height: number;
  color_space: string;
  file_format: string;
  image_url: string;
  distributor_valid: boolean;
  generation_source: string;
  created_at?: string;
}

interface ValidationReport {
  valid: boolean;
  errors: string[];
  warnings: string[];
  specs_checked?: Record<string, unknown>;
}

const ARTWORK_TYPES = [
  { id: 'album_cover', label: 'Album Cover', w: 3000, h: 3000 },
  { id: 'single_art', label: 'Single Artwork', w: 3000, h: 3000 },
  { id: 'artist_portrait', label: 'Artist Portrait', w: 2048, h: 2048 },
  { id: 'poster', label: 'Tour Poster', w: 2400, h: 3600 },
  { id: 'banner', label: 'Channel Banner', w: 2560, h: 1440 },
  { id: 'merch', label: 'Merch Graphic', w: 3000, h: 3000 },
  { id: 'thumbnail', label: 'Video Thumbnail', w: 1920, h: 1080 },
];

const MX13_TEMPLATES = [
  { name: 'Rabbit Holes Vinyl', url: '/assets/album-rabbit-holes.png', accent: '#D9B66C' },
  { name: 'Midnight Frequency', url: '/assets/album-midnight-frequency.png', accent: '#06D6F0' },
  { name: 'Glass & Cedar Editorial', url: '/assets/album-glass-cedar.png', accent: '#E5C17D' },
  { name: 'Sub-Bass Meridian', url: '/assets/album-sub-bass-meridian.png', accent: '#8B6CF6' },
  { name: 'Studio Console Wave', url: '/assets/studio-console.png', accent: '#06D6F0' },
  { name: 'MX13 House Sessions', url: '/assets/artist-studio-collective.png', accent: '#D9B66C' },
  { name: 'MX13 Monogram', url: '/assets/mx13-music-logo.png', accent: '#D9B66C' },
];

const CSS_FILTERS: Record<string, string> = {
  original: 'none',
  cinematic: 'contrast(1.12) saturate(1.15)',
  neon: 'contrast(1.22) saturate(1.45) hue-rotate(8deg)',
  noir: 'grayscale(0.85) contrast(1.3)',
  gold: 'sepia(0.28) saturate(1.25) contrast(1.12)',
};

export const ImageArtworkStudio: React.FC = () => {
  const { artists, notify } = useStudio();

  const [artworks, setArtworks] = useState<ArtworkItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [assetType, setAssetType] = useState('album_cover');
  const [title, setTitle] = useState('Sector 13 — Official Master Cover');
  const [artistId, setArtistId] = useState('');
  const [prompt, setPrompt] = useState('3000x3000 square RGB minimalist vinyl album cover, champagne gold typography, obsidian studio finish');
  const [imageUrl, setImageUrl] = useState('/assets/album-rabbit-holes.png');
  const [width, setWidth] = useState(3000);
  const [height, setHeight] = useState(3000);
  const [colorSpace, setColorSpace] = useState('RGB');
  const [fileFormat, setFileFormat] = useState('PNG');
  const [fileSizeMb, setFileSizeMb] = useState(4.2);
  const [previewFilter, setPreviewFilter] = useState('cinematic');
  const [showOverlayTitle, setShowOverlayTitle] = useState(true);

  // DSP Validator flags
  const [containsUrlsOrLogos, setContainsUrlsOrLogos] = useState(false);
  const [containsPricingOrDates, setContainsPricingOrDates] = useState(false);
  const [blurryOrPixelated, setBlurryOrPixelated] = useState(false);
  const [explicitMismatch, setExplicitMismatch] = useState(false);

  const [validationReport, setValidationReport] = useState<ValidationReport | null>(null);
  const [validating, setValidating] = useState(false);
  const [creating, setCreating] = useState(false);

  const loadArtwork = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ artwork: ArtworkItem[] }>('/api/v1/studio/artwork');
      setArtworks(res.artwork || []);
    } catch {
      setArtworks([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadArtwork();
  }, [loadArtwork]);

  const handleSelectType = (typeId: string) => {
    setAssetType(typeId);
    const found = ARTWORK_TYPES.find((t) => t.id === typeId);
    if (found) {
      setWidth(found.w);
      setHeight(found.h);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const sizeMb = Number((file.size / (1024 * 1024)).toFixed(2));
    setFileSizeMb(sizeMb);
    const ext = file.name.split('.').pop()?.toUpperCase() || 'PNG';
    setFileFormat(ext === 'JPEG' ? 'JPG' : ext);

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        setImageUrl(dataUrl);
        const img = new Image();
        img.onload = () => {
          setWidth(img.naturalWidth);
          setHeight(img.naturalHeight);
          notify(`Loaded "${file.name}" (${img.naturalWidth}×${img.naturalHeight}px, ${sizeMb} MB)`, 'info');
        };
        img.src = dataUrl;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleValidateSpecs = async () => {
    setValidating(true);
    try {
      const res = await apiRequest<ValidationReport>('/api/v1/studio/artwork/validate', {
        method: 'POST',
        body: JSON.stringify({
          width,
          height,
          color_space: colorSpace,
          file_format: fileFormat,
          file_size_mb: fileSizeMb,
          contains_urls_or_logos: containsUrlsOrLogos,
          contains_pricing_or_dates: containsPricingOrDates,
          blurry_or_pixelated: blurryOrPixelated,
          explicit_text_mismatch: explicitMismatch,
        }),
      });
      setValidationReport(res);
      notify(
        res.valid ? 'Artwork passed DSP 3000×3000 RGB spec check!' : `Artwork validation found ${res.errors.length} error(s).`,
        res.valid ? 'success' : 'warning'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Validation request failed', 'error');
    } finally {
      setValidating(false);
    }
  };

  const handleCreateArtwork = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('Enter an artwork title.', 'warning');
      return;
    }
    setCreating(true);
    try {
      const res = await apiRequest<{ artwork: ArtworkItem }>('/api/v1/studio/artwork', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          artist_id: artistId || null,
          prompt: `[${assetType}] ${prompt.trim()}`,
          width,
          height,
          color_space: colorSpace,
          file_format: fileFormat,
          image_url: imageUrl.startsWith('data:') ? '/assets/mx13-music-logo.png' : imageUrl,
          has_text_overlay: showOverlayTitle,
          contains_urls_or_logos: containsUrlsOrLogos,
        }),
      });
      if (res.artwork) {
        setArtworks((prev) => [res.artwork, ...prev]);
        notify(`Saved artwork "${res.artwork.title}" (${res.artwork.generation_source})`, 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not save artwork', 'error');
    } finally {
      setCreating(false);
    }
  };

  const artistName = artists.find((a) => a.id === artistId)?.name || 'MX13 ENTERTAINMENT';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">10 · Image &amp; Artwork Studio</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Album covers, singles, portraits, posters, banners, merch &amp; live DSP 3000×3000 RGB distributor spec validator.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 border border-amber-400/35 px-3 py-1 font-mono-tech text-[11px] text-amber-300">
          DSP MASTER SPEC: 3000×3000 PX · 1:1 RGB · PNG/JPG
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Artwork Canvas Preview + Template Picker */}
        <section className="mx-panel rounded-2xl p-5 space-y-4 xl:col-span-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold">
              <ImageIcon className="h-4 w-4 text-cyan-400" />
              Live Artwork Stage &amp; Filter Preview
            </span>
            <label className="mx-btn-ghost inline-flex items-center gap-1.5 py-1 px-2.5 text-xs cursor-pointer">
              <Upload className="h-3.5 w-3.5 text-cyan-400" />
              Upload Image
              <input type="file" accept="image/*" className="hidden" onChange={handleFileUpload} />
            </label>
          </div>

          <div className="relative mx-auto aspect-square w-full max-w-[360px] overflow-hidden rounded-2xl border border-cyan-400/40 bg-[#07090E] shadow-2xl">
            <img
              src={resolveMediaUrl(imageUrl)}
              onError={(e) => {
                e.currentTarget.src = resolveMediaUrl('/assets/mx13-music-logo.png');
              }}
              alt={title}
              className="h-full w-full object-cover transition-all"
              style={{ filter: CSS_FILTERS[previewFilter] || 'none' }}
            />
            {showOverlayTitle && (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-5">
                <div className="font-mono-tech text-[10px] font-bold uppercase tracking-widest text-amber-400">
                  {artistName}
                </div>
                <div className="font-display text-xl font-bold text-white leading-tight">{title || 'Untitled Cover'}</div>
              </div>
            )}
            <div className="absolute top-3 right-3 rounded-lg bg-black/75 px-2 py-1 font-mono-tech text-[10px] text-cyan-300 border border-cyan-400/30">
              {width}×{height} · {colorSpace} · {fileFormat}
            </div>
          </div>

          {/* Filter & Overlay Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {Object.keys(CSS_FILTERS).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setPreviewFilter(f)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize cursor-pointer ${
                    previewFilter === f
                      ? 'bg-cyan-400 text-black'
                      : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={showOverlayTitle}
                onChange={(e) => setShowOverlayTitle(e.target.checked)}
                className="accent-cyan-400"
              />
              Title Overlay
            </label>
          </div>

          {/* MX13 Brand Template Picker */}
          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-400">
              <Palette className="h-3.5 w-3.5" />
              MX13 Brand Template Picker
            </div>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
              {MX13_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.url}
                  type="button"
                  onClick={() => setImageUrl(tpl.url)}
                  className={`overflow-hidden rounded-lg border p-0.5 cursor-pointer ${
                    imageUrl === tpl.url ? 'border-cyan-400 ring-2 ring-cyan-400/40' : 'border-[var(--border-subtle)]'
                  }`}
                  title={tpl.name}
                >
                  <img src={resolveMediaUrl(tpl.url)} alt={tpl.name} className="h-11 w-full rounded object-cover" />
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Form + Real Distributor Spec Validator */}
        <div className="space-y-6 xl:col-span-7">
          <form onSubmit={(e) => void handleCreateArtwork(e)} className="mx-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-purple-400" />
              <h2 className="font-display text-base font-bold">Artwork Generator &amp; Metadata</h2>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {ARTWORK_TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleSelectType(t.id)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                    assetType === t.id
                      ? 'bg-purple-500 text-white'
                      : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Artwork Title</label>
                <input value={title} onChange={(e) => setTitle(e.target.value)} className="mx-input w-full text-xs" />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Linked Artist</label>
                <select value={artistId} onChange={(e) => setArtistId(e.target.value)} className="mx-input w-full text-xs">
                  <option value="">MX13 House Release</option>
                  {artists.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Visual Direction Prompt</label>
              <textarea
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="mx-input w-full text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Width (px)</label>
                <input
                  type="number"
                  value={width}
                  onChange={(e) => setWidth(Number(e.target.value) || 0)}
                  className="mx-input w-full font-mono-tech text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Height (px)</label>
                <input
                  type="number"
                  value={height}
                  onChange={(e) => setHeight(Number(e.target.value) || 0)}
                  className="mx-input w-full font-mono-tech text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Color Space</label>
                <select value={colorSpace} onChange={(e) => setColorSpace(e.target.value)} className="mx-input w-full text-xs">
                  <option value="RGB">RGB</option>
                  <option value="CMYK">CMYK</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Format</label>
                <select value={fileFormat} onChange={(e) => setFileFormat(e.target.value)} className="mx-input w-full text-xs">
                  <option value="PNG">PNG</option>
                  <option value="JPG">JPG</option>
                  <option value="WEBP">WEBP</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Size (MB)</label>
                <input
                  type="number"
                  step={0.1}
                  value={fileSizeMb}
                  onChange={(e) => setFileSizeMb(Number(e.target.value) || 0)}
                  className="mx-input w-full font-mono-tech text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleValidateSpecs()}
                disabled={validating}
                className="mx-btn-gold inline-flex items-center gap-1.5 text-xs"
              >
                <ShieldCheck className="h-4 w-4" />
                {validating ? 'Validating...' : 'Run DSP Spec Validator'}
              </button>
              <button
                type="submit"
                disabled={creating}
                className="mx-btn-primary inline-flex items-center gap-1.5 text-xs"
              >
                <Plus className="h-4 w-4" />
                {creating ? 'Saving...' : 'Save Artwork to Library'}
              </button>
            </div>
          </form>

          {/* Real Distributor Spec Validator Panel */}
          <section className="mx-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-cyan-400">
                Distributor Spec Compliance Checks (Spotify / Apple Music / DDEX)
              </h2>
              <button
                type="button"
                onClick={() => {
                  setWidth(3000);
                  setHeight(3000);
                  setColorSpace('RGB');
                  setFileFormat('PNG');
                  setContainsUrlsOrLogos(false);
                  setContainsPricingOrDates(false);
                  setBlurryOrPixelated(false);
                  setExplicitMismatch(false);
                }}
                className="text-[11px] text-amber-400 hover:underline cursor-pointer"
              >
                Auto-Set 3000×3000 RGB Spec
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={containsUrlsOrLogos}
                  onChange={(e) => setContainsUrlsOrLogos(e.target.checked)}
                  className="accent-rose-400"
                />
                Contains store logos / URLs / handles
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={containsPricingOrDates}
                  onChange={(e) => setContainsPricingOrDates(e.target.checked)}
                  className="accent-rose-400"
                />
                Contains pricing / promo dates
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={blurryOrPixelated}
                  onChange={(e) => setBlurryOrPixelated(e.target.checked)}
                  className="accent-rose-400"
                />
                Flagged blurry / pixelated
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={explicitMismatch}
                  onChange={(e) => setExplicitMismatch(e.target.checked)}
                  className="accent-amber-400"
                />
                Parental Advisory badge mismatch
              </label>
            </div>

            {validationReport && (
              <div
                className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                  validationReport.valid
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-100'
                }`}
              >
                <div className="flex items-center gap-2 font-bold">
                  {validationReport.valid ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <XCircle className="h-4 w-4 text-rose-400" />
                  )}
                  {validationReport.valid
                    ? 'PASS — Artwork meets distributor master specifications'
                    : 'FAIL — Resolve DSP specification errors before submission'}
                </div>
                {validationReport.errors.map((err, i) => (
                  <div key={i} className="flex items-start gap-1.5 text-rose-300">
                    <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{err}</span>
                  </div>
                ))}
                {validationReport.warnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-1.5 text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Saved Artwork Catalogue */}
      <section className="mx-panel rounded-2xl p-5 space-y-3">
        <h2 className="font-display text-base font-bold">Artwork Vault ({artworks.length})</h2>
        {loading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading artwork library...</p>
        ) : artworks.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No saved artwork yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {artworks.map((item, idx) => (
              <div key={item.id} className="mx-elevated overflow-hidden rounded-xl">
                <img
                  src={
                    item.image_url && !item.image_url.includes('/assets/covers/')
                      ? resolveMediaUrl(item.image_url)
                      : resolveMediaUrl(MX13_TEMPLATES[idx % MX13_TEMPLATES.length].url)
                  }
                  onError={(e) => {
                    e.currentTarget.src = resolveMediaUrl('/assets/mx13-music-logo.png');
                  }}
                  alt={item.title}
                  className="h-40 w-full object-cover"
                />
                <div className="p-3 space-y-1.5">
                  <div className="truncate font-display text-xs font-bold">{item.title}</div>
                  <div className="flex items-center justify-between font-mono-tech text-[10px] text-[var(--text-muted)]">
                    <span>{item.width}×{item.height} {item.color_space}</span>
                    <span className={item.distributor_valid ? 'text-emerald-400' : 'text-rose-400'}>
                      {item.distributor_valid ? 'DSP VALID' : 'NEEDS FIX'}
                    </span>
                  </div>
                  <div className="font-mono-tech text-[9px] text-amber-300">{item.generation_source}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
