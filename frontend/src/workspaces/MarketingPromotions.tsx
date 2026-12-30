import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Award,
  BarChart3,
  CheckCircle2,
  Copy,
  Globe,
  Link2,
  Mail,
  Megaphone,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useStudio } from '../context/StudioContext';

interface CampaignItem {
  id: string;
  release_id?: string | null;
  artist_id?: string | null;
  name: string;
  channels: string[];
  budget_cad: number;
  copy_assets: Record<string, string>;
  status: string;
  user_approved: boolean;
  created_at?: string;
}

interface SmartLinkItem {
  id: string;
  release_id?: string | null;
  slug: string;
  url: string;
  title: string;
  destinations: Record<string, string>;
  clicks_demo: number;
  data_origin: string;
  created_at?: string;
}

interface AnalyticsResponse {
  data_origin: string;
  disclosure: string;
  summary: {
    total_streams: number;
    monthly_listeners_demo: number;
    saves_rate_pct: number;
    gross_royalties_cad: number;
    active_tracks: number;
    active_releases: number;
  };
  series: Array<{ date: string; streams: number; saves: number; revenue_cad: number }>;
  store_breakdown: Array<{ store: string; share_pct: number; streams: number }>;
  territories: Array<{ country: string; label: string; share_pct: number }>;
  ai_insights: string[];
}

const CHANNEL_CHOICES = ['TikTok', 'Instagram Reels', 'YouTube Shorts', 'Spotify Canvas', 'Email Newsletter', 'Press EPK'];

export const MarketingPromotions: React.FC = () => {
  const { artists, tracks, notify } = useStudio();
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [smartLinks, setSmartLinks] = useState<SmartLinkItem[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Campaign planner state
  const [campName, setCampName] = useState<string>('');
  const [campArtistId, setCampArtistId] = useState<string>('');
  const [campBudget, setCampBudget] = useState<string>('250');
  const [campChannels, setCampChannels] = useState<string[]>(['TikTok', 'Instagram Reels', 'YouTube Shorts']);
  const [socialCaption, setSocialCaption] = useState<string>('');
  const [hashtags, setHashtags] = useState<string>('#MX13Studios #NewMusic #IndieRelease #DarkSynth');
  const [emailDraft, setEmailDraft] = useState<string>('');
  const [countdownDate, setCountdownDate] = useState<string>('2026-07-15');
  const [creatingCamp, setCreatingCamp] = useState<boolean>(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);

  // Smart Link builder state
  const [linkTitle, setLinkTitle] = useState<string>('');
  const [linkSlug, setLinkSlug] = useState<string>('');
  const [spotifyUrl, setSpotifyUrl] = useState<string>('https://open.spotify.com/');
  const [appleUrl, setAppleUrl] = useState<string>('https://music.apple.com/');
  const [youtubeUrl, setYoutubeUrl] = useState<string>('https://youtube.com/@mx13studios');
  const [creatingLink, setCreatingLink] = useState<boolean>(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [cRes, lRes, aRes] = await Promise.all([
        apiRequest<{ campaigns: CampaignItem[] }>('/api/v1/business/campaigns'),
        apiRequest<{ smart_links: SmartLinkItem[] }>('/api/v1/business/smart-links'),
        apiRequest<AnalyticsResponse>('/api/v1/business/analytics'),
      ]);
      setCampaigns(cRes.campaigns || []);
      setSmartLinks(lRes.smart_links || []);
      setAnalytics(aRes);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load marketing & analytics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const generateDraftCopy = () => {
    const artist = artists.find((a) => a.id === campArtistId) || artists[0];
    const track = tracks[0];
    const aName = artist?.name || 'MX13 Studio Artist';
    const tName = track?.title || 'our new single';
    const genreTag = (track?.genre || 'Electronic').replace(/[^a-zA-Z0-9]/g, '');
    setCampName((prev) => prev || `${tName} — Launch Wave`);
    setSocialCaption(
      `Drop alert: "${tName}" by ${aName} lands ${countdownDate}. Built end-to-end inside MX13 Music Studios — pre-save via our Smart Link and turn the volume up.`
    );
    setHashtags(`#MX13MusicStudios #${genreTag} #NewMusicFriday #PreSave #IndependentArtist`);
    setEmailDraft(
      `Subject: Early Access — "${tName}" by ${aName} arrives ${countdownDate}\n\nHey insiders,\n\n"${tName}" officially drops on ${countdownDate}. Pre-save now to get the master stream, behind-the-scenes studio notes, and exclusive video premiere access.\n\n— ${aName} / MX13 Entertainment`
    );
    notify('Generated social caption, hashtags, and email countdown draft', 'success');
  };

  const toggleChannel = (ch: string) => {
    setCampChannels((prev) => (prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]));
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campName.trim()) {
      notify('Enter a campaign name.', 'warning');
      return;
    }
    setCreatingCamp(true);
    try {
      await apiRequest('/api/v1/business/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          artist_id: campArtistId || null,
          name: campName.trim(),
          channels: campChannels,
          budget_cad: Number(campBudget) || 0,
          copy_assets: {
            social_caption: socialCaption,
            hashtags,
            email_draft: emailDraft,
            countdown_date: countdownDate,
          },
        }),
      });
      setCampName('');
      notify('Created draft campaign (requires explicit User Approval Gate before scheduling)', 'success');
      await loadAll();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to create campaign', 'error');
    } finally {
      setCreatingCamp(false);
    }
  };

  const handleApproveCampaign = async (id: string) => {
    setApprovingId(id);
    try {
      const res = await apiRequest<{ notice: string }>(`/api/v1/business/campaigns/${id}/approve`, {
        method: 'POST',
      });
      notify(res.notice || 'Campaign approved in sandbox mode', 'success');
      await loadAll();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Approval failed', 'error');
    } finally {
      setApprovingId(null);
    }
  };

  const handleCreateSmartLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkTitle.trim()) {
      notify('Enter a Smart Link title.', 'warning');
      return;
    }
    setCreatingLink(true);
    try {
      await apiRequest('/api/v1/business/smart-links', {
        method: 'POST',
        body: JSON.stringify({
          title: linkTitle.trim(),
          slug: linkSlug.trim() || null,
          destinations: {
            spotify: spotifyUrl.trim(),
            apple_music: appleUrl.trim(),
            youtube: youtubeUrl.trim(),
          },
        }),
      });
      setLinkTitle('');
      setLinkSlug('');
      notify('Smart Link & Pre-Save page created', 'success');
      await loadAll();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to create smart link', 'error');
    } finally {
      setCreatingLink(false);
    }
  };

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text);
    notify(`Copied ${label}`, 'info');
  };

  const maxStreams = Math.max(1, ...(analytics?.series.map((s) => s.streams) || [1]));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-purple-400">
            <Award className="h-4 w-4" />
            Workspace 19 · Marketing, Promotions &amp; Analytics
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">Release Campaigns, Smart Links &amp; Streaming Analytics</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Plan release waves with explicit approval gates, generate pre-save Smart Links, and monitor streaming performance with honest data-origin labels.
          </p>
        </div>
        <button onClick={() => void loadAll()} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs self-start">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-rose-400" /> {errorMsg}
        </div>
      )}

      {/* Streaming & Business Analytics Panel */}
      <div className="mx-panel rounded-2xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-cyan-400" />
              Streaming &amp; Business Analytics
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">{analytics?.disclosure}</p>
          </div>
          <span className="font-mono-tech rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1 text-[11px] font-bold text-amber-300">
            DATA ORIGIN: {analytics?.data_origin || 'SANDBOX_DEMO'}
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="mx-elevated rounded-xl p-3.5">
            <div className="text-xs text-[var(--text-muted)]">Total Streams</div>
            <div className="font-display text-2xl font-bold text-cyan-400 mt-1">
              {(analytics?.summary.total_streams ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="mx-elevated rounded-xl p-3.5">
            <div className="text-xs text-[var(--text-muted)]">Monthly Listeners</div>
            <div className="font-display text-2xl font-bold text-purple-400 mt-1">
              {(analytics?.summary.monthly_listeners_demo ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="mx-elevated rounded-xl p-3.5">
            <div className="text-xs text-[var(--text-muted)]">Save Rate</div>
            <div className="font-display text-2xl font-bold text-emerald-400 mt-1">
              {(analytics?.summary.saves_rate_pct ?? 0).toFixed(1)}%
            </div>
          </div>
          <div className="mx-elevated rounded-xl p-3.5">
            <div className="text-xs text-[var(--text-muted)]">Est. Campaign ROI / Gross</div>
            <div className="font-display text-2xl font-bold text-amber-400 mt-1">
              CAD ${(analytics?.summary.gross_royalties_cad ?? 0).toFixed(2)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Stream Velocity Bar Chart */}
          <div className="lg:col-span-5 mx-elevated rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5 text-cyan-400" /> Weekly Stream Velocity ({analytics?.data_origin || 'SANDBOX_DEMO'})
            </div>
            <div className="flex items-end gap-2 h-36 pt-2">
              {(analytics?.series || []).map((pt) => {
                const pct = Math.max(10, Math.round((pt.streams / maxStreams) * 100));
                return (
                  <div key={pt.date} className="flex-1 flex flex-col items-center gap-1">
                    <div className="font-mono-tech text-[10px] text-cyan-300">{(pt.streams / 1000).toFixed(1)}k</div>
                    <div className="w-full rounded-t-lg bg-gradient-to-t from-cyan-500/80 to-purple-500/80" style={{ height: `${pct}%` }} />
                    <div className="font-mono-tech text-[9px] text-[var(--text-muted)]">{pt.date.slice(5)}</div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Store Breakdown */}
          <div className="lg:col-span-4 mx-elevated rounded-xl p-4 space-y-2.5">
            <div className="text-xs font-semibold">Store Breakdown</div>
            {(analytics?.store_breakdown || []).map((st) => (
              <div key={st.store} className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="truncate">{st.store}</span>
                  <span className="font-mono-tech text-cyan-300">{st.share_pct}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-midnight)] overflow-hidden">
                  <div className="h-full bg-cyan-400" style={{ width: `${st.share_pct}%` }} />
                </div>
              </div>
            ))}
          </div>

          {/* Territories + AI Insights */}
          <div className="lg:col-span-3 mx-elevated rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-amber-400" /> Top Territories
            </div>
            <div className="space-y-1.5 text-xs">
              {(analytics?.territories || []).map((t) => (
                <div key={t.country} className="flex justify-between">
                  <span className="text-[var(--text-secondary)]">{t.label} ({t.country})</span>
                  <span className="font-mono-tech font-semibold">{t.share_pct}%</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {(analytics?.ai_insights || []).length > 0 && (
          <div className="rounded-xl bg-purple-500/10 border border-purple-400/35 p-3.5 space-y-1 text-xs">
            <div className="font-bold text-purple-300 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5" /> AI Studio Insights ({analytics?.data_origin || 'SANDBOX_DEMO'})
            </div>
            {analytics?.ai_insights.map((ins, i) => (
              <div key={i} className="text-[var(--text-secondary)]">• {ins}</div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Grid: Campaign Planner + Smart Links */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Campaign Planner & User Approval Gate */}
        <div className="lg:col-span-7 space-y-5">
          <form onSubmit={handleCreateCampaign} className="mx-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-amber-400" />
                AI Release Campaign Planner
              </h2>
              <button
                type="button"
                onClick={generateDraftCopy}
                className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs text-cyan-300"
              >
                <Sparkles className="h-3.5 w-3.5" /> Auto-Draft Copy &amp; Email
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                value={campName}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCampName(e.target.value)}
                placeholder="Campaign Name *"
                className="mx-input text-xs sm:col-span-2"
              />
              <input
                type="number"
                min={0}
                value={campBudget}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCampBudget(e.target.value)}
                placeholder="Budget (CAD)"
                className="mx-input text-xs font-mono-tech"
              />
              <select
                value={campArtistId}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setCampArtistId(e.target.value)}
                className="mx-input text-xs sm:col-span-2"
              >
                <option value="">Select Artist (Optional)</option>
                {artists.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={countdownDate}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCountdownDate(e.target.value)}
                className="mx-input text-xs font-mono-tech"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CHANNEL_CHOICES.map((ch) => {
                const active = campChannels.includes(ch);
                return (
                  <button
                    type="button"
                    key={ch}
                    onClick={() => toggleChannel(ch)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold border cursor-pointer transition ${
                      active
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                        : 'mx-elevated text-[var(--text-secondary)]'
                    }`}
                  >
                    {ch}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1">Social Caption</label>
                <textarea
                  rows={3}
                  value={socialCaption}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setSocialCaption(e.target.value)}
                  placeholder="Write or auto-draft your TikTok / Reels / Shorts hook..."
                  className="mx-input w-full text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[var(--text-muted)] mb-1 flex items-center gap-1">
                  <Mail className="h-3 w-3" /> Email Countdown Draft
                </label>
                <textarea
                  rows={3}
                  value={emailDraft}
                  onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setEmailDraft(e.target.value)}
                  placeholder="Release countdown email copy for mailing list..."
                  className="mx-input w-full text-xs"
                />
              </div>
            </div>

            <input
              value={hashtags}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setHashtags(e.target.value)}
              placeholder="#hashtags"
              className="mx-input w-full text-xs font-mono-tech text-cyan-300"
            />

            <button type="submit" disabled={creatingCamp} className="mx-btn-primary text-xs">
              {creatingCamp ? 'Saving Draft...' : 'Save Campaign Draft (Approval Required to Schedule)'}
            </button>
          </form>

          {/* Campaigns List + Explicit Approval Gate */}
          <div className="mx-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold">Campaigns &amp; User Approval Gate ({campaigns.length})</h3>
            {campaigns.length === 0 ? (
              <div className="mx-elevated rounded-xl p-6 text-center text-xs text-[var(--text-muted)]">
                No campaigns created yet.
              </div>
            ) : (
              <div className="space-y-3">
                {campaigns.map((c) => (
                  <div key={c.id} className="mx-elevated rounded-xl p-4 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm">{c.name}</div>
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          Budget: CAD ${c.budget_cad.toFixed(2)} · Channels: {(c.channels || []).join(', ')}
                        </div>
                      </div>
                      <span
                        className={`font-mono-tech rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                          c.user_approved
                            ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                            : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                    {c.copy_assets?.headline && (
                      <div className="text-xs text-[var(--text-secondary)] italic">&ldquo;{c.copy_assets.headline}&rdquo;</div>
                    )}
                    {c.copy_assets?.social_caption && (
                      <div className="text-xs text-[var(--text-secondary)]">{c.copy_assets.social_caption}</div>
                    )}
                    {!c.user_approved ? (
                      <div className="rounded-lg border border-amber-400/35 bg-amber-500/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-[11px] text-amber-200">
                          <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0" />
                          Explicit human approval required before scheduling. No external ad spend will be charged.
                        </div>
                        <button
                          onClick={() => void handleApproveCampaign(c.id)}
                          disabled={approvingId === c.id}
                          className="mx-btn-gold shrink-0 text-xs inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {approvingId === c.id ? 'Approving...' : 'Approve & Stage (Sandbox)'}
                        </button>
                      </div>
                    ) : (
                      <div className="text-[11px] text-emerald-400 flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approved &amp; staged in sandbox mode (no live ad spend triggered)
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Smart Links & Pre-Save Page Builder */}
        <div className="lg:col-span-5 space-y-5">
          <form onSubmit={handleCreateSmartLink} className="mx-panel rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <Link2 className="h-4 w-4 text-cyan-400" />
              Smart Links &amp; Pre-Save Builder
            </h2>
            <input
              value={linkTitle}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLinkTitle(e.target.value)}
              placeholder="Release / Pre-Save Page Title *"
              className="mx-input w-full text-xs"
            />
            <div className="flex items-center gap-1">
              <span className="font-mono-tech text-xs text-[var(--text-muted)]">https://mx13.link/</span>
              <input
                value={linkSlug}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setLinkSlug(e.target.value)}
                placeholder="auto-slug"
                className="mx-input flex-1 text-xs font-mono-tech"
              />
            </div>
            <input
              value={spotifyUrl}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSpotifyUrl(e.target.value)}
              placeholder="Spotify Pre-Save / Track URL"
              className="mx-input w-full text-xs"
            />
            <input
              value={appleUrl}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAppleUrl(e.target.value)}
              placeholder="Apple Music URL"
              className="mx-input w-full text-xs"
            />
            <input
              value={youtubeUrl}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setYoutubeUrl(e.target.value)}
              placeholder="YouTube Music / Video URL"
              className="mx-input w-full text-xs"
            />
            <button type="submit" disabled={creatingLink} className="mx-btn-primary w-full inline-flex items-center justify-center gap-1.5 text-xs">
              <Plus className="h-3.5 w-3.5" />
              {creatingLink ? 'Creating...' : 'Create Smart Link'}
            </button>
          </form>

          <div className="mx-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold">Active Smart Links ({smartLinks.length})</h3>
            {smartLinks.length === 0 ? (
              <div className="mx-elevated rounded-xl p-6 text-center text-xs text-[var(--text-muted)]">
                No Smart Links created yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {smartLinks.map((sl) => (
                  <div key={sl.id} className="mx-elevated rounded-xl p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-xs truncate">{sl.title}</div>
                        <div className="font-mono-tech text-[11px] text-cyan-400 truncate">{sl.url}</div>
                      </div>
                      <button
                        onClick={() => copyText(sl.url, 'Smart Link URL')}
                        className="mx-btn-ghost p-1.5 shrink-0"
                        aria-label="Copy Smart Link"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono-tech text-[var(--text-muted)]">
                      <span>Clicks: {sl.clicks_demo.toLocaleString()}</span>
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">{sl.data_origin}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
