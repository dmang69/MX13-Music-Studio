import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Database,
  DollarSign,
  HardDriveDownload,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useStudio } from '../context/StudioContext';

interface AdminOverview {
  stats: {
    users_count: number;
    artists_count: number;
    projects_count: number;
    tracks_count: number;
    releases_count: number;
    jobs_count: number;
    providers_configured: number;
    backups_count: number;
  };
  db_backend: string;
  requested_by: string;
}

interface AdminUserItem {
  id: string;
  email: string;
  display_name: string;
  role: string;
  workspace_mode: string;
  plan: string;
  credits_balance: number;
  mfa_enabled: boolean;
  is_active: boolean;
}

interface AuditLogRow {
  id: string;
  user_id?: string | null;
  action: string;
  resource_type: string;
  resource_id?: string | null;
  status: string;
  ip_address?: string | null;
  created_at?: string;
}

interface PlanConfig {
  id: string;
  name: string;
  price_cad: number | null;
  monthly_credits: number;
  max_artists: number;
  interval: string;
  rollover_credits: boolean;
  features: string[];
}

interface CreditPackConfig {
  id: string;
  name: string;
  credits: number;
  price_cad: number;
  never_expires: boolean;
}

interface BackupItem {
  backup_id: string;
  created_at: string;
  size_bytes: number;
  sqlite_file?: string | null;
}

interface HealthResponse {
  status: string;
  app: string;
  version: string;
  db_backend: string;
  ffmpeg_available: boolean;
  processing_mode: string;
  timestamp: string;
}

export const AdminWorkspace: React.FC = () => {
  const { user, notify } = useStudio();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [backups, setBackups] = useState<BackupItem[]>([]);
  const [plans, setPlans] = useState<PlanConfig[]>([]);
  const [creditPacks, setCreditPacks] = useState<CreditPackConfig[]>([]);

  const [loading, setLoading] = useState<boolean>(true);
  const [forbiddenMsg, setForbiddenMsg] = useState<string | null>(null);
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [confirmTotp, setConfirmTotp] = useState<string>('');
  const [savingPricing, setSavingPricing] = useState<boolean>(false);
  const [backingUp, setBackingUp] = useState<boolean>(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const loadAdmin = useCallback(async () => {
    setLoading(true);
    setForbiddenMsg(null);
    try {
      const [ov, usr, aud, pr, hl, bkp] = await Promise.all([
        apiRequest<AdminOverview>('/api/v1/admin/overview'),
        apiRequest<{ users: AdminUserItem[] }>('/api/v1/admin/users'),
        apiRequest<{ logs: AuditLogRow[] }>('/api/v1/admin/audit-logs?limit=60'),
        apiRequest<{ plans: PlanConfig[]; credit_packs: CreditPackConfig[] }>('/api/v1/business/pricing'),
        apiRequest<HealthResponse>('/api/v1/health'),
        apiRequest<{ backups: BackupItem[] }>('/api/v1/admin/backups').catch(() => ({ backups: [] })),
      ]);
      setOverview(ov);
      setUsers(usr.users || []);
      setLogs(aud.logs || []);
      setPlans(pr.plans || []);
      setCreditPacks(pr.credit_packs || []);
      setHealth(hl);
      setBackups(bkp.backups || []);
    } catch (err: unknown) {
      setForbiddenMsg(err instanceof Error ? err.message : 'Admin privileges required');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAdmin();
  }, [loadAdmin]);

  const handleRoleChange = async (targetUser: AdminUserItem, nextRole: string) => {
    try {
      await apiRequest(`/api/v1/admin/users/${targetUser.id}/role`, {
        method: 'PUT',
        body: JSON.stringify({
          role: nextRole,
          confirm_password: confirmPassword || undefined,
          totp_code: confirmTotp || undefined,
        }),
      });
      notify(`Updated ${targetUser.email} role to ${nextRole.toUpperCase()}`, 'success');
      await loadAdmin();
    } catch (err: unknown) {
      notify(
        err instanceof Error
          ? err.message
          : 'Role update requires admin password or TOTP re-verification',
        'error'
      );
    }
  };

  const handleSavePricing = async () => {
    setSavingPricing(true);
    try {
      await apiRequest('/api/v1/admin/pricing', {
        method: 'PUT',
        body: JSON.stringify({
          plans,
          credit_packs: creditPacks,
        }),
      });
      notify('Live pricing & credit packs updated and audited', 'success');
      await loadAdmin();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to update pricing', 'error');
    } finally {
      setSavingPricing(false);
    }
  };

  const handleCreateBackup = async () => {
    setBackingUp(true);
    try {
      const res = await apiRequest<{ backup: BackupItem }>('/api/v1/admin/backup', { method: 'POST' });
      notify(`Created verified backup snapshot ${res.backup.backup_id}`, 'success');
      await loadAdmin();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Backup failed', 'error');
    } finally {
      setBackingUp(false);
    }
  };

  const handleRestoreBackup = async (backupId: string) => {
    setRestoringId(backupId);
    try {
      const res = await apiRequest<{ message: string }>('/api/v1/admin/restore', {
        method: 'POST',
        body: JSON.stringify({
          backup_id: backupId,
          confirm_password: confirmPassword || undefined,
          totp_code: confirmTotp || undefined,
        }),
      });
      notify(res.message || 'Backup verified and restored', 'success');
      await loadAdmin();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Restore failed — verify admin password/TOTP', 'error');
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-rose-400">
            <Shield className="h-4 w-4" />
            Workspace 25 · Platform Administration (RBAC Protected)
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">System Overview, RBAC, Live Pricing &amp; Security Audit</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Manage platform users and roles, edit live subscription &amp; credit packs, run database backups, and inspect immutable security audit logs.
          </p>
        </div>
        <button onClick={() => void loadAdmin()} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs self-start">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Diagnostics
        </button>
      </div>

      {forbiddenMsg ? (
        <div className="mx-panel rounded-2xl p-8 text-center space-y-3 border-rose-500/40">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-400" />
          <h2 className="font-display text-lg font-bold">Admin Access Required</h2>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            {forbiddenMsg}. Current account role: <code className="font-mono-tech text-amber-300">{user?.role || 'unknown'}</code>. Sign in with an admin account to access platform administration.
          </p>
        </div>
      ) : (
        <>
          {/* System Health & Overview Stats */}
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2.5">
            {[
              { label: 'Users', val: overview?.stats.users_count ?? 0, color: 'text-cyan-400' },
              { label: 'Artists', val: overview?.stats.artists_count ?? 0, color: 'text-purple-400' },
              { label: 'Projects', val: overview?.stats.projects_count ?? 0, color: 'text-emerald-400' },
              { label: 'Tracks', val: overview?.stats.tracks_count ?? 0, color: 'text-cyan-400' },
              { label: 'Releases', val: overview?.stats.releases_count ?? 0, color: 'text-amber-400' },
              { label: 'Jobs', val: overview?.stats.jobs_count ?? 0, color: 'text-purple-400' },
              { label: 'AI Keys', val: overview?.stats.providers_configured ?? 0, color: 'text-emerald-400' },
              { label: 'Backups', val: overview?.stats.backups_count ?? 0, color: 'text-amber-400' },
            ].map((stat) => (
              <div key={stat.label} className="mx-panel rounded-xl p-3.5">
                <div className="text-[11px] text-[var(--text-muted)]">{stat.label}</div>
                <div className={`font-display text-xl font-bold mt-1 ${stat.color}`}>{stat.val}</div>
              </div>
            ))}
          </div>

          {/* Health Strip + Sensitive Action Re-Auth Box */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 mx-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5">
                <Activity className="h-5 w-5 text-emerald-400" />
                <div>
                  <div className="font-bold text-emerald-300">
                    System Health: {(health?.status || 'ok').toUpperCase()} · v{health?.version || '1.0.0'}
                  </div>
                  <div className="font-mono-tech text-[11px] text-[var(--text-secondary)]">
                    DB: {health?.db_backend || overview?.db_backend} · FFmpeg: {health?.ffmpeg_available ? 'YES' : 'NO'} · Mode: {health?.processing_mode}
                  </div>
                </div>
              </div>
              <button
                onClick={() => void handleCreateBackup()}
                disabled={backingUp}
                className="mx-btn-gold inline-flex items-center gap-1.5 text-xs"
              >
                <HardDriveDownload className="h-3.5 w-3.5" />
                {backingUp ? 'Creating Backup...' : 'Create SQLite + JSON Backup'}
              </button>
            </div>

            <div className="lg:col-span-5 mx-panel rounded-2xl p-4 space-y-2">
              <div className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" /> Sensitive Admin Action Verification (Role / Restore)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setConfirmPassword(e.target.value)}
                  placeholder="Admin password"
                  className="mx-input text-xs"
                />
                <input
                  value={confirmTotp}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setConfirmTotp(e.target.value)}
                  placeholder="TOTP 6-digit (if MFA)"
                  className="mx-input text-xs font-mono-tech"
                />
              </div>
            </div>
          </div>

          {/* User & Role Manager */}
          <div className="mx-panel rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <Users className="h-4 w-4 text-cyan-400" />
              User &amp; Role Manager ({users.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-mono-tech text-[10px] uppercase">
                    <th className="py-2 px-3">User</th>
                    <th className="py-2 px-3">Plan / Credits</th>
                    <th className="py-2 px-3">MFA</th>
                    <th className="py-2 px-3">Role Assignment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold">{u.display_name}</div>
                        <div className="text-[11px] text-[var(--text-secondary)]">{u.email}</div>
                      </td>
                      <td className="py-2.5 px-3 font-mono-tech text-[11px]">
                        <span className="uppercase text-cyan-300">{u.plan}</span> · {u.credits_balance} cr
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-mono-tech text-[10px] rounded-full px-2 py-0.5 border ${
                            u.mfa_enabled
                              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                              : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                          }`}
                        >
                          {u.mfa_enabled ? 'MFA ON' : 'MFA OFF'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={u.role}
                          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => void handleRoleChange(u, e.target.value)}
                          className="mx-input text-xs py-1"
                        >
                          <option value="creator">creator</option>
                          <option value="studio">studio</option>
                          <option value="label">label</option>
                          <option value="admin">admin</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Live Configurable Pricing & Credit Pack Editor */}
          <div className="mx-panel rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold flex items-center gap-2">
                <DollarSign className="h-4 w-4 text-amber-400" />
                Live Subscription Plans &amp; Never-Expire Credit Pack Editor
              </h2>
              <button
                onClick={() => void handleSavePricing()}
                disabled={savingPricing}
                className="mx-btn-primary inline-flex items-center gap-1.5 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                {savingPricing ? 'Saving Pricing...' : 'Publish Live Pricing Config'}
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-cyan-300">Subscription Tiers (CAD)</div>
                {plans.map((pl, idx) => (
                  <div key={pl.id} className="mx-elevated rounded-xl p-3 grid grid-cols-3 gap-2 items-center text-xs">
                    <div className="font-semibold">{pl.name}</div>
                    <div>
                      <label className="block text-[10px] text-[var(--text-muted)]">Price CAD</label>
                      <input
                        type="number"
                        value={pl.price_cad ?? 0}
                        disabled={pl.price_cad === null}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          setPlans((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, price_cad: Number(e.target.value) } : item))
                          )
                        }
                        className="mx-input w-full text-xs font-mono-tech py-1"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[var(--text-muted)]">Monthly Credits</label>
                      <input
                        type="number"
                        value={pl.monthly_credits}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          setPlans((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, monthly_credits: Number(e.target.value) } : item
                            )
                          )
                        }
                        className="mx-input w-full text-xs font-mono-tech py-1"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-amber-300">Never-Expire Credit Packs (CAD)</div>
                {creditPacks.map((pk, idx) => (
                  <div key={pk.id} className="mx-elevated rounded-xl p-3 grid grid-cols-3 gap-2 items-center text-xs">
                    <div className="font-semibold">{pk.name}</div>
                    <div>
                      <label className="block text-[10px] text-[var(--text-muted)]">Credits</label>
                      <input
                        type="number"
                        value={pk.credits}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          setCreditPacks((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, credits: Number(e.target.value) } : item))
                          )
                        }
                        className="mx-input w-full text-xs font-mono-tech py-1"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[var(--text-muted)]">Price CAD</label>
                      <input
                        type="number"
                        value={pk.price_cad}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          setCreditPacks((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, price_cad: Number(e.target.value) } : item))
                          )
                        }
                        className="mx-input w-full text-xs font-mono-tech py-1"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Backups & Immutable Security Audit Log */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-4 mx-panel rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-sm font-bold flex items-center gap-2">
                <Database className="h-4 w-4 text-emerald-400" />
                Backups ({backups.length})
              </h2>
              {backups.length === 0 ? (
                <div className="mx-elevated rounded-xl p-5 text-center text-xs text-[var(--text-muted)]">
                  No snapshots yet. Click &ldquo;Create SQLite + JSON Backup&rdquo; above.
                </div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {backups.map((b) => (
                    <div key={b.backup_id} className="mx-elevated rounded-xl p-3 text-xs space-y-1.5">
                      <div className="font-mono-tech text-[11px] font-bold text-cyan-300 truncate">{b.backup_id}</div>
                      <div className="text-[10px] text-[var(--text-muted)]">
                        {Math.round(b.size_bytes / 1024)} KB · {b.sqlite_file ? 'SQLite + JSON' : 'JSON'}
                      </div>
                      <button
                        onClick={() => void handleRestoreBackup(b.backup_id)}
                        disabled={restoringId === b.backup_id}
                        className="mx-btn-ghost text-[11px] py-1 inline-flex items-center gap-1"
                      >
                        <RotateCcw className="h-3 w-3" />
                        {restoringId === b.backup_id ? 'Restoring...' : 'Verify & Restore'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-8 mx-panel rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-sm font-bold flex items-center gap-2">
                <AlertCircle className="h-4 w-4 text-purple-400" />
                Immutable Security Audit Log ({logs.length})
              </h2>
              <div className="overflow-x-auto max-h-72 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-mono-tech text-[10px] uppercase">
                      <th className="py-2 px-2.5">Timestamp</th>
                      <th className="py-2 px-2.5">Action</th>
                      <th className="py-2 px-2.5">Resource</th>
                      <th className="py-2 px-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {logs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2 px-2.5 font-mono-tech text-[10px] text-[var(--text-secondary)]">
                          {log.created_at ? new Date(log.created_at).toLocaleString() : '—'}
                        </td>
                        <td className="py-2 px-2.5 font-mono-tech text-[11px] text-cyan-300">{log.action}</td>
                        <td className="py-2 px-2.5 text-[11px]">
                          {log.resource_type} {log.resource_id ? `(${log.resource_id.slice(0, 8)})` : ''}
                        </td>
                        <td className="py-2 px-2.5">
                          <span
                            className={`font-mono-tech text-[10px] rounded px-1.5 py-0.5 ${
                              log.status === 'denied'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-emerald-500/15 text-emerald-300'
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
