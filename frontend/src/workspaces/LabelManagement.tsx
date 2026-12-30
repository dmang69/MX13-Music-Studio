import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Palette,
  Plus,
  RefreshCw,
  Shield,
  Users,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useStudio } from '../context/StudioContext';

interface LabelApprovalItem {
  id: string;
  release_id?: string | null;
  artist_id?: string | null;
  title: string;
  stage: string;
  status: 'pending' | 'approved' | 'changes_requested' | 'rejected' | string;
  reviewer_notes: string;
  requested_by: string;
  decided_by?: string | null;
  created_at?: string;
}

interface LabelDashboardResponse {
  roster: Array<{ id: string; name: string; genre?: string; roster_status?: string; persona_title?: string }>;
  approvals: LabelApprovalItem[];
  summary: {
    roster_count: number;
    releases_count: number;
    pending_approvals: number;
    approved_count: number;
  };
}

interface RoyaltyOverview {
  data_origin: string;
  summary: {
    gross_cad: number;
    payouts_cad: number;
    available_cad: number;
    total_streams: number;
  };
}

const RBAC_ROLES = [
  { role: 'Independent Artist', scope: 'Own projects, masters, splits, EPK', activeCount: 6 },
  { role: 'Producer', scope: 'DAW, stems, beat packs, session mixes', activeCount: 3 },
  { role: 'Songwriter', scope: 'Lyrics Studio, publishing split sign-off', activeCount: 4 },
  { role: 'Engineer', scope: 'Recording, Mixing & Mastering QA', activeCount: 2 },
  { role: 'Manager', scope: 'Roster schedules, campaigns, analytics', activeCount: 2 },
  { role: 'Label Admin', scope: 'Multi-artist approvals, DDEX, accounting', activeCount: 1 },
  { role: 'Collaborator', scope: 'Project-scoped review & timestamp feedback', activeCount: 5 },
  { role: 'Platform Admin', scope: 'Global RBAC, pricing config, audit logs', activeCount: 1 },
];

export const LabelManagement: React.FC = () => {
  const { user, artists, notify } = useStudio();
  const [dashboard, setDashboard] = useState<LabelDashboardResponse | null>(null);
  const [royalties, setRoyalties] = useState<RoyaltyOverview | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Create approval modal/form state
  const [newTitle, setNewTitle] = useState<string>('');
  const [newStage, setNewStage] = useState<string>('A&R Master Sign-Off');
  const [newArtistId, setNewArtistId] = useState<string>('');
  const [newNotes, setNewNotes] = useState<string>('');
  const [creating, setCreating] = useState<boolean>(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);

  // Label Branding Settings (local studio preference persisted in localStorage)
  const [imprintName, setImprintName] = useState<string>(
    () => localStorage.getItem('mx13_label_imprint') || 'MX13 Entertainment'
  );
  const [catalogPrefix, setCatalogPrefix] = useState<string>(
    () => localStorage.getItem('mx13_label_prefix') || 'CA-MX1'
  );
  const [primaryAccent, setPrimaryAccent] = useState<string>(
    () => localStorage.getItem('mx13_label_color') || '#00E5FF'
  );
  const [pressEmail, setPressEmail] = useState<string>(
    () => localStorage.getItem('mx13_label_email') || 'label@mx13studios.com'
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [labelRes, royRes] = await Promise.all([
        apiRequest<LabelDashboardResponse>('/api/v1/business/label'),
        apiRequest<RoyaltyOverview>('/api/v1/business/royalties?currency=CAD'),
      ]);
      setDashboard(labelRes);
      setRoyalties(royRes);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load label dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      notify('Enter an approval title first.', 'warning');
      return;
    }
    setCreating(true);
    try {
      await apiRequest('/api/v1/business/label/approvals', {
        method: 'POST',
        body: JSON.stringify({
          title: newTitle.trim(),
          stage: newStage,
          artist_id: newArtistId || null,
          reviewer_notes: newNotes.trim(),
        }),
      });
      setNewTitle('');
      setNewNotes('');
      notify('Added item to Label Approval Queue', 'success');
      await loadData();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not create approval request', 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleDecision = async (approvalId: string, status: 'approved' | 'changes_requested' | 'rejected') => {
    setDecidingId(approvalId);
    try {
      await apiRequest(`/api/v1/business/label/approvals/${approvalId}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      notify(`Approval marked as ${status.replace('_', ' ')}`, 'success');
      await loadData();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to update approval status', 'error');
    } finally {
      setDecidingId(null);
    }
  };

  const saveLabelBranding = (e: React.FormEvent) => {
    e.preventDefault();
    localStorage.setItem('mx13_label_imprint', imprintName);
    localStorage.setItem('mx13_label_prefix', catalogPrefix);
    localStorage.setItem('mx13_label_color', primaryAccent);
    localStorage.setItem('mx13_label_email', pressEmail);
    notify('Saved label imprint branding preferences', 'success');
  };

  const dataOrigin = royalties?.data_origin || 'SANDBOX_DEMO';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-amber-400">
            <Building2 className="h-4 w-4" />
            Workspace 16 · Record Label Management
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">{imprintName} — Label Command</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Multi-artist roster P&amp;L overview, RBAC role matrix, A&amp;R approval queue, and imprint branding controls.
          </p>
        </div>
        <button onClick={() => void loadData()} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs self-start">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Label Data
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-rose-400" />
          {errorMsg}
        </div>
      )}

      {/* Multi-Artist Roster P&L Summary (with prominent data_origin badge) */}
      <div className="mx-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold">Multi-Artist Roster &amp; P&amp;L Summary</h2>
          <span className="font-mono-tech rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1 text-[11px] font-bold text-amber-300">
            DATA ORIGIN: {dataOrigin}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="mx-elevated rounded-xl p-4">
            <div className="text-xs text-[var(--text-muted)]">Signed Roster</div>
            <div className="font-display text-2xl font-bold mt-1">{dashboard?.summary.roster_count ?? artists.length}</div>
          </div>
          <div className="mx-elevated rounded-xl p-4">
            <div className="text-xs text-[var(--text-muted)]">Gross Royalties ({dataOrigin})</div>
            <div className="font-display text-2xl font-bold mt-1 text-emerald-400">
              CAD ${(royalties?.summary.gross_cad ?? 0).toFixed(2)}
            </div>
          </div>
          <div className="mx-elevated rounded-xl p-4">
            <div className="text-xs text-[var(--text-muted)]">Pending A&amp;R Approvals</div>
            <div className="font-display text-2xl font-bold mt-1 text-amber-400">
              {dashboard?.summary.pending_approvals ?? 0}
            </div>
          </div>
          <div className="mx-elevated rounded-xl p-4">
            <div className="text-xs text-[var(--text-muted)]">Net Available Balance</div>
            <div className="font-display text-2xl font-bold mt-1 text-cyan-400">
              CAD ${(royalties?.summary.available_cad ?? 0).toFixed(2)}
            </div>
          </div>
        </div>
        <p className="text-[11px] text-[var(--text-muted)]">
          Financial figures inherit ledger <code className="font-mono-tech text-amber-300">{dataOrigin}</code> origin. Connect a verified distribution partner feed to replace sandbox sample totals with live DSP statements.
        </p>
      </div>

      {/* Main Grid: Approval Queue + Team RBAC & Label Branding */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Project Approval Queue */}
        <div className="lg:col-span-7 mx-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-cyan-400" />
              Project &amp; Release Approval Queue
            </h2>
            <span className="font-mono-tech text-xs text-[var(--text-muted)]">
              {dashboard?.approvals.length ?? 0} item(s)
            </span>
          </div>

          <form onSubmit={handleCreateApproval} className="mx-elevated rounded-xl p-4 space-y-3">
            <div className="text-xs font-semibold text-cyan-300 flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" /> Submit New Sign-Off Request
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                value={newTitle}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewTitle(e.target.value)}
                placeholder="e.g. Critical Mass — Final Master QA"
                className="mx-input text-xs"
              />
              <select
                value={newStage}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setNewStage(e.target.value)}
                className="mx-input text-xs"
              >
                <option value="A&R Master Sign-Off">A&amp;R Master Sign-Off</option>
                <option value="Artwork & Metadata QA">Artwork &amp; Metadata QA</option>
                <option value="Legal & Split Sheet Clearance">Legal &amp; Split Sheet Clearance</option>
                <option value="Marketing & Budget Sign-Off">Marketing &amp; Budget Sign-Off</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={newArtistId}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setNewArtistId(e.target.value)}
                className="mx-input text-xs"
              >
                <option value="">All / General Label</option>
                {artists.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <input
                value={newNotes}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNewNotes(e.target.value)}
                placeholder="Reviewer notes or checklist instructions..."
                className="mx-input text-xs"
              />
            </div>
            <button type="submit" disabled={creating} className="mx-btn-primary text-xs">
              {creating ? 'Submitting...' : 'Queue for Label Approval'}
            </button>
          </form>

          {/* Approval List */}
          <div className="space-y-2.5">
            {(dashboard?.approvals || []).length === 0 ? (
              <div className="mx-elevated rounded-xl p-6 text-center text-xs text-[var(--text-muted)]">
                No pending or decided approvals in queue.
              </div>
            ) : (
              (dashboard?.approvals || []).map((ap) => (
                <div key={ap.id} className="mx-elevated rounded-xl p-4 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm">{ap.title}</div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        Stage: <span className="text-cyan-300">{ap.stage}</span> · Requested by {ap.requested_by}
                        {ap.decided_by ? ` · Decided by ${ap.decided_by}` : ''}
                      </div>
                    </div>
                    <span
                      className={`font-mono-tech rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase border ${
                        ap.status === 'approved'
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                          : ap.status === 'rejected'
                            ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                            : ap.status === 'changes_requested'
                              ? 'bg-purple-500/15 border-purple-400/40 text-purple-300'
                              : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                      }`}
                    >
                      {ap.status}
                    </span>
                  </div>
                  {ap.reviewer_notes && (
                    <p className="text-xs text-[var(--text-secondary)] bg-[var(--bg-midnight)] rounded-lg p-2.5">
                      {ap.reviewer_notes}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      onClick={() => void handleDecision(ap.id, 'approved')}
                      disabled={decidingId === ap.id}
                      className="rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-3 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30 cursor-pointer inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                    </button>
                    <button
                      onClick={() => void handleDecision(ap.id, 'changes_requested')}
                      disabled={decidingId === ap.id}
                      className="rounded-lg bg-amber-500/20 border border-amber-400/40 px-3 py-1 text-xs font-semibold text-amber-300 hover:bg-amber-500/30 cursor-pointer inline-flex items-center gap-1"
                    >
                      <Clock className="h-3.5 w-3.5" /> Request Changes
                    </button>
                    <button
                      onClick={() => void handleDecision(ap.id, 'rejected')}
                      disabled={decidingId === ap.id}
                      className="rounded-lg bg-rose-500/20 border border-rose-400/40 px-3 py-1 text-xs font-semibold text-rose-300 hover:bg-rose-500/30 cursor-pointer inline-flex items-center gap-1"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Column: Team & RBAC Roles + Label Branding */}
        <div className="lg:col-span-5 space-y-5">
          {/* Team Members & 8 RBAC Roles */}
          <div className="mx-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold flex items-center gap-2">
                <Shield className="h-4 w-4 text-purple-400" />
                Team Members &amp; RBAC Roles (8)
              </h2>
              <span className="font-mono-tech text-[10px] text-cyan-400">
                Active: {user?.role?.toUpperCase() || 'STUDIO'}
              </span>
            </div>
            <div className="space-y-2">
              {RBAC_ROLES.map((r) => (
                <div key={r.role} className="mx-elevated rounded-xl p-2.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold">{r.role}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{r.scope}</div>
                  </div>
                  <span className="font-mono-tech shrink-0 rounded-full bg-[var(--bg-midnight)] px-2 py-0.5 text-[10px] text-cyan-300 flex items-center gap-1">
                    <Users className="h-3 w-3" /> {r.activeCount}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Label Branding Settings */}
          <form onSubmit={saveLabelBranding} className="mx-panel rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-sm font-bold flex items-center gap-2">
              <Palette className="h-4 w-4 text-amber-400" />
              Label Branding &amp; Imprint Settings
            </h2>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Imprint Display Name</label>
              <input
                value={imprintName}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setImprintName(e.target.value)}
                className="mx-input w-full text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">ISRC Registrant Prefix</label>
                <input
                  value={catalogPrefix}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCatalogPrefix(e.target.value)}
                  className="mx-input w-full text-xs font-mono-tech"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-secondary)] mb-1">Brand Accent Hex</label>
                <input
                  type="color"
                  value={primaryAccent}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPrimaryAccent(e.target.value)}
                  className="mx-input w-full h-9 p-1 cursor-pointer"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">Label Press &amp; Sync Email</label>
              <input
                type="email"
                value={pressEmail}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPressEmail(e.target.value)}
                className="mx-input w-full text-xs"
              />
            </div>
            <button type="submit" className="mx-btn-gold w-full text-xs">
              Save Label Branding
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
