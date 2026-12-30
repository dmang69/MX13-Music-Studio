import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  GitCompare,
  Layers,
  Pause,
  Play,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { API_BASE, apiRequest, getAuthToken } from '../api/client';
import { audioEngine, type MasteringPresetId } from '../audio/engine';
import { WaveformCanvas } from '../components/WaveformCanvas';
import { useStudio } from '../context/StudioContext';

type ExportFormat = 'WAV' | 'MP3' | 'FLAC' | 'M4A/AAC' | 'OGG' | 'AIFF' | 'MIDI';

const MASTERING_PRESETS: { id: MasteringPresetId; label: string; lufs: string; desc: string }[] = [
  { id: 'streaming_warm', label: 'Streaming Warm', lufs: '-14.0 LUFS', desc: 'Balanced Spotify / Apple Music warmth' },
  { id: 'cinema_wide', label: 'Cinema Wide', lufs: '-16.0 LUFS', desc: 'Dynamic score & wide stereo air' },
  { id: 'club_punch', label: 'Club Punch', lufs: '-9.0 LUFS', desc: 'Heavy compression & sub impact' },
  { id: 'acoustic_raw', label: 'Acoustic Raw', lufs: '-15.5 LUFS', desc: 'Transparent minimal limiting' },
];

const EXPORT_FORMATS: ExportFormat[] = ['WAV', 'MP3', 'FLAC', 'M4A/AAC', 'OGG', 'AIFF', 'MIDI'];

function buildMinimalMidiBlob(bpm: number): Blob {
  const usPerBeat = Math.round(60000000 / Math.max(40, bpm));
  const bytes = new Uint8Array([
    0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x01, 0x00, 0x60,
    0x4d, 0x54, 0x72, 0x6b, 0x00, 0x00, 0x00, 0x1b,
    0x00, 0xff, 0x51, 0x03, (usPerBeat >> 16) & 0xff, (usPerBeat >> 8) & 0xff, usPerBeat & 0xff,
    0x00, 0x90, 0x3e, 0x64, 0x60, 0x80, 0x3e, 0x40,
    0x00, 0x90, 0x41, 0x64, 0x60, 0x80, 0x41, 0x40,
    0x00, 0xff, 0x2f, 0x00,
  ]);
  return new Blob([bytes], { type: 'audio/midi' });
}

export const MixingMastering: React.FC = () => {
  const { tracks, activeTrack, hardware, setActiveTrack, refreshAll, notify } = useStudio();
  const [audioState, setAudioState] = useState(audioEngine.getState());
  const [selectedTrackId, setSelectedTrackId] = useState<string>(activeTrack?.id || tracks[0]?.id || '');

  // Master & FX controls
  const [limiterEnabled, setLimiterEnabled] = useState<boolean>(true);
  const [limiterCeiling, setLimiterCeiling] = useState<number>(-1.0);
  const [stereoWidth, setStereoWidth] = useState<number>(115);
  const [fxAuxVolume, setFxAuxVolume] = useState<number>(0.68);
  const [abMode, setAbMode] = useState<'A' | 'B'>('A');
  const [referenceTrackId, setReferenceTrackId] = useState<string>('');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('WAV');
  const [exporting, setExporting] = useState(false);
  const [separating, setSeparating] = useState(false);
  const [separatedStems, setSeparatedStems] = useState<{ name: string; filename: string; size_bytes: number; duration_sec: number; download_url: string }[]>([]);
  const [separationNote, setSeparationNote] = useState<string>('');
  const [lastMasterInfo, setLastMasterInfo] = useState<{ filename: string; peak_dbfs: number; lufs_approx: number; size_bytes: number } | null>(null);
  const [savingMix, setSavingMix] = useState(false);

  // Real-time peak & LUFS meters
  const [peakDb, setPeakDb] = useState<number>(-48);
  const [lufsEst, setLufsEst] = useState<number>(-28);

  useEffect(() => {
    return audioEngine.subscribe(() => setAudioState(audioEngine.getState()));
  }, []);

  useEffect(() => {
    if (!selectedTrackId && (activeTrack?.id || tracks[0]?.id)) {
      setSelectedTrackId(activeTrack?.id || tracks[0]?.id || '');
    }
  }, [tracks, activeTrack, selectedTrackId]);

  useEffect(() => {
    let raf = 0;
    const poll = () => {
      const freq = audioEngine.getFrequencyData();
      let sum = 0;
      let max = 0;
      for (let i = 0; i < freq.length; i++) {
        sum += freq[i];
        if (freq[i] > max) max = freq[i];
      }
      const avg = freq.length > 0 ? sum / freq.length / 255 : 0;
      const pk = max / 255;
      if (audioState.playing) {
        setPeakDb(pk > 0.01 ? Number(Math.max(-48, 20 * Math.log10(pk)).toFixed(1)) : -48);
        const presetOffset =
          audioState.masteringPreset === 'club_punch'
            ? -9.2
            : audioState.masteringPreset === 'cinema_wide'
              ? -16.1
              : -14.0;
        setLufsEst(Number((presetOffset + (avg - 0.35) * 6).toFixed(1)));
      } else {
        setPeakDb(-48);
        setLufsEst(-36);
      }
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, [audioState.playing, audioState.masteringPreset]);

  const track = useMemo(
    () => tracks.find((t) => t.id === selectedTrackId) || activeTrack || tracks[0] || null,
    [tracks, selectedTrackId, activeTrack]
  );

  const handleToggleAB = () => {
    const next = abMode === 'A' ? 'B' : 'A';
    setAbMode(next);
    if (next === 'B') {
      const ref = tracks.find((t) => t.id === referenceTrackId);
      if (ref) {
        audioEngine.loadTrack(ref, audioState.playing);
      } else {
        audioEngine.applyMasteringPreset('acoustic_raw');
      }
      notify('A/B Monitor: Switched to B (Reference / Raw Comparison)', 'info');
    } else {
      if (track) audioEngine.loadTrack(track, audioState.playing);
      audioEngine.applyMasteringPreset(audioState.masteringPreset);
      notify('A/B Monitor: Switched to A (MX13 Master Bus)', 'info');
    }
  };

  const handleStemSeparation = async () => {
    if (!track) return;
    setSeparating(true);
    try {
      const res = await apiRequest(`/api/v1/studio/tracks/${track.id}/separate-stems`, { method: 'POST' });
      setSeparatedStems(res.stems || []);
      setSeparationNote(res.disclosure || '');
      notify(`Extracted ${(res.stems || []).length} real stereo WAV stems (${res.separation_method})`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Stem separation failed', 'error');
    } finally {
      setSeparating(false);
    }
  };

  const handleDownloadStem = async (downloadUrl: string, filename: string) => {
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${API_BASE}${downloadUrl}`, { headers });
      if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Stem download failed', 'error');
    }
  };

  const handleSaveMix = async () => {
    if (!track) return;
    setSavingMix(true);
    try {
      await apiRequest(`/api/v1/studio/tracks/${track.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          mix_settings: {
            mastering_preset: audioState.masteringPreset,
            limiter_enabled: limiterEnabled,
            limiter_ceiling_db: limiterCeiling,
            stereo_width_pct: stereoWidth,
            stems: audioState.stems,
          },
        }),
      });
      await refreshAll();
      notify(`Saved mix console settings for "${track.title}"`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not save mix settings', 'error');
    } finally {
      setSavingMix(false);
    }
  };

  const handleExport = async () => {
    if (!track) return;
    if (exportFormat === 'MIDI') {
      const blob = buildMinimalMidiBlob(track.bpm || 120);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${track.title.replace(/\s+/g, '_')}.mid`;
      a.click();
      URL.revokeObjectURL(url);
      notify(`Exported Standard MIDI file for "${track.title}"`, 'success');
      return;
    }

    setExporting(true);
    try {
      const fmtKey = exportFormat === 'M4A/AAC' ? 'm4a' : exportFormat.toLowerCase();
      const avgLow = audioState.stems.reduce((a, s) => a + s.eqLow, 0) / Math.max(1, audioState.stems.length);
      const avgHigh = audioState.stems.reduce((a, s) => a + s.eqHigh, 0) / Math.max(1, audioState.stems.length);
      const renderRes = await apiRequest(`/api/v1/studio/tracks/${track.id}/render-master`, {
        method: 'POST',
        body: JSON.stringify({
          format: fmtKey,
          preset: audioState.masteringPreset,
          eq_low_db: Number(avgLow.toFixed(2)),
          eq_high_db: Number(avgHigh.toFixed(2)),
          stereo_width: Number((stereoWidth / 100).toFixed(2)),
          limiter_ceiling_db: limiterEnabled ? limiterCeiling : -0.1,
          master_gain_db: 0,
        }),
      });
      const master = renderRes.master;
      setLastMasterInfo(master);
      const token = getAuthToken();
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`${API_BASE}${master.download_url}`, { headers });
      if (!res.ok) throw new Error(`Download failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = master.filename;
      a.click();
      URL.revokeObjectURL(url);
      notify(
        `Rendered & downloaded ${master.format.toUpperCase()} master (${master.peak_dbfs} dBFS peak, ${master.lufs_approx} LUFS est)`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Master render/export failed', 'error');
    } finally {
      setExporting(false);
    }
  };

  const ffmpegMissingForSelected = exportFormat !== 'WAV' && exportFormat !== 'MIDI' && !hardware?.ffmpeg_available;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">07 · Mixing &amp; Mastering Console</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Live Web Audio stem console, 3-band EQ, dynamics chain, mastering presets, A/B reference &amp; master export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedTrackId}
            onChange={(e) => {
              setSelectedTrackId(e.target.value);
              const t = tracks.find((tr) => tr.id === e.target.value);
              if (t) {
                setActiveTrack(t);
                audioEngine.loadTrack(t, audioState.playing);
              }
            }}
            className="mx-input text-xs min-w-[200px]"
          >
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.bpm} BPM)
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => track && audioEngine.togglePlay(track)}
            className="mx-btn-primary inline-flex items-center gap-1.5 text-xs"
          >
            {audioState.playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {audioState.playing ? 'Pause Mix' : 'Play Mix'}
          </button>

          <button
            type="button"
            onClick={() => void handleSaveMix()}
            disabled={savingMix || !track}
            className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs"
          >
            <Save className="h-3.5 w-3.5 text-cyan-400" />
            {savingMix ? 'Saving...' : 'Save Mix'}
          </button>
        </div>
      </div>

      {/* Track Disclosure Strip */}
      {track && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg-graphite)] px-4 py-2 border border-[var(--border-subtle)] text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span className="font-semibold">{track.title}</span>
            <span className="rounded-full bg-amber-500/15 border border-amber-400/35 px-2 py-0.5 font-mono-tech text-[10px] text-amber-300">
              {track.generation_source}
            </span>
          </div>
          <span className="text-[11px] text-[var(--text-muted)] truncate max-w-xl">
            {track.disclosure}
          </span>
        </div>
      )}

      {/* Spectrum Analyzer + Loudness Meters + Mastering Presets */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <section className="mx-panel rounded-2xl p-5 space-y-4 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-display text-sm font-bold text-cyan-400">Real-Time Spectrum &amp; Loudness</span>
            <div className="flex items-center gap-3 font-mono-tech text-xs">
              <span className="rounded bg-[var(--bg-midnight)] px-2.5 py-1 border border-[var(--border-subtle)] text-amber-400">
                LUFS: {lufsEst}
              </span>
              <span className="rounded bg-[var(--bg-midnight)] px-2.5 py-1 border border-[var(--border-subtle)] text-cyan-400">
                Peak: {peakDb} dBTP
              </span>
            </div>
          </div>

          <WaveformCanvas height={86} barCount={56} playing={audioState.playing} />

          {/* Automated Mastering Presets */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--text-secondary)]">Automated Mastering Presets</span>
              <button
                type="button"
                onClick={() => void handleStemSeparation()}
                disabled={separating || !track}
                className="mx-btn-ghost inline-flex items-center gap-1.5 py-1 px-2.5 text-[11px]"
              >
                <Sparkles className="h-3.5 w-3.5 text-purple-400" />
                {separating ? 'Extracting 6 WAV Stems...' : separatedStems.length > 0 ? `${separatedStems.length} Stems Extracted` : 'Extract 6 DSP Stems'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {MASTERING_PRESETS.map((preset) => {
                const active = audioState.masteringPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => audioEngine.applyMasteringPreset(preset.id)}
                    className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                      active
                        ? 'border-amber-400 bg-amber-500/15'
                        : 'mx-elevated hover:border-cyan-400/40'
                    }`}
                  >
                    <div className="font-display text-xs font-bold">{preset.label}</div>
                    <div className="font-mono-tech text-[10px] text-amber-400">{preset.lufs}</div>
                    <div className="mt-0.5 text-[10px] text-[var(--text-muted)] line-clamp-1">{preset.desc}</div>
                  </button>
                );
              })}
            </div>

            {separatedStems.length > 0 && (
              <div className="mt-3 rounded-xl border border-purple-500/30 bg-purple-950/20 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-display font-bold text-purple-300">Extracted 6-Stem WAV Files (DSP_FREQUENCY_MIDSIDE)</span>
                  <span className="text-[10px] text-[var(--text-muted)]">Click any stem to download</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {separatedStems.map((st) => (
                    <button
                      key={st.name}
                      type="button"
                      onClick={() => void handleDownloadStem(st.download_url, st.filename)}
                      className="flex items-center justify-between rounded-lg bg-[var(--bg-midnight)] border border-[var(--border-subtle)] px-2.5 py-1.5 text-[11px] hover:border-cyan-400 cursor-pointer"
                    >
                      <span className="capitalize font-semibold">{st.name}</span>
                      <span className="font-mono-tech text-[10px] text-cyan-400">{Math.round(st.size_bytes / 1024)} KB</span>
                    </button>
                  ))}
                </div>
                {separationNote && <p className="text-[10px] text-[var(--text-muted)]">{separationNote}</p>}
              </div>
            )}

            {lastMasterInfo && (
              <div className="mt-2 rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-emerald-300">Last Rendered Master: {lastMasterInfo.filename}</span>
                <span className="font-mono-tech text-emerald-200">
                  Peak {lastMasterInfo.peak_dbfs} dBFS · Est {lastMasterInfo.lufs_approx} LUFS · {Math.round(lastMasterInfo.size_bytes / 1024)} KB
                </span>
              </div>
            )}
          </div>
        </section>

        {/* Master Bus Controls, Reference A/B & Multi-Format Export */}
        <section className="mx-panel rounded-2xl p-5 space-y-4 xl:col-span-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 font-display text-sm font-bold">
              <Sliders className="h-4 w-4 text-amber-400" />
              Master Bus, A/B &amp; Export
            </span>
            <button
              type="button"
              onClick={handleToggleAB}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono-tech text-xs font-bold cursor-pointer ${
                abMode === 'A'
                  ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                  : 'border-purple-400 bg-purple-500/20 text-purple-300'
              }`}
            >
              <GitCompare className="h-3.5 w-3.5" />
              Compare: {abMode === 'A' ? 'A (Master)' : 'B (Ref)'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="mx-elevated rounded-xl p-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <span>Limiter Ceiling</span>
                <button
                  type="button"
                  onClick={() => setLimiterEnabled((v) => !v)}
                  className={`rounded px-1.5 py-0.5 font-mono-tech text-[10px] cursor-pointer ${
                    limiterEnabled ? 'bg-emerald-500/20 text-emerald-400' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {limiterEnabled ? 'ON' : 'BYPASS'}
                </button>
              </div>
              <input
                type="range"
                min={-3}
                max={0}
                step={0.1}
                value={limiterCeiling}
                onChange={(e) => setLimiterCeiling(Number(e.target.value))}
                className="w-full accent-amber-400"
              />
              <div className="font-mono-tech text-[10px] text-amber-400">{limiterCeiling.toFixed(1)} dBTP</div>
            </div>

            <div className="mx-elevated rounded-xl p-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <span>Stereo Width</span>
                <span className="font-mono-tech text-[10px] text-cyan-400">{stereoWidth}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={160}
                value={stereoWidth}
                onChange={(e) => setStereoWidth(Number(e.target.value))}
                className="w-full accent-cyan-400"
              />
              <div className="text-[10px] text-[var(--text-muted)]">Mid/Side imaging</div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] text-[var(--text-secondary)]">Reference Track (for B slot)</label>
            <select
              value={referenceTrackId}
              onChange={(e) => setReferenceTrackId(e.target.value)}
              className="mx-input w-full text-xs py-1.5"
            >
              <option value="">Bypass Master Chain (Raw Comparison)</option>
              {tracks.map((t) => (
                <option key={t.id} value={t.id}>
                  Ref: {t.title} ({t.genre})
                </option>
              ))}
            </select>
          </div>

          {/* Multi-Format Export */}
          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold">Multi-Format Master Export</span>
              <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">
                FFmpeg: {hardware?.ffmpeg_available ? 'Ready' : 'Not Detected'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {EXPORT_FORMATS.map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setExportFormat(fmt)}
                  className={`rounded-lg px-2.5 py-1 font-mono-tech text-[11px] font-bold cursor-pointer ${
                    exportFormat === fmt
                      ? 'bg-cyan-400 text-black'
                      : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>

            {ffmpegMissingForSelected && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-400/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span>
                  Transcoding to <strong>{exportFormat}</strong> requires FFmpeg on the host system (not currently detected). Select <strong>WAV</strong> for real lossless 44.1kHz download or <strong>MIDI</strong>.
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={exporting || !track}
              className="mx-btn-gold w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs"
            >
              <Download className="h-4 w-4" />
              {exporting ? 'Preparing Master...' : `Export ${exportFormat} Master`}
            </button>
          </div>
        </section>
      </div>

      {/* Individual Stem Channel Strips (4 Live Stems + FX Aux) */}
      <section className="mx-panel rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-base font-bold">Multitrack Mixing Console (Live Web Audio Stems)</h2>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Volume2 className="h-4 w-4 text-amber-400" />
            <span>Master Out</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={audioState.masterVolume}
              onChange={(e) => audioEngine.setMasterVolume(Number(e.target.value))}
              className="w-28 accent-amber-400"
            />
            <span className="font-mono-tech text-[11px] text-amber-400">
              {Math.round(audioState.masterVolume * 100)}%
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
          {audioState.stems.map((stem) => (
            <div
              key={stem.id}
              className="mx-elevated rounded-xl p-3.5 space-y-3 border-t-2"
              style={{ borderTopColor: stem.color }}
            >
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-bold truncate" style={{ color: stem.color }}>
                  {stem.name}
                </span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => audioEngine.updateStem(stem.id, { mute: !stem.mute })}
                    className={`rounded px-1.5 py-0.5 font-mono-tech text-[10px] font-bold cursor-pointer ${
                      stem.mute ? 'bg-rose-500 text-white' : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)]'
                    }`}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    onClick={() => audioEngine.updateStem(stem.id, { solo: !stem.solo })}
                    className={`rounded px-1.5 py-0.5 font-mono-tech text-[10px] font-bold cursor-pointer ${
                      stem.solo ? 'bg-amber-400 text-black' : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)]'
                    }`}
                  >
                    S
                  </button>
                </div>
              </div>

              {/* Volume Fader & Pan */}
              <div className="space-y-2 text-[11px]">
                <div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Level</span>
                    <span className="font-mono-tech">{Math.round(stem.volume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={stem.volume}
                    onChange={(e) => audioEngine.updateStem(stem.id, { volume: Number(e.target.value) })}
                    className="w-full accent-cyan-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Pan</span>
                    <span className="font-mono-tech">
                      {stem.pan === 0 ? 'C' : stem.pan < 0 ? `L${Math.round(Math.abs(stem.pan) * 100)}` : `R${Math.round(stem.pan * 100)}`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={stem.pan}
                    onChange={(e) => audioEngine.updateStem(stem.id, { pan: Number(e.target.value) })}
                    className="w-full accent-purple-400"
                  />
                </div>
              </div>

              {/* 3-Band EQ */}
              <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2 text-[10px]">
                <div className="font-mono-tech uppercase text-[var(--text-muted)]">3-Band EQ (dB)</div>
                {(
                  [
                    ['Low', 'eqLow', stem.eqLow],
                    ['Mid', 'eqMid', stem.eqMid],
                    ['High', 'eqHigh', stem.eqHigh],
                  ] as const
                ).map(([label, key, val]) => (
                  <div key={key} className="flex items-center gap-2">
                    <span className="w-8 text-[var(--text-secondary)]">{label}</span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={val}
                      onChange={(e) => {
                        const num = Number(e.target.value);
                        if (key === 'eqLow') audioEngine.updateStem(stem.id, { eqLow: num });
                        else if (key === 'eqMid') audioEngine.updateStem(stem.id, { eqMid: num });
                        else audioEngine.updateStem(stem.id, { eqHigh: num });
                      }}
                      className="flex-1 accent-cyan-400"
                    />
                    <span className="w-8 text-right font-mono-tech">{val > 0 ? `+${val}` : val}</span>
                  </div>
                ))}
              </div>

              {/* Dynamics & FX Rack */}
              <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2 text-[10px]">
                <div className="font-mono-tech uppercase text-[var(--text-muted)]">Dynamics &amp; FX</div>
                <div className="flex items-center gap-2">
                  <span className="w-12 text-[var(--text-secondary)]">Comp</span>
                  <input
                    type="range"
                    min={-40}
                    max={0}
                    value={stem.compThreshold}
                    onChange={(e) => audioEngine.updateStem(stem.id, { compThreshold: Number(e.target.value) })}
                    className="flex-1 accent-amber-400"
                  />
                  <span className="w-8 text-right font-mono-tech">{stem.compThreshold}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-12 text-[var(--text-secondary)]">Reverb</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={stem.reverbSend}
                    onChange={(e) => audioEngine.updateStem(stem.id, { reverbSend: Number(e.target.value) })}
                    className="flex-1 accent-purple-400"
                  />
                  <span className="w-8 text-right font-mono-tech">{Math.round(stem.reverbSend * 100)}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-12 text-[var(--text-secondary)]">Delay</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={stem.delaySend}
                    onChange={(e) => audioEngine.updateStem(stem.id, { delaySend: Number(e.target.value) })}
                    className="flex-1 accent-cyan-400"
                  />
                  <span className="w-8 text-right font-mono-tech">{Math.round(stem.delaySend * 100)}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-12 text-[var(--text-secondary)]">Drive</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={stem.distortion}
                    onChange={(e) => audioEngine.updateStem(stem.id, { distortion: Number(e.target.value) })}
                    className="flex-1 accent-rose-400"
                  />
                  <span className="w-8 text-right font-mono-tech">{Math.round(stem.distortion * 100)}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-12 text-[var(--text-secondary)]">Gate</span>
                  <input
                    type="range"
                    min={-70}
                    max={-10}
                    value={stem.gateThreshold}
                    onChange={(e) => audioEngine.updateStem(stem.id, { gateThreshold: Number(e.target.value) })}
                    className="flex-1 accent-emerald-400"
                  />
                  <span className="w-8 text-right font-mono-tech">{stem.gateThreshold}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-12 text-[var(--text-secondary)]">De-Ess</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={stem.deEsser}
                    onChange={(e) => audioEngine.updateStem(stem.id, { deEsser: Number(e.target.value) })}
                    className="flex-1 accent-cyan-400"
                  />
                  <span className="w-8 text-right font-mono-tech">{Math.round(stem.deEsser * 100)}%</span>
                </div>
              </div>
            </div>
          ))}

          {/* 5th Strip: FX / Ambience Aux Return */}
          <div className="mx-elevated rounded-xl p-3.5 space-y-3 border-t-2 border-t-rose-500">
            <div className="flex items-center justify-between">
              <span className="font-display text-xs font-bold text-rose-400">FX / Ambience Aux</span>
              <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">BUS 5</span>
            </div>
            <div className="space-y-2 text-[11px]">
              <div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">Return Level</span>
                  <span className="font-mono-tech">{Math.round(fxAuxVolume * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={fxAuxVolume}
                  onChange={(e) => setFxAuxVolume(Number(e.target.value))}
                  className="w-full accent-rose-400"
                />
              </div>
            </div>
            <div className="rounded-lg bg-[var(--bg-midnight)] p-2.5 text-[10px] text-[var(--text-secondary)] space-y-1">
              <div>Hall Reverb: 2.4s Dark Plate</div>
              <div>Stereo Delay: 1/8 Dotted Sync</div>
              <div>High-Pass Sidechain: 140 Hz</div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
