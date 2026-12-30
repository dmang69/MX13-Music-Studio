import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDownToLine,
  CheckCircle2,
  DollarSign,
  Download,
  FileSpreadsheet,
  Lock,
  Percent,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useStudio } from '../context/StudioContext';
import { OriginBadge } from '../components/StudioPrimitives';

type CurrencyCode = 'CAD' | 'USD' | 'EUR' | 'GBP';

interface LedgerRow {
  id: string;
  idempotency_key: string;
  release_id?: string | null;
  track_id?: string | null;
  entry_type: string;
  source_dsp: string;
  territory: string;
  amount_cad: number;
  amount_display: number;
  currency: string;
  streams_count: number;
  description: string;
  data_origin: string;
  created_at?: string;
}

interface RoyaltiesResponse {
  currency: CurrencyCode;
  fx_rate: number;
  summary: {
    gross_cad: number;
    payouts_cad: number;
    available_cad: number;
    gross_display: number;
    payouts_display: number;
    available_display: number;
    total_streams: number;
    ledger_entries_count: number;
  };
  ledger: LedgerRow[];
  payout_requests: LedgerRow[];
  data_origin: string;
  disclosure: string;
}

interface ReleaseLite {
  id: string;
  title: string;
  upc?: string;
}

interface SplitItem {
  collaborator_name: string;
  collaborator_email: string;
  role: string;
  percentage: number;
  accepted: boolean;
}

const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  CAD: 'CA$',
  USD: 'US$',
  EUR: '€',
  GBP: '£',
};

const ORIGIN_STYLE: Record<string, string> = {
  LIVE_PARTNER: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300',
  IMPORTED: 'bg-cyan-500/15 border-cyan-400/40 text-cyan-300',
  ESTIMATED: 'bg-purple-500/15 border-purple-400/40 text-purple-300',
  SANDBOX_DEMO: 'bg-amber-500/15 border-amber-400/40 text-amber-300',
};

export const RoyaltiesAccounting: React.FC = () => {
  const { notify } = useStudio();
  const [currency, setCurrency] = useState<CurrencyCode>('CAD');
  const [data, setData] = useState<RoyaltiesResponse | null>(null);
  const [releases, setReleases] = useState<ReleaseLite[]>([]);
  const [selectedReleaseId, setSelectedReleaseId] = useState<string>('');
  const [splits, setSplits] = useState<SplitItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Append ledger form
  const [entryType, setEntryType] = useState<string>('streaming_royalty');
  const [sourceDsp, setSourceDsp] = useState<string>('Spotify Statement Import');
  const [territory, setTerritory] = useState<string>('CA');
  const [amountCad, setAmountCad] = useState<string>('45.00');
  const [streamsCount, setStreamsCount] = useState<string>('9800');
  const [entryOrigin, setEntryOrigin] = useState<string>('IMPORTED');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => `stmt-${Date.now()}`);
  const [description, setDescription] = useState<string>('Imported monthly statement batch');
  const [appending, setAppending] = useState<boolean>(false);

  // Payout request form
  const [payoutAmount, setPayoutAmount] = useState<string>('50.00');
  const [payoutDest, setPayoutDest] = useState<string>('Creator Bank Account (Sandbox EFT)');
  const [requestingPayout, setRequestingPayout] = useState<boolean>(false);

  // Splits saving
  const [savingSplits, setSavingSplits] = useState<boolean>(false);

  const loadRoyalties = useCallback(async (cur: CurrencyCode) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [royRes, relRes] = await Promise.all([
        apiRequest<RoyaltiesResponse>(`/api/v1/business/royalties?currency=${cur}`),
        apiRequest<{ releases: ReleaseLite[] }>('/api/v1/distribution/releases'),
      ]);
      setData(royRes);
      const relList = relRes.releases || [];
      setReleases(relList);
      if (relList.length > 0 && !selectedReleaseId) {
        setSelectedReleaseId(relList[0].id);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load royalties ledger');
    } finally {
      setLoading(false);
    }
  }, [selectedReleaseId]);

  useEffect(() => {
    void loadRoyalties(currency);
  }, [currency, loadRoyalties]);

  useEffect(() => {
    if (!selectedReleaseId) return;
    let active = true;
    apiRequest<{ splits: SplitItem[] }>(`/api/v1/business/splits/${selectedReleaseId}`)
      .then((res) => {
        if (active) {
          setSplits(
            res.splits?.length
              ? res.splits
              : [{ collaborator_name: 'Primary Rights Holder', collaborator_email: '', role: 'Master & Publishing', percentage: 100, accepted: true }]
          );
        }
      })
      .catch(() => {
        if (active) setSplits([]);
      });
    return () => {
      active = false;
    };
  }, [selectedReleaseId]);

  const splitsTotal = useMemo(
    () => Math.round(splits.reduce((acc, s) => acc + (Number(s.percentage) || 0), 0) * 100) / 100,
    [splits]
  );

  const sym = CURRENCY_SYMBOLS[currency];

  const handleAppendLedger = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(amountCad);
    if (!Number.isFinite(amt) || amt === 0) {
      notify('Enter a valid non-zero CAD amount.', 'warning');
      return;
    }
    setAppending(true);
    try {
      const res = await apiRequest<{ idempotent_replay: boolean }>('/api/v1/business/royalties/ledger', {
        method: 'POST',
        body: JSON.stringify({
          idempotency_key: idempotencyKey.trim() || `stmt-${Date.now()}`,
          release_id: selectedReleaseId || null,
          entry_type: entryType,
          source_dsp: sourceDsp.trim(),
          territory: territory.trim().toUpperCase() || 'CA',
          amount_cad: amt,
          streams_count: Number(streamsCount) || 0,
          description: description.trim(),
          data_origin: entryOrigin,
        }),
      });
      setIdempotencyKey(`stmt-${Date.now()}`);
      notify(
        res.idempotent_replay
          ? 'Idempotent replay detected — duplicate ledger mutation prevented'
          : 'Appended immutable entry to royalty ledger',
        res.idempotent_replay ? 'warning' : 'success'
      );
      await loadRoyalties(currency);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not append ledger entry', 'error');
    } finally {
      setAppending(false);
    }
  };

  const handlePayoutRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(payoutAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      notify('Enter a positive payout amount in CAD.', 'warning');
      return;
    }
    setRequestingPayout(true);
    try {
      const res = await apiRequest<{ notice: string }>('/api/v1/business/royalties/payout-request', {
        method: 'POST',
        body: JSON.stringify({
          amount_cad: amt,
          destination_label: payoutDest.trim() || 'Creator Bank Account (Sandbox)',
          idempotency_key: `payout-${Date.now()}`,
        }),
      });
      notify(res.notice || 'Payout request recorded in immutable ledger', 'success');
      await loadRoyalties(currency);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Payout request failed', 'error');
    } finally {
      setRequestingPayout(false);
    }
  };

  const handleSaveSplits = async () => {
    if (!selectedReleaseId) {
      notify('Select a release first.', 'warning');
      return;
    }
    if (Math.abs(splitsTotal - 100) > 0.01) {
      notify(`Splits must equal 100% (currently ${splitsTotal}%).`, 'error');
      return;
    }
    setSavingSplits(true);
    try {
      await apiRequest(`/api/v1/business/splits/${selectedReleaseId}`, {
        method: 'PUT',
        body: JSON.stringify({ splits }),
      });
      notify('Saved contractual 100% royalty splits', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to save splits', 'error');
    } finally {
      setSavingSplits(false);
    }
  };

  const exportStatement = (format: 'csv' | 'json') => {
    if (!data) return;
    let blob: Blob;
    let filename: string;
    if (format === 'json') {
      blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      filename = `mx13_royalty_statement_${currency}_${new Date().toISOString().slice(0, 10)}.json`;
    } else {
      const headers = ['id', 'created_at', 'idempotency_key', 'entry_type', 'source_dsp', 'territory', 'streams_count', 'amount_cad', `amount_${currency}`, 'data_origin', 'description'];
      const rows = data.ledger.map((r) =>
        [
          r.id,
          r.created_at || '',
          r.idempotency_key,
          r.entry_type,
          `"${(r.source_dsp || '').replace(/"/g, '""')}"`,
          r.territory,
          r.streams_count,
          r.amount_cad,
          r.amount_display,
          r.data_origin,
          `"${(r.description || '').replace(/"/g, '""')}"`,
        ].join(',')
      );
      blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
      filename = `mx13_royalty_statement_${currency}_${new Date().toISOString().slice(0, 10)}.csv`;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify(`Exported ${format.toUpperCase()} accounting statement`, 'success');
  };

  const originBadgeClass = ORIGIN_STYLE[data?.data_origin || 'SANDBOX_DEMO'] || ORIGIN_STYLE.SANDBOX_DEMO;

  return (
    <div className="space-y-6">
      {/* Header + Currency Switcher */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-emerald-400">
            <DollarSign className="h-4 w-4" />
            Workspace 17 · Royalties &amp; Accounting
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">Immutable Royalty Ledger &amp; Split Accounting</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Append-only idempotent accounting ledger, multi-currency FX preview, strict 100% contractual splits, and exportable statements.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-xl bg-[var(--bg-panel)] p-1 border border-[var(--border-subtle)]">
            {(['CAD', 'USD', 'EUR', 'GBP'] as CurrencyCode[]).map((cur) => (
              <button
                key={cur}
                onClick={() => setCurrency(cur)}
                className={`rounded-lg px-2.5 py-1 text-xs font-mono-tech font-bold cursor-pointer transition ${
                  currency === cur ? 'bg-cyan-400 text-black' : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {cur}
              </button>
            ))}
          </div>
          <button onClick={() => exportStatement('csv')} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs">
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> Export CSV
          </button>
          <button onClick={() => exportStatement('json')} className="mx-btn-gold inline-flex items-center gap-1.5 text-xs">
            <Download className="h-3.5 w-3.5" /> Export JSON
          </button>
        </div>
      </div>

      {/* Data Origin Honesty Banner */}
      <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0" />
          <span className="text-[var(--text-secondary)]">
            {data?.disclosure || 'Ledger entries are explicitly tagged by data_origin (LIVE_PARTNER, IMPORTED, ESTIMATED, or SANDBOX_DEMO).'}
          </span>
        </div>
        <OriginBadge origin={data?.data_origin || 'SANDBOX_DEMO'} prefix="DATA ORIGIN:" />
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-rose-400" /> {errorMsg}
        </div>
      )}

      {/* Balance Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="mx-panel rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Available Balance</span>
            <OriginBadge origin={data?.data_origin || 'SANDBOX_DEMO'} compact />
          </div>
          <div className="font-display text-2xl font-bold text-emerald-400 mt-1.5 tabular-nums">
            {sym}{(data?.summary.available_display ?? 0).toFixed(2)}
          </div>
          <div className="font-mono-tech text-[10px] text-[var(--text-muted)] mt-1">
            Base: CAD ${(data?.summary.available_cad ?? 0).toFixed(2)} · FX {data?.fx_rate ?? 1}
          </div>
        </div>

        <div className="mx-panel rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Pending / Queued Payouts</span>
            <span className="font-mono-tech text-[10px] text-amber-300">SANDBOX</span>
          </div>
          <div className="font-display text-2xl font-bold text-amber-400 mt-1.5">
            {sym}{(data?.summary.payouts_display ?? 0).toFixed(2)}
          </div>
          <div className="font-mono-tech text-[10px] text-[var(--text-muted)] mt-1">
            {data?.payout_requests.length ?? 0} payout request(s)
          </div>
        </div>

        <div className="mx-panel rounded-xl p-4">
          <div className="text-xs text-[var(--text-muted)]">Gross Recorded Royalties</div>
          <div className="font-display text-2xl font-bold text-cyan-400 mt-1.5">
            {sym}{(data?.summary.gross_display ?? 0).toFixed(2)}
          </div>
          <div className="font-mono-tech text-[10px] text-[var(--text-muted)] mt-1">
            {data?.summary.ledger_entries_count ?? 0} immutable ledger rows
          </div>
        </div>

        <div className="mx-panel rounded-xl p-4">
          <div className="text-xs text-[var(--text-muted)]">Accounted Streams</div>
          <div className="font-display text-2xl font-bold text-purple-400 mt-1.5">
            {(data?.summary.total_streams ?? 0).toLocaleString()}
          </div>
          <div className="font-mono-tech text-[10px] text-[var(--text-muted)] mt-1">
            100% creator retention model
          </div>
        </div>
      </div>

      {/* Middle Grid: Contractual Splits Editor + Payout Request */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Splits Editor */}
        <div className="lg:col-span-7 mx-panel rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-bold flex items-center gap-2">
                <Percent className="h-4 w-4 text-cyan-400" />
                Contractual Royalty Splits Editor
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">Server enforces strict 100% total before saving.</p>
            </div>
            <span
              className={`font-mono-tech rounded-full border px-3 py-1 text-xs font-bold ${
                Math.abs(splitsTotal - 100) <= 0.01
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                  : 'bg-rose-500/15 border-rose-400/40 text-rose-300'
              }`}
            >
              Total: {splitsTotal}%
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-semibold text-[var(--text-secondary)]">Release:</label>
            <select
              value={selectedReleaseId}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setSelectedReleaseId(e.target.value)}
              className="mx-input text-xs flex-1 min-w-[200px]"
            >
              {releases.length === 0 && <option value="">No releases available</option>}
              {releases.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title} {r.upc ? `(UPC ${r.upc})` : ''}
                </option>
              ))}
            </select>
            <button
              onClick={() =>
                setSplits((prev) => [
                  ...prev,
                  { collaborator_name: '', collaborator_email: '', role: 'Songwriter', percentage: Math.max(0, 100 - splitsTotal), accepted: false },
                ])
              }
              className="mx-btn-ghost text-xs inline-flex items-center gap-1"
            >
              <Plus className="h-3.5 w-3.5" /> Add Payee
            </button>
          </div>

          <div className="space-y-2">
            {splits.map((sp, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center mx-elevated rounded-xl p-2.5">
                <input
                  value={sp.collaborator_name}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, collaborator_name: e.target.value } : r)))
                  }
                  placeholder="Name"
                  className="mx-input sm:col-span-3 text-xs"
                />
                <input
                  value={sp.collaborator_email}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, collaborator_email: e.target.value } : r)))
                  }
                  placeholder="Email"
                  className="mx-input sm:col-span-3 text-xs"
                />
                <input
                  value={sp.role}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, role: e.target.value } : r)))
                  }
                  placeholder="Role"
                  className="mx-input sm:col-span-3 text-xs"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={sp.percentage}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setSplits((prev) => prev.map((r, i) => (i === idx ? { ...r, percentage: Number(e.target.value) } : r)))
                  }
                  className="mx-input sm:col-span-2 text-xs font-mono-tech"
                />
                <div className="sm:col-span-1 flex justify-end">
                  <button
                    onClick={() => setSplits((prev) => prev.filter((_, i) => i !== idx))}
                    disabled={splits.length <= 1}
                    className="mx-btn-ghost p-1.5 text-rose-400 disabled:opacity-30"
                    aria-label="Remove split"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <button
            onClick={() => void handleSaveSplits()}
            disabled={savingSplits || !selectedReleaseId || Math.abs(splitsTotal - 100) > 0.01}
            className="mx-btn-primary text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {savingSplits ? 'Saving...' : 'Save Contractual Splits (100%)'}
          </button>
        </div>

        {/* Payout Request Form */}
        <form onSubmit={handlePayoutRequest} className="lg:col-span-5 mx-panel rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <ArrowDownToLine className="h-4 w-4 text-amber-400" />
              Request Royalty Payout
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Appends a negative payout record to the immutable ledger. Live bank settlement requires a verified payout processor.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Payout Amount (CAD)</label>
            <input
              type="number"
              step="0.01"
              min="1"
              value={payoutAmount}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPayoutAmount(e.target.value)}
              className="mx-input w-full font-mono-tech"
            />
            <div className="mt-1 text-[11px] text-[var(--text-muted)]">
              Max available: CAD ${(data?.summary.available_cad ?? 0).toFixed(2)}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1">Destination Account Label</label>
            <input
              value={payoutDest}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setPayoutDest(e.target.value)}
              className="mx-input w-full text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={requestingPayout || (data?.summary.available_cad ?? 0) <= 0}
            className="mx-btn-gold w-full inline-flex items-center justify-center gap-1.5 text-xs disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {requestingPayout ? 'Recording Payout...' : 'Submit Payout Request (Sandbox Queued)'}
          </button>
        </form>
      </div>

      {/* Append Ledger Entry + Immutable Transaction Ledger Table */}
      <div className="mx-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold flex items-center gap-2">
            <Lock className="h-4 w-4 text-purple-400" />
            Immutable Transaction Ledger (Append-Only Audit Trail)
          </h2>
          <button onClick={() => void loadRoyalties(currency)} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        {/* Append Form */}
        <form onSubmit={handleAppendLedger} className="mx-elevated rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">Entry Type</label>
            <select
              value={entryType}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setEntryType(e.target.value)}
              className="mx-input w-full text-xs"
            >
              <option value="streaming_royalty">Streaming Royalty</option>
              <option value="sync_license">Sync License</option>
              <option value="marketplace_sale">Marketplace Sale</option>
              <option value="adjustment">Accounting Adjustment</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">Source DSP / Payer</label>
            <input
              value={sourceDsp}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSourceDsp(e.target.value)}
              className="mx-input w-full text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">Amount (CAD)</label>
            <input
              type="number"
              step="0.01"
              value={amountCad}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setAmountCad(e.target.value)}
              className="mx-input w-full text-xs font-mono-tech"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">Data Origin Tag</label>
            <select
              value={entryOrigin}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setEntryOrigin(e.target.value)}
              className="mx-input w-full text-xs font-mono-tech"
            >
              <option value="IMPORTED">IMPORTED</option>
              <option value="ESTIMATED">ESTIMATED</option>
              <option value="SANDBOX_DEMO">SANDBOX_DEMO</option>
              <option value="LIVE_PARTNER">LIVE_PARTNER</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">Idempotency Key</label>
            <input
              value={idempotencyKey}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setIdempotencyKey(e.target.value)}
              className="mx-input w-full text-xs font-mono-tech"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">Territory &amp; Streams</label>
            <div className="flex gap-2">
              <input
                value={territory}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTerritory(e.target.value)}
                className="mx-input w-16 text-xs font-mono-tech uppercase"
                placeholder="CA"
              />
              <input
                type="number"
                value={streamsCount}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setStreamsCount(e.target.value)}
                className="mx-input flex-1 text-xs font-mono-tech"
                placeholder="Streams"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-[var(--text-muted)] mb-1">Audit Note</label>
            <input
              value={description}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDescription(e.target.value)}
              className="mx-input w-full text-xs"
            />
          </div>
          <div className="flex items-end">
            <button type="submit" disabled={appending} className="mx-btn-primary w-full text-xs">
              {appending ? 'Appending...' : '+ Append Ledger Row'}
            </button>
          </div>
        </form>

        {/* Ledger Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)] font-mono-tech text-[10px] uppercase">
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3">Idempotency Key</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Source DSP</th>
                <th className="py-2.5 px-3">Origin</th>
                <th className="py-2.5 px-3 text-right">Streams</th>
                <th className="py-2.5 px-3 text-right">Amount ({currency})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(data?.ledger || []).map((row) => (
                <tr key={row.id} className="hover:bg-[var(--bg-elevated)]/60">
                  <td className="py-2.5 px-3 font-mono-tech text-[11px] text-[var(--text-secondary)]">
                    {row.created_at ? new Date(row.created_at).toLocaleString() : '—'}
                  </td>
                  <td className="py-2.5 px-3 font-mono-tech text-[11px] text-cyan-300">{row.idempotency_key}</td>
                  <td className="py-2.5 px-3 capitalize">{row.entry_type.replace('_', ' ')}</td>
                  <td className="py-2.5 px-3">
                    <div>{row.source_dsp}</div>
                    {row.description && <div className="text-[10px] text-[var(--text-muted)]">{row.description}</div>}
                  </td>
                  <td className="py-2.5 px-3">
                    <OriginBadge origin={row.data_origin} />
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-tech tabular-nums">{row.streams_count.toLocaleString()}</td>
                  <td className={`py-2.5 px-3 text-right font-mono-tech font-bold tabular-nums ${row.amount_display >= 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {row.amount_display >= 0 ? '+' : '-'}{sym}{Math.abs(row.amount_display).toFixed(2)}
                  </td>
                </tr>
              ))}
              {(data?.ledger || []).length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[var(--text-muted)]">
                    No ledger entries recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
