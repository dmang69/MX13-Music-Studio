import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  Headphones,
  Lock,
  Mic,
  Play,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Volume2,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useStudio } from '../context/StudioContext';

interface VoiceProfile {
  id: string;
  name: string;
  artist_id?: string | null;
  voice_type: 'synthetic' | 'cloned' | 'licensed_preset' | string;
  timbre: string;
  language: string;
  provider_id: string;
  is_cloned: boolean;
  consent_verified: boolean;
  consent_holder_name?: string | null;
  consent_document_ref?: string | null;
  created_at?: string;
}

export const VoiceStudio: React.FC = () => {
  const { artists, providers, notify } = useStudio();

  const [voices, setVoices] = useState<VoiceProfile[]>([]);
  const [loading, setLoading] = useState(true);

  // Create Voice Form
  const [name, setName] = useState('');
  const [artistId, setArtistId] = useState('');
  const [voiceType, setVoiceType] = useState<'synthetic' | 'licensed_preset' | 'cloned'>('synthetic');
  const [timbre, setTimbre] = useState('Warm Baritone with Arena Grit');
  const [language, setLanguage] = useState('en');
  const [providerId, setProviderId] = useState('elevenlabs');

  // Mandatory Consent Gate fields for cloned voices
  const [consentVerified, setConsentVerified] = useState(false);
  const [consentStatementSigned, setConsentStatementSigned] = useState(false);
  const [consentHolderName, setConsentHolderName] = useState('');
  const [consentDocumentRef, setConsentDocumentRef] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);

  // Vocal Chain Controls
  const [harmonyMode, setHarmonyMode] = useState<'off' | '3rd' | '5th' | 'octave' | 'choir'>('3rd');
  const [doubling, setDoubling] = useState(35);
  const [pitchCorrection, setPitchCorrection] = useState(45);
  const [vocalCleanup, setVocalCleanup] = useState(true);
  const [noiseReduction, setNoiseReduction] = useState(60);

  // TTS / STT Preview
  const [ttsText, setTtsText] = useState('Leave the outdated behind. Welcome to MX13 Music Studios.');
  const [sttTranscript, setSttTranscript] = useState('');
  const [listeningStt, setListeningStt] = useState(false);

  const loadVoices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ voices: VoiceProfile[] }>('/api/v1/studio/voices');
      setVoices(res.voices || []);
    } catch {
      setVoices([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVoices();
  }, [loadVoices]);

  const handleCreateVoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setBackendError(null);
    if (!name.trim()) {
      notify('Enter a vocal profile name.', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const isCloned = voiceType === 'cloned';
      const res = await apiRequest<{ voice: VoiceProfile }>('/api/v1/studio/voices', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          artist_id: artistId || null,
          voice_type: voiceType,
          timbre: timbre.trim(),
          language,
          provider_id: providerId,
          is_cloned: isCloned,
          consent_verified: consentVerified,
          consent_holder_name: consentHolderName.trim() || null,
          consent_document_ref: consentDocumentRef.trim() || null,
          consent_statement_signed: consentStatementSigned,
        }),
      });
      if (res.voice) {
        setVoices((prev) => [res.voice, ...prev]);
        setName('');
        setConsentHolderName('');
        setConsentDocumentRef('');
        setConsentVerified(false);
        setConsentStatementSigned(false);
        notify(`Created voice profile "${res.voice.name}"`, 'success');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Voice creation rejected by backend';
      setBackendError(msg);
      notify(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTtsPreview = () => {
    if (!('speechSynthesis' in window)) {
      notify('Browser SpeechSynthesis API unavailable in this runtime.', 'warning');
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(ttsText);
    utter.lang = language === 'en' ? 'en-US' : language;
    utter.rate = 0.96;
    utter.pitch = harmonyMode === 'octave' ? 1.15 : 0.92;
    window.speechSynthesis.speak(utter);
    notify('Auditioning TTS vocal phrase via local browser speech engine', 'info');
  };

  const handleSttPreview = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      notify('Browser SpeechRecognition (STT) is not supported in this browser.', 'warning');
      return;
    }
    const rec = new SR();
    rec.lang = language === 'en' ? 'en-US' : language;
    setListeningStt(true);
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript || '';
      setSttTranscript(text);
      setTtsText(text || ttsText);
    };
    rec.onerror = () => setListeningStt(false);
    rec.onend = () => setListeningStt(false);
    rec.start();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">08 · Voice Studio</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Consent-gated vocal identities, virtual singers, vocal processing chain &amp; TTS/STT auditioning.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-400">
          <Lock className="h-3.5 w-3.5" />
          Strict Consent Enforcement Active
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Create Voice Profile (with Mandatory Consent Gate) */}
        <form onSubmit={(e) => void handleCreateVoice(e)} className="mx-panel rounded-2xl p-5 space-y-4 xl:col-span-6">
          <div className="flex items-center gap-2">
            <Headphones className="h-4 w-4 text-cyan-400" />
            <h2 className="font-display text-base font-bold">Create Vocal Identity</h2>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['synthetic', 'Original Virtual'],
                ['licensed_preset', 'Licensed AI Singer'],
                ['cloned', 'Authorized Clone'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setVoiceType(id);
                  setBackendError(null);
                }}
                className={`rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer transition ${
                  voiceType === id
                    ? id === 'cloned'
                      ? 'border-amber-400 bg-amber-500/15 text-amber-300'
                      : 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                    : 'mx-elevated text-[var(--text-secondary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Voice Profile Name *</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Warm Studio Alto"
                className="mx-input w-full text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Linked MX13 Artist</label>
              <select value={artistId} onChange={(e) => setArtistId(e.target.value)} className="mx-input w-full text-xs">
                <option value="">Unassigned Studio Voice</option>
                {artists.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--text-secondary)]">Vocal Timbre &amp; Range</label>
              <input
                value={timbre}
                onChange={(e) => setTimbre(e.target.value)}
                className="mx-input w-full text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Language</label>
                <select value={language} onChange={(e) => setLanguage(e.target.value)} className="mx-input w-full text-xs">
                  <option value="en">English</option>
                  <option value="es">Spanish</option>
                  <option value="fr">French</option>
                  <option value="ja">Japanese</option>
                  <option value="ko">Korean</option>
                  <option value="de">German</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-secondary)]">Provider</label>
                <select value={providerId} onChange={(e) => setProviderId(e.target.value)} className="mx-input w-full text-xs">
                  <option value="local_models">Local Models</option>
                  <option value="elevenlabs">ElevenLabs</option>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Mandatory Consent Gate for Voice Cloning */}
          {voiceType === 'cloned' && (
            <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                Mandatory Voice Cloning Consent Gate (Server-Enforced)
              </div>
              <p className="text-[11px] text-amber-100/85">
                Cloning any real person&apos;s voice requires verified rights-holder consent, legal holder name, and signed statement or document reference. Unconsented submissions are rejected by the MX13 backend and logged to the audit trail.
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  value={consentHolderName}
                  onChange={(e) => setConsentHolderName(e.target.value)}
                  placeholder="Consent Holder Full Legal Name *"
                  className="mx-input text-xs"
                />
                <input
                  value={consentDocumentRef}
                  onChange={(e) => setConsentDocumentRef(e.target.value)}
                  placeholder="Consent Doc / Contract Ref (e.g., MX13-CONSENT-2026)"
                  className="mx-input text-xs"
                />
              </div>

              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentVerified}
                  onChange={(e) => setConsentVerified(e.target.checked)}
                  className="mt-0.5 accent-amber-400"
                />
                <span>I confirm verified, documented consent from the voice rights holder.</span>
              </label>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentStatementSigned}
                  onChange={(e) => setConsentStatementSigned(e.target.checked)}
                  className="mt-0.5 accent-amber-400"
                />
                <span>Signed talent vocal-likeness consent agreement is archived on file.</span>
              </label>
            </div>
          )}

          {backendError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/45 bg-rose-500/15 p-3 text-xs text-rose-200">
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-rose-300">Backend Consent Gate Rejection</div>
                <p className="mt-0.5">{backendError}</p>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="mx-btn-primary w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs"
          >
            <Plus className="h-4 w-4" />
            {submitting ? 'Submitting to Voice Registry...' : 'Register Voice Profile'}
          </button>
        </form>

        {/* Right: Vocal Chain Controls + TTS/STT Preview */}
        <div className="space-y-6 xl:col-span-6">
          <section className="mx-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-purple-400" />
              <h2 className="font-display text-base font-bold">Vocal Processing Chain</h2>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1.5 block text-[11px] text-[var(--text-secondary)]">AI Harmonies</label>
                <div className="flex flex-wrap gap-1.5">
                  {(['off', '3rd', '5th', 'octave', 'choir'] as const).map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setHarmonyMode(h)}
                      className={`rounded-lg px-3 py-1 font-mono-tech text-[11px] uppercase cursor-pointer ${
                        harmonyMode === h
                          ? 'bg-purple-500 text-white font-bold'
                          : 'bg-[var(--bg-midnight)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                      }`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Vocal Doubling Width</span>
                    <span className="font-mono-tech text-cyan-400">{doubling}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={doubling}
                    onChange={(e) => setDoubling(Number(e.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Pitch Correction</span>
                    <span className="font-mono-tech text-amber-400">{pitchCorrection}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={pitchCorrection}
                    onChange={(e) => setPitchCorrection(Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Noise Reduction</span>
                    <span className="font-mono-tech text-emerald-400">{noiseReduction}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={noiseReduction}
                    onChange={(e) => setNoiseReduction(Number(e.target.value))}
                    className="w-full accent-emerald-400"
                  />
                </div>
                <div className="flex items-center justify-between rounded-xl bg-[var(--bg-midnight)] px-3 py-2 border border-[var(--border-subtle)]">
                  <span>Breath &amp; Plosive Cleanup</span>
                  <input
                    type="checkbox"
                    checked={vocalCleanup}
                    onChange={(e) => setVocalCleanup(e.target.checked)}
                    className="accent-cyan-400"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* TTS / STT Preview */}
          <section className="mx-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-cyan-400" />
                <h2 className="font-display text-sm font-bold">Multi-Language TTS / STT Audition</h2>
              </div>
              <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">LANG: {language.toUpperCase()}</span>
            </div>
            <textarea
              rows={2}
              value={ttsText}
              onChange={(e) => setTtsText(e.target.value)}
              className="mx-input w-full text-xs"
              placeholder="Enter lyric line or narration to preview..."
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTtsPreview}
                className="mx-btn-gold inline-flex items-center gap-1.5 text-xs"
              >
                <Volume2 className="h-3.5 w-3.5" />
                TTS Preview
              </button>
              <button
                type="button"
                onClick={handleSttPreview}
                className={`mx-btn-ghost inline-flex items-center gap-1.5 text-xs ${
                  listeningStt ? 'border-rose-400 text-rose-300' : ''
                }`}
              >
                <Mic className="h-3.5 w-3.5 text-cyan-400" />
                {listeningStt ? 'Listening...' : 'STT Dictate'}
              </button>
              {sttTranscript && (
                <span className="text-[11px] text-emerald-400 truncate">Heard: &ldquo;{sttTranscript}&rdquo;</span>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Registered Voices Roster */}
      <section className="mx-panel rounded-2xl p-5 space-y-3">
        <h2 className="font-display text-base font-bold">Registered Vocal Profiles ({voices.length})</h2>
        {loading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading voice registry...</p>
        ) : voices.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No voices registered yet.</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {voices.map((v) => (
              <div key={v.id} className="mx-elevated rounded-xl p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display text-sm font-bold">{v.name}</div>
                    <div className="text-[11px] text-cyan-400">{v.timbre}</div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono-tech text-[10px] uppercase border ${
                      v.is_cloned
                        ? 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                        : 'border-cyan-400/35 bg-cyan-500/15 text-cyan-300'
                    }`}
                  >
                    {v.voice_type}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-muted)] font-mono-tech">
                  <span>LANG: {v.language}</span>
                  <span>•</span>
                  <span>PROVIDER: {v.provider_id}</span>
                </div>
                <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 text-emerald-400">
                    {v.consent_verified ? <CheckCircle2 className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                    {v.consent_holder_name || 'Verified Preset'}
                  </span>
                  <button
                    type="button"
                    onClick={handleTtsPreview}
                    className="inline-flex items-center gap-1 text-cyan-400 hover:underline cursor-pointer"
                  >
                    <Play className="h-3 w-3" />
                    Test
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
