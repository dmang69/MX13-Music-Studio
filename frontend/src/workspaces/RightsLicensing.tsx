import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileCode2,
  FileText,
  Info,
  Mic,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useStudio } from '../context/StudioContext';

interface RightsRecordItem {
  id: string;
  track_id?: string | null;
  release_id?: string | null;
  title: string;
  rights_holder: string;
  pro_affiliation: string;
  isrc: string;
  iswc: string;
  ai_disclosure: string;
  license_type: string;
  sync_cleared: boolean;
  notes: string;
  created_at?: string;
}

interface CreationRecordData {
  id: string;
  track_id: string;
  creator_name: string;
  generation_source: string;
  provider_id: string;
  prompt_snapshot: string;
  lyrics_snapshot: string;
  parameters: Record<string, unknown>;
  audio_sha256: string;
  human_authorship_notes: string;
  created_at?: string;
}

interface CreationRecordResponse {
  record: CreationRecordData;
  markdown: string;
}

const COMPLIANCE_CHECKLIST = [
  { label: 'Master Recording Ownership', status: 'Documented', detail: 'Track WAV SHA-256 & studio timestamps stored per revision.' },
  { label: 'Composition & Lyrics Authorship', status: 'Human Verified', detail: 'Human-written lyrics & arrangement tracked separately from AI renders.' },
  { label: 'Sample & Stem Clearance', status: 'Self-Attested', detail: 'Log third-party sample packs and royalty-free license codes.' },
  { label: 'Voice Cloning Consent Gate', status: 'Enforced', detail: 'Backend blocks cloned voice creation without signed consent holder record.' },
  { label: 'AI Model Terms & Commercial Usage', status: 'Transparent', detail: 'Distinguishes commercial license eligibility vs human copyright registrability.' },
];

export const RightsLicensing: React.FC = () => {
  const { tracks, notify } = useStudio();
  const [rights, setRights] = useState<RightsRecordItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create rights record form
  const [title, setTitle] = useState<string>('');
  const [trackId, setTrackId] = useState<string>('');
  const [rightsHolder, setRightsHolder] = useState<string>('MX13 Entertainment');
  const [proAffiliation, setProAffiliation] = useState<string>('SOCAN');
  const [isrc, setIsrc] = useState<string>('');
  const [iswc, setIswc] = useState<string>('');
  const [aiDisclosure, setAiDisclosure] = useState<string>('Human-Directed AI Assisted');
  const [licenseType, setLicenseType] = useState<string>('All Rights Reserved');
  const [syncCleared, setSyncCleared] = useState<boolean>(true);
  const [notes, setNotes] = useState<string>('');
  const [creating, setCreating] = useState<boolean>(false);

  // Creation Record viewer
  const [selectedTrackId, setSelectedTrackId] = useState<string>('');
  const [creationRecord, setCreationRecord] = useState<CreationRecordResponse | null>(null);
  const [loadingRecord, setLoadingRecord] = useState<boolean>(false);

  // Three-tier license certificate generator
  const [certTierId, setCertTierId] = useState<string>('tier_1_creator');
  const [issuingCert, setIssuingCert] = useState<boolean>(false);
  const [issuedCert, setIssuedCert] = useState<{
    certificate_id: string;
    markdown: string;
    html: string;
    tier: { name: string; price_label: string };
  } | null>(null);

  const loadRights = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ rights: RightsRecordItem[] }>('/api/v1/business/rights');
      setRights(res.rights || []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load rights registry');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRights();
  }, [loadRights]);

  useEffect(() => {
    if (!selectedTrackId && tracks.length > 0) {
      setSelectedTrackId(tracks[0].id);
    }
  }, [selectedTrackId, tracks]);

  const loadCreationRecord = useCallback(async (tid: string) => {
    if (!tid) return;
    setLoadingRecord(true);
    try {
      const res = await apiRequest<CreationRecordResponse>(`/api/v1/business/creation-records/${tid}`);
      setCreationRecord(res);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not load creation provenance record', 'error');
      setCreationRecord(null);
    } finally {
      setLoadingRecord(false);
    }
  }, [notify]);

  useEffect(() => {
    if (selectedTrackId) {
      void loadCreationRecord(selectedTrackId);
    }
  }, [selectedTrackId, loadCreationRecord]);

  const handleCreateRight = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('Enter a work or agreement title.', 'warning');
      return;
    }
    setCreating(true);
    try {
      await apiRequest('/api/v1/business/rights', {
        method: 'POST',
        body: JSON.stringify({
          track_id: trackId || null,
          title: title.trim(),
          rights_holder: rightsHolder.trim() || 'MX13 Entertainment',
          pro_affiliation: proAffiliation,
          isrc: isrc.trim(),
          iswc: iswc.trim(),
          ai_disclosure: aiDisclosure,
          license_type: licenseType,
          sync_cleared: syncCleared,
          notes: notes.trim(),
        }),
      });
      setTitle('');
      setNotes('');
      notify('Registered rights & clearance record', 'success');
      await loadRights();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to register rights record', 'error');
    } finally {
      setCreating(false);
    }
  };

  const downloadCreationRecord = (fmt: 'md' | 'json') => {
    if (!creationRecord) return;
    const track = tracks.find((t) => t.id === selectedTrackId);
    const slug = (track?.title || 'track').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const blob =
      fmt === 'md'
        ? new Blob([creationRecord.markdown], { type: 'text/markdown;charset=utf-8' })
        : new Blob([JSON.stringify(creationRecord.record, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}_creation_record.${fmt}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify(`Downloaded Creation Record (.${fmt})`, 'success');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-emerald-400">
            <Scale className="h-4 w-4" />
            Workspace 18 · Rights, Licensing &amp; Provenance
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">Rights Hub &amp; Creation Provenance Records</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Track master &amp; composition ownership, sample clearances, voice consents, AI model licenses, and exportable SHA-256 Creation Records.
          </p>
        </div>
        <button onClick={() => void loadRights()} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs self-start">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Registry
        </button>
      </div>

      {/* Commercial Usage vs Copyright Eligibility Clarity Banner */}
      <div className="rounded-xl border border-cyan-400/35 bg-cyan-500/10 p-4 flex items-start gap-3 text-xs">
        <Info className="h-5 w-5 text-cyan-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-bold text-cyan-300">Commercial Usage Rights vs. Copyright Registration Clarity</div>
          <p className="text-[var(--text-secondary)] leading-relaxed">
            <strong>Commercial usage</strong> depends on your underlying AI provider license terms and cleared samples/stems. <strong>Copyright eligibility</strong> in most jurisdictions (e.g., US Copyright Office / Canadian Copyright Act) covers human-authored lyrics, vocal performances, melody selection, and creative arrangement — not purely unedited AI output. Export each track&apos;s <strong>Creation Record</strong> below to preserve an auditable chain of human authorship.
          </p>
        </div>
      </div>

      {/* 5-Pillar Compliance Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {COMPLIANCE_CHECKLIST.map((item) => (
          <div key={item.label} className="mx-panel rounded-xl p-3.5 space-y-1">
            <div className="flex items-center justify-between gap-1">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="font-mono-tech text-[10px] rounded-full bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                {item.status}
              </span>
            </div>
            <div className="font-semibold text-xs pt-1">{item.label}</div>
            <p className="text-[11px] text-[var(--text-secondary)] leading-snug">{item.detail}</p>
          </div>
        ))}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-rose-400" /> {errorMsg}
        </div>
      )}

      {/* Main Grid: Rights Registry + Downloadable Creation Record */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Register & List Rights */}
        <div className="lg:col-span-7 space-y-5">
          <form onSubmit={handleCreateRight} className="mx-panel rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-sm font-bold flex items-center gap-2">
              <Plus className="h-4 w-4 text-cyan-400" />
              Register Rights, Clearance or Collaborator Agreement
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                value={title}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTitle(e.target.value)}
                placeholder="Work / Agreement Title *"
                className="mx-input text-xs"
              />
              <select
                value={trackId}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                  const id = e.target.value;
                  setTrackId(id);
                  const tr = tracks.find((t) => t.id === id);
                  if (tr) {
                    if (!title) setTitle(tr.title);
                    if (tr.isrc) setIsrc(tr.isrc);
                  }
                }}
                className="mx-input text-xs"
              >
                <option value="">Link Track (Optional)</option>
                {tracks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <input
                value={rightsHolder}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setRightsHolder(e.target.value)}
                placeholder="Rights Holder (Master / Composition)"
                className="mx-input text-xs"
              />
              <select
                value={proAffiliation}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setProAffiliation(e.target.value)}
                className="mx-input text-xs"
              >
                <option value="SOCAN">SOCAN (Canada)</option>
                <option value="ASCAP">ASCAP (US)</option>
                <option value="BMI">BMI (US)</option>
                <option value="SESAC">SESAC</option>
                <option value="PRS">PRS for Music (UK)</option>
                <option value="Independent">Independent / Direct</option>
              </select>
              <input
                value={isrc}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setIsrc(e.target.value)}
                placeholder="ISRC (e.g. CA-MX1-26-00001)"
                className="mx-input text-xs font-mono-tech"
              />
              <input
                value={iswc}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setIswc(e.target.value)}
                placeholder="ISWC (e.g. T-313.000.001-3)"
                className="mx-input text-xs font-mono-tech"
              />
              <select
                value={aiDisclosure}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setAiDisclosure(e.target.value)}
                className="mx-input text-xs"
              >
                <option value="100% Human Authored & Recorded">100% Human Authored &amp; Recorded</option>
                <option value="Human-Directed AI Assisted">Human-Directed AI Assisted</option>
                <option value="Licensed AI Model + Human Lyrics">Licensed AI Model + Human Lyrics</option>
                <option value="Voice Consent Verified Clone">Voice Consent Verified Clone</option>
              </select>
              <select
                value={licenseType}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setLicenseType(e.target.value)}
                className="mx-input text-xs"
              >
                <option value="All Rights Reserved">All Rights Reserved (Exclusive)</option>
                <option value="One-Stop Sync Ready">One-Stop Sync Ready</option>
                <option value="Non-Exclusive Commercial Beat License">Non-Exclusive Commercial Beat License</option>
                <option value="Sample Clearance Addendum">Sample Clearance Addendum</option>
                <option value="Creative Commons BY-NC 4.0">Creative Commons BY-NC 4.0</option>
              </select>
            </div>
            <textarea
              rows={2}
              value={notes}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNotes(e.target.value)}
              placeholder="Sample clearances, voice consent document reference, songwriter/producer agreement terms..."
              className="mx-input w-full text-xs"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncCleared}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSyncCleared(e.target.checked)}
                  className="accent-emerald-400"
                />
                Cleared for Sync Licensing (Film / TV / Games)
              </label>
              <button type="submit" disabled={creating} className="mx-btn-primary text-xs">
                {creating ? 'Registering...' : 'Save Rights Record'}
              </button>
            </div>
          </form>

          {/* Registered Rights List */}
          <div className="mx-panel rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-sm font-bold">Registered Rights &amp; Clearances ({rights.length})</h2>
            {rights.length === 0 ? (
              <div className="mx-elevated rounded-xl p-6 text-center text-xs text-[var(--text-muted)]">
                No rights records registered yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {rights.map((r) => (
                  <div key={r.id} className="mx-elevated rounded-xl p-4 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm">{r.title}</div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          Holder: <strong className="text-[var(--text-primary)]">{r.rights_holder}</strong> · PRO: {r.pro_affiliation} · {r.license_type}
                        </div>
                      </div>
                      <span
                        className={`font-mono-tech rounded-full px-2.5 py-0.5 text-[10px] border ${
                          r.sync_cleared
                            ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                            : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                        }`}
                      >
                        {r.sync_cleared ? 'SYNC CLEARED' : 'SYNC PENDING'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2 font-mono-tech text-[10px]">
                      {r.isrc && <span className="rounded bg-[var(--bg-midnight)] px-2 py-0.5 text-cyan-300">ISRC: {r.isrc}</span>}
                      {r.iswc && <span className="rounded bg-[var(--bg-midnight)] px-2 py-0.5 text-amber-300">ISWC: {r.iswc}</span>}
                      <span className="rounded bg-purple-500/15 px-2 py-0.5 text-purple-300">{r.ai_disclosure}</span>
                    </div>
                    {r.notes && <p className="text-xs text-[var(--text-secondary)]">{r.notes}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Downloadable Creation Record Provenance Viewer */}
        <div className="lg:col-span-5 mx-panel rounded-2xl p-5 space-y-4 h-fit">
          <div>
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <FileText className="h-4 w-4 text-amber-400" />
              Creation &amp; Provenance Record
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Verifiable documentation of human lyrics, audio SHA-256 hash, AI models used, and authorship notes.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Inspect Track</label>
            <select
              value={selectedTrackId}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setSelectedTrackId(e.target.value)}
              className="mx-input w-full text-xs"
            >
              {tracks.length === 0 && <option value="">No tracks available</option>}
              {tracks.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.title} ({tr.isrc || 'No ISRC'})
                </option>
              ))}
            </select>
          </div>

          {loadingRecord ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">Loading provenance record...</div>
          ) : creationRecord ? (
            <div className="space-y-3">
              <div className="mx-elevated rounded-xl p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Creator</span>
                  <span className="font-semibold">{creationRecord.record.creator_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Generation Source</span>
                  <span className="font-mono-tech text-amber-300">{creationRecord.record.generation_source}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Provider / Model</span>
                  <span className="font-mono-tech text-cyan-300">{creationRecord.record.provider_id}</span>
                </div>
                <div className="pt-1 border-t border-[var(--border-subtle)]">
                  <div className="text-[10px] text-[var(--text-muted)] uppercase font-mono-tech">Audio WAV SHA-256</div>
                  <div className="font-mono-tech text-[10px] text-emerald-400 break-all mt-0.5">
                    {creationRecord.record.audio_sha256 || 'Not hashed yet'}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[var(--bg-midnight)] border border-[var(--border-subtle)] p-3.5 max-h-64 overflow-y-auto">
                <pre className="whitespace-pre-wrap font-mono-tech text-[11px] text-[var(--text-secondary)] leading-relaxed">
                  {creationRecord.markdown}
                </pre>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => downloadCreationRecord('md')}
                  className="mx-btn-primary inline-flex items-center justify-center gap-1.5 text-xs"
                >
                  <Download className="h-3.5 w-3.5" /> Export .MD
                </button>
                <button
                  onClick={() => downloadCreationRecord('json')}
                  className="mx-btn-gold inline-flex items-center justify-center gap-1.5 text-xs"
                >
                  <FileCode2 className="h-3.5 w-3.5" /> Export .JSON
                </button>
              </div>

              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-[11px] text-emerald-300 flex items-center gap-2">
                <Mic className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Voice consent &amp; AI license disclosures are automatically bundled into Distribution ZIP exports.
                </span>
              </div>

              {/* Three-Tier Paid License Certificate Generator */}
              <div className="rounded-xl border border-cyan-500/30 bg-[var(--bg-midnight)] p-3.5 space-y-2.5 text-xs">
                <div className="font-display font-bold text-cyan-300 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4" /> Three-Tier License Certificate Generator
                </div>
                <select
                  aria-label="License tier"
                  value={certTierId}
                  onChange={(e) => setCertTierId(e.target.value)}
                  className="mx-input w-full text-xs"
                >
                  <option value="tier_1_creator">Tier 1 — Creator Standard (Included · Own Everything · No Caps)</option>
                  <option value="tier_2_commercial_sync">Tier 2 — Pro Commercial &amp; Sync (CA$29 / Studio)</option>
                  <option value="tier_3_exclusive_buyout">Tier 3 — Exclusive Master &amp; Publishing Buyout (CA$149)</option>
                </select>
                <button
                  type="button"
                  disabled={issuingCert || !selectedTrackId}
                  onClick={async () => {
                    if (!selectedTrackId) return;
                    setIssuingCert(true);
                    try {
                      const cert = await apiRequest<{
                        certificate_id: string;
                        markdown: string;
                        html: string;
                        tier: { name: string; price_label: string };
                      }>(`/api/v1/business/license-certificates/${selectedTrackId}`, {
                        method: 'POST',
                        body: JSON.stringify({ tier_id: certTierId, licensee_name: rightsHolder }),
                      });
                      setIssuedCert(cert);
                      notify(`Issued certificate ${cert.certificate_id} (${cert.tier.name})`, 'success');
                    } catch (err: unknown) {
                      notify(err instanceof Error ? err.message : 'Failed to issue certificate', 'error');
                    } finally {
                      setIssuingCert(false);
                    }
                  }}
                  className="mx-btn-primary w-full text-xs"
                >
                  {issuingCert ? 'Issuing Certificate...' : 'Issue License Certificate'}
                </button>
                {issuedCert && (
                  <div className="space-y-2 pt-1 border-t border-[var(--border-subtle)]">
                    <div className="font-mono-tech text-[11px] text-emerald-300">
                      Issued: {issuedCert.certificate_id} ({issuedCert.tier.name})
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const blob = new Blob([issuedCert.html], { type: 'text/html;charset=utf-8' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `${issuedCert.certificate_id}.html`;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          URL.revokeObjectURL(url);
                        }}
                        className="mx-btn-gold inline-flex items-center justify-center gap-1 text-xs"
                      >
                        <Download className="h-3 w-3" /> Certificate .HTML
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const blob = new Blob([issuedCert.markdown], { type: 'text/markdown;charset=utf-8' });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `${issuedCert.certificate_id}.md`;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          URL.revokeObjectURL(url);
                        }}
                        className="mx-btn-ghost inline-flex items-center justify-center gap-1 text-xs"
                      >
                        <FileText className="h-3 w-3" /> Certificate .MD
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="mx-elevated rounded-xl p-6 text-center text-xs text-[var(--text-muted)]">
              Select a track to inspect or export its Creation Record.
            </div>
          )}

          <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
            All rights updates are logged to the immutable security audit trail.
          </div>
        </div>
      </div>
    </div>
  );
};
