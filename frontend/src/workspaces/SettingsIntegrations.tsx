import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Eye,
  HardDrive,
  KeyRound,
  Keyboard,
  LogIn,
  Moon,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  UserPlus,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../api/client';
import { useStudio } from '../context/StudioContext';
import type { UserProfile } from '../types';

interface PricingPlan {
  id: string;
  name: string;
  price_cad: number | null;
  price_display?: string;
  interval: string;
  monthly_credits: number;
  rollover_credits: boolean;
  max_artists: number;
  popular?: boolean;
  features: string[];
}

interface CreditPack {
  id: string;
  name: string;
  credits: number;
  price_cad: number;
  never_expires: boolean;
  popular?: boolean;
}

interface PricingResponse {
  currency: string;
  plans: PricingPlan[];
  credit_packs: CreditPack[];
  current_plan: string;
  credit_balance: number;
}

export const SettingsIntegrations: React.FC = () => {
  const {
    user,
    hardware,
    theme,
    highContrast,
    reducedMotion,
    setTheme,
    setHighContrast,
    setReducedMotion,
    refreshAll,
    notify,
  } = useStudio();

  const [pricing, setPricing] = useState<PricingResponse | null>(null);
  const [subscribingId, setSubscribingId] = useState<string | null>(null);
  const [buyingPackId, setBuyingPackId] = useState<string | null>(null);

  // Auth login / register
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [totpLoginCode, setTotpLoginCode] = useState<string>('');
  const [authSubmitting, setAuthSubmitting] = useState<boolean>(false);

  // TOTP MFA Setup
  const [mfaSecret, setMfaSecret] = useState<string>('');
  const [mfaUri, setMfaUri] = useState<string>('');
  const [mfaVerifyCode, setMfaVerifyCode] = useState<string>('');
  const [mfaWorking, setMfaWorking] = useState<boolean>(false);

  // Desktop Local Storage & Hybrid Processing Preferences
  const [processingPref, setProcessingPref] = useState<string>(
    () => localStorage.getItem('mx13_processing_pref') || 'hybrid'
  );
  const [autoSaveLocal, setAutoSaveLocal] = useState<boolean>(
    () => localStorage.getItem('mx13_autosave_local') !== 'false'
  );
  const [losslessWavExport, setLosslessWavExport] = useState<boolean>(
    () => localStorage.getItem('mx13_lossless_wav') !== 'false'
  );

  // Optional Cross-Studio Integrations (strictly DISABLED by default)
  const [crossStudio, setCrossStudio] = useState<{
    animationScoring: boolean;
    comicSoundtracks: boolean;
    gameAudio: boolean;
    authorizedCharRefs: boolean;
  }>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('mx13_cross_studio') || '{}');
      return {
        animationScoring: Boolean(saved.animationScoring),
        comicSoundtracks: Boolean(saved.comicSoundtracks),
        gameAudio: Boolean(saved.gameAudio),
        authorizedCharRefs: Boolean(saved.authorizedCharRefs),
      };
    } catch {
      return { animationScoring: false, comicSoundtracks: false, gameAudio: false, authorizedCharRefs: false };
    }
  });

  const toggleCrossStudio = (key: 'animationScoring' | 'comicSoundtracks' | 'gameAudio' | 'authorizedCharRefs') => {
    setCrossStudio((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      localStorage.setItem('mx13_cross_studio', JSON.stringify(next));
      return next;
    });
  };

  const loadPricing = useCallback(async () => {
    try {
      const res = await apiRequest<PricingResponse>('/api/v1/business/pricing');
      setPricing(res);
    } catch {
      setPricing(null);
    }
  }, []);

  useEffect(() => {
    void loadPricing();
  }, [loadPricing]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      notify('Enter email and password.', 'warning');
      return;
    }
    setAuthSubmitting(true);
    try {
      if (authTab === 'login') {
        const res = await apiRequest<{ access_token: string; user: { display_name: string } }>('/api/v1/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            email: email.trim(),
            password,
            totp_code: totpLoginCode.trim() || undefined,
          }),
        });
        setAuthToken(res.access_token);
        notify(`Signed in as ${res.user.display_name}`, 'success');
      } else {
        const res = await apiRequest<{ access_token: string; user: { display_name: string } }>('/api/v1/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            email: email.trim(),
            password,
            display_name: displayName.trim() || email.split('@')[0],
            role: 'creator',
          }),
        });
        setAuthToken(res.access_token);
        notify(`Created studio account for ${res.user.display_name}`, 'success');
      }
      setPassword('');
      setTotpLoginCode('');
      await Promise.all([refreshAll(), loadPricing()]);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Authentication failed', 'error');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleMfaSetup = async () => {
    setMfaWorking(true);
    try {
      const res = await apiRequest<{ secret: string; otpauth_uri: string }>('/api/v1/auth/mfa/setup', {
        method: 'POST',
      });
      setMfaSecret(res.secret);
      setMfaUri(res.otpauth_uri);
      notify('Generated TOTP secret — add to your authenticator app and verify below', 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not initiate MFA setup', 'error');
    } finally {
      setMfaWorking(false);
    }
  };

  const handleMfaEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaVerifyCode.trim()) return;
    setMfaWorking(true);
    try {
      await apiRequest('/api/v1/auth/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: mfaVerifyCode.trim() }),
      });
      setMfaVerifyCode('');
      notify('TOTP Multi-Factor Authentication is now ENABLED', 'success');
      await refreshAll();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Invalid TOTP verification code', 'error');
    } finally {
      setMfaWorking(false);
    }
  };

  const handleSubscribe = async (planId: string) => {
    setSubscribingId(planId);
    try {
      const res = await apiRequest<{ notice: string }>('/api/v1/business/pricing/subscribe', {
        method: 'POST',
        body: JSON.stringify({ plan_id: planId }),
      });
      notify(res.notice, 'success');
      await Promise.all([refreshAll(), loadPricing()]);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not switch plan', 'error');
    } finally {
      setSubscribingId(null);
    }
  };

  const handleBuyPack = async (packId: string) => {
    setBuyingPackId(packId);
    try {
      const res = await apiRequest<{ notice: string }>('/api/v1/business/pricing/buy-pack', {
        method: 'POST',
        body: JSON.stringify({ pack_id: packId }),
      });
      notify(res.notice, 'success');
      await Promise.all([refreshAll(), loadPricing()]);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not purchase credit pack', 'error');
    } finally {
      setBuyingPackId(null);
    }
  };

  const saveStoragePrefs = () => {
    localStorage.setItem('mx13_processing_pref', processingPref);
    localStorage.setItem('mx13_autosave_local', String(autoSaveLocal));
    localStorage.setItem('mx13_lossless_wav', String(losslessWavExport));
    notify('Saved local storage & hybrid processing preferences', 'success');
  };

  const userWithPlan = user as (UserProfile & { plan?: string }) | null;
  const activePlanId = pricing?.current_plan || user?.plan_id || userWithPlan?.plan || 'studio';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-cyan-400">
          <Settings className="h-4 w-4" />
          Workspace 26 · Settings, Security &amp; Pricing
        </div>
        <h1 className="font-display mt-1 text-2xl font-bold">Studio Preferences, Auth / MFA &amp; Transparent Pricing</h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Customize theme &amp; accessibility, protect your account with TOTP MFA, review keyboard shortcuts, and manage rollover plans with zero download caps.
        </p>
      </div>

      {/* Top Row: Appearance & Accessibility + Keyboard Shortcuts + Desktop Storage */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Theme & Accessibility */}
        <div className="mx-panel rounded-2xl p-5 space-y-4">
          <h2 className="font-display text-sm font-bold flex items-center gap-2">
            <Eye className="h-4 w-4 text-cyan-400" />
            Theme &amp; Accessibility
          </h2>

          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => setTheme('dark')}
              className={`rounded-xl p-3 border text-left text-xs cursor-pointer transition ${
                theme === 'dark' ? 'bg-cyan-500/15 border-cyan-400 text-cyan-200' : 'mx-elevated'
              }`}
            >
              <Moon className="h-4 w-4 text-purple-400 mb-1" />
              <div className="font-semibold">Midnight / Graphite</div>
              <div className="text-[10px] text-[var(--text-muted)]">Studio Dark Mode</div>
            </button>
            <button
              onClick={() => setTheme('light')}
              className={`rounded-xl p-3 border text-left text-xs cursor-pointer transition ${
                theme === 'light' ? 'bg-amber-500/15 border-amber-400 text-amber-300' : 'mx-elevated'
              }`}
            >
              <Sun className="h-4 w-4 text-amber-400 mb-1" />
              <div className="font-semibold">Light Studio</div>
              <div className="text-[10px] text-[var(--text-muted)]">Daylight Console</div>
            </button>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)] text-xs">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <div className="font-semibold">High Contrast Borders &amp; Text</div>
                <div className="text-[11px] text-[var(--text-muted)]">Boosts legibility for low vision</div>
              </div>
              <input
                type="checkbox"
                checked={highContrast}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setHighContrast(e.target.checked)}
                className="h-4 w-4 accent-cyan-400"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <div className="font-semibold">Reduced Motion</div>
                <div className="text-[11px] text-[var(--text-muted)]">Disables pulse &amp; transition animations</div>
              </div>
              <input
                type="checkbox"
                checked={reducedMotion}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReducedMotion(e.target.checked)}
                className="h-4 w-4 accent-cyan-400"
              />
            </label>
          </div>
        </div>

        {/* Keyboard Shortcuts Reference */}
        <div className="mx-panel rounded-2xl p-5 space-y-3">
          <h2 className="font-display text-sm font-bold flex items-center gap-2">
            <Keyboard className="h-4 w-4 text-amber-400" />
            Keyboard Shortcuts Reference
          </h2>
          <div className="space-y-2 text-xs">
            {[
              ['Space', 'Play / Pause active track'],
              ['Alt + 1..9', 'Jump to Workspaces 01–09'],
              ['Ctrl / Cmd + K', 'Toggle Shortcuts Overlay'],
              ['?', 'Open Quick Shortcuts Guide'],
              ['Drag & Drop', 'Route Audio / Image / Video files'],
            ].map(([keys, desc]) => (
              <div key={keys} className="flex items-center justify-between rounded-lg bg-[var(--bg-midnight)] px-3 py-2">
                <span className="text-[var(--text-secondary)]">{desc}</span>
                <kbd className="font-mono-tech rounded bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] text-cyan-400">
                  {keys}
                </kbd>
              </div>
            ))}
          </div>
        </div>

        {/* Desktop Local Storage & Hybrid Processing */}
        <div className="mx-panel rounded-2xl p-5 space-y-3">
          <h2 className="font-display text-sm font-bold flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-emerald-400" />
            Desktop Storage &amp; Hybrid Processing
          </h2>
          <div className="rounded-lg bg-[var(--bg-midnight)] p-2.5 text-[11px] font-mono-tech text-[var(--text-secondary)] break-all flex items-center justify-between gap-2">
            <span>Path: {hardware?.local_storage_path || 'backend/data/storage'}</span>
            {(window as unknown as { mx13Desktop?: { openDataFolder?: () => Promise<void> } }).mx13Desktop?.openDataFolder && (
              <button
                type="button"
                onClick={() => void (window as unknown as { mx13Desktop?: { openDataFolder?: () => Promise<void> } }).mx13Desktop?.openDataFolder?.()}
                className="mx-btn-ghost px-2 py-1 text-[10px] shrink-0"
              >
                Open Folder
              </button>
            )}
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Default Processing Mode</label>
            <select
              value={processingPref}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setProcessingPref(e.target.value)}
              className="mx-input w-full text-xs"
            >
              <option value="hybrid">Hybrid (Local GPU/CPU + Cloud Fallback)</option>
              <option value="local">Local-First Privacy Mode (Ollama / ComfyUI)</option>
              <option value="cloud">Cloud-First Performance</option>
            </select>
          </div>
          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span>Auto-archive WAV masters locally</span>
            <input
              type="checkbox"
              checked={autoSaveLocal}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAutoSaveLocal(e.target.checked)}
              className="accent-emerald-400"
            />
          </label>
          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span>Prefer 44.1kHz Lossless WAV exports</span>
            <input
              type="checkbox"
              checked={losslessWavExport}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLosslessWavExport(e.target.checked)}
              className="accent-emerald-400"
            />
          </label>

          <div className="border-t border-[var(--border-subtle)] pt-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--accent-gold)]">Optional Cross-Studio Bridges</span>
              <span className="font-mono-tech text-[10px] text-[var(--text-muted)]">Off by default</span>
            </div>
            {[
              ['animationScoring', 'MX13 Animation Studios (Cartoon Scoring)'],
              ['comicSoundtracks', 'MX13 Comic Studios (Soundtrack Export)'],
              ['gameAudio', 'MX13 Gaming Studios (Interactive Audio)'],
              ['authorizedCharRefs', 'Authorized Character Video References'],
            ].map(([key, label]) => (
              <label key={key} className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] cursor-pointer">
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={crossStudio[key as keyof typeof crossStudio]}
                  onChange={() => toggleCrossStudio(key as keyof typeof crossStudio)}
                  className="accent-cyan-400"
                />
              </label>
            ))}
          </div>
          <button onClick={saveStoragePrefs} className="mx-btn-ghost w-full text-xs">
            Save Storage Preferences
          </button>
        </div>
      </div>

      {/* Security & Authentication: Login/Register + TOTP MFA */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form onSubmit={handleAuthSubmit} className="lg:col-span-6 mx-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold flex items-center gap-2">
              <LogIn className="h-4 w-4 text-cyan-400" />
              Optional Cloud Account <span className="text-[10px] font-normal text-emerald-400">(Not required for local studio)</span>
            </h2>
            <div className="flex rounded-lg bg-[var(--bg-midnight)] p-0.5 border border-[var(--border-subtle)] text-xs">
              <button
                type="button"
                onClick={() => setAuthTab('login')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${authTab === 'login' ? 'bg-cyan-400 text-black font-bold' : 'text-[var(--text-secondary)]'}`}
              >
                Login
              </button>
              <button
                type="button"
                onClick={() => setAuthTab('register')}
                className={`px-2.5 py-1 rounded-md cursor-pointer ${authTab === 'register' ? 'bg-cyan-400 text-black font-bold' : 'text-[var(--text-secondary)]'}`}
              >
                Register
              </button>
            </div>
          </div>

          <div className="text-xs text-[var(--text-secondary)]">
            Active Session: <strong className="text-[var(--text-primary)]">{user?.display_name || 'Guest'}</strong> ({user?.email || 'Not signed in'}) · Role:{' '}
            <span className="font-mono-tech text-cyan-400 uppercase">{user?.role || 'creator'}</span>
          </div>

          {authTab === 'register' && (
            <input
              value={displayName}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDisplayName(e.target.value)}
              placeholder="Display Name"
              className="mx-input w-full text-xs"
            />
          )}
          <input
            type="email"
            value={email}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
            placeholder="Email address"
            className="mx-input w-full text-xs"
          />
          <input
            type="password"
            value={password}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPassword(e.target.value)}
            placeholder="Password (min 8 characters)"
            className="mx-input w-full text-xs"
          />
          {authTab === 'login' && (
            <input
              value={totpLoginCode}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTotpLoginCode(e.target.value)}
              placeholder="TOTP 6-digit code (if MFA enabled)"
              className="mx-input w-full text-xs font-mono-tech"
            />
          )}
          <button type="submit" disabled={authSubmitting} className="mx-btn-primary w-full inline-flex items-center justify-center gap-1.5 text-xs">
            {authTab === 'login' ? <LogIn className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
            {authSubmitting ? 'Processing...' : authTab === 'login' ? 'Sign In to Account' : 'Create Studio Account'}
          </button>
        </form>

        {/* TOTP Multifactor Authentication Setup & Enable */}
        <div className="lg:col-span-6 mx-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-amber-400" />
              TOTP Multi-Factor Authentication (MFA)
            </h2>
            <span
              className={`font-mono-tech text-[10px] rounded-full px-2.5 py-0.5 border font-bold ${
                user?.mfa_enabled
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
              }`}
            >
              {user?.mfa_enabled ? 'MFA ENABLED' : 'NOT ENABLED'}
            </span>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Protect logins, role changes, and database restores with RFC 6238 TOTP codes via Google Authenticator, 1Password, or Authy.
          </p>

          <button
            type="button"
            onClick={() => void handleMfaSetup()}
            disabled={mfaWorking}
            className="mx-btn-gold text-xs inline-flex items-center gap-1.5"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {mfaSecret ? 'Regenerate TOTP Secret' : 'Initialize TOTP MFA Setup'}
          </button>

          {mfaSecret && (
            <div className="mx-elevated rounded-xl p-3.5 space-y-2 text-xs">
              <div>
                <div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">Authenticator Secret Key</div>
                <div className="font-mono-tech text-sm font-bold text-cyan-300 tracking-wider select-all">{mfaSecret}</div>
              </div>
              <div>
                <div className="text-[10px] font-mono-tech uppercase text-[var(--text-muted)]">otpauth:// Provisioning URI</div>
                <div className="font-mono-tech text-[10px] text-[var(--text-secondary)] break-all select-all">{mfaUri}</div>
              </div>
              <form onSubmit={handleMfaEnable} className="flex gap-2 pt-1">
                <input
                  value={mfaVerifyCode}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setMfaVerifyCode(e.target.value)}
                  placeholder="Enter 6-digit TOTP code"
                  className="mx-input flex-1 text-xs font-mono-tech"
                />
                <button type="submit" disabled={mfaWorking} className="mx-btn-primary text-xs">
                  Verify &amp; Enable
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Pricing & Subscriptions + Never-Expire Credit Packs */}
      <div className="mx-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-amber-400" />
              Transparent Studio Pricing &amp; Never-Expire Credit Packs
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Zero download caps · 100% rollover credits · Bring-Your-Own API keys supported on every plan · Sandbox billing mode (no real card charged).
            </p>
          </div>
          <span className="font-mono-tech rounded-full bg-amber-500/15 border border-amber-400/40 px-3 py-1 text-xs font-bold text-amber-300">
            Balance: {pricing?.credit_balance ?? user?.credits_balance ?? 0} rollover credits
          </span>
        </div>

        {/* 4 Subscription Tiers */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
          {(pricing?.plans || []).map((pl) => {
            const isCurrent = activePlanId === pl.id;
            return (
              <div
                key={pl.id}
                className={`rounded-2xl p-5 border flex flex-col justify-between gap-4 ${
                  pl.popular
                    ? 'bg-cyan-500/10 border-cyan-400 mx-glow-cyan'
                    : 'mx-elevated'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-base font-bold">{pl.name}</span>
                    {isCurrent && (
                      <span className="font-mono-tech text-[10px] rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2 py-0.5 text-emerald-300">
                        CURRENT
                      </span>
                    )}
                  </div>
                  <div className="font-display text-2xl font-bold text-amber-400">
                    {pl.price_cad === null ? pl.price_display || 'Custom' : `CAD $${pl.price_cad}`}
                    {pl.price_cad !== null && (
                      <span className="text-xs font-normal text-[var(--text-muted)]"> / {pl.interval}</span>
                    )}
                  </div>
                  <div className="font-mono-tech text-[11px] text-cyan-300">
                    {pl.monthly_credits.toLocaleString()} rollover credits / mo
                  </div>
                  <ul className="space-y-1.5 pt-2 text-xs text-[var(--text-secondary)]">
                    {pl.features.map((f, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  onClick={() => void handleSubscribe(pl.id)}
                  disabled={subscribingId === pl.id || isCurrent}
                  className={isCurrent ? 'mx-btn-ghost w-full text-xs opacity-60' : 'mx-btn-primary w-full text-xs'}
                >
                  {isCurrent ? 'Active Plan' : subscribingId === pl.id ? 'Switching...' : `Switch to ${pl.name} (Sandbox)`}
                </button>
              </div>
            );
          })}
        </div>

        {/* Never-Expire Credit Packs */}
        <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
          <h3 className="font-display text-sm font-bold flex items-center gap-2">
            <Coins className="h-4 w-4 text-amber-400" />
            Never-Expire Credit Top-Up Packs (Zero Download Caps)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(pricing?.credit_packs || []).map((pk) => (
              <div key={pk.id} className="mx-elevated rounded-xl p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-sm">{pk.name}</div>
                  <div className="font-mono-tech text-xs text-cyan-300">{pk.credits.toLocaleString()} credits · Never expires</div>
                  <div className="font-mono-tech text-xs text-amber-400 font-bold mt-0.5">CAD ${pk.price_cad}</div>
                </div>
                <button
                  onClick={() => void handleBuyPack(pk.id)}
                  disabled={buyingPackId === pk.id}
                  className="mx-btn-gold text-xs shrink-0"
                >
                  {buyingPackId === pk.id ? 'Adding...' : 'Add Pack (Sandbox)'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
