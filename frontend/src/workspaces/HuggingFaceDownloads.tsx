import { useCallback, useEffect, useState } from 'react';
import { Download, XCircle } from 'lucide-react';
import { apiRequest } from '../api/client';

const endpoint = '/api/v1/ai/huggingface';
const terminal = new Set(['complete', 'failed', 'cancelled']);
const mib = (size: number) => (size / 1024 ** 2).toFixed(1) + ' MiB';

type Plan = { repo_id: string; revision: string; license: string; pipeline_tag: string;
  total_bytes: number; files: { name: string; bytes: number }[] };
type Job = { job_id: string; repo_id: string; revision: string; state: string;
  downloaded_bytes: number; total_bytes: number; current_file?: string; error?: string };
type Installed = { repo_id: string; revision: string; total_bytes: number; folder: string };
type Downloads = { enabled: boolean; jobs: Job[]; installed: Installed[] };

function parseRepo(raw: string) {
  const input = raw.trim();
  if (!input.includes('://')) return input;
  const url = new URL(input);
  if (url.origin !== 'https://huggingface.co') throw new Error('Use a huggingface.co model link.');
  return url.pathname.split('/').filter(Boolean).slice(0, 2).join('/');
}

export function HuggingFaceDownloads({ selectedRepo }: { selectedRepo?: string }) {
  const [repo, setRepo] = useState('');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [data, setData] = useState<Downloads | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = data?.jobs.find((job) => !terminal.has(job.state));
  const latest = data?.jobs[0];

  const refresh = useCallback(async () => {
    try {
      setData(await apiRequest<Downloads>(endpoint + '/verified-downloads'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download status unavailable.');
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void refresh(), 1800);
    return () => window.clearInterval(timer);
  }, [active?.job_id, refresh]);
  useEffect(() => {
    if (selectedRepo) { setRepo(selectedRepo); setPlan(null); }
  }, [selectedRepo]);

  async function review() {
    setError('');
    setPlan(null);
    setBusy(true);
    try {
      const id = parseRepo(repo);
      setPlan(await apiRequest<Plan>(endpoint + '/verified-download-plan?' + new URLSearchParams({ repo_id: id })));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Model review failed.');
    } finally { setBusy(false); }
  }

  async function download() {
    if (!plan) return;
    setError('');
    setBusy(true);
    try {
      const job = await apiRequest<Job>(endpoint + '/verified-downloads', {
        method: 'POST',
        body: JSON.stringify({ repo_id: plan.repo_id, revision: plan.revision }),
      });
      setData((prev) => prev ? { ...prev, jobs: [job, ...prev.jobs] } : prev);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start download.');
    } finally { setBusy(false); }
  }

  async function cancel(job: Job) {
    setError('');
    try {
      await apiRequest<Job>(endpoint + '/verified-downloads/' + job.job_id + '/cancel', { method: 'POST' });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not cancel the job.');
    }
  }

  const already = plan && data?.installed.some((item) =>
    item.repo_id.toLowerCase() === plan.repo_id.toLowerCase() && item.revision === plan.revision);

  return (
    <section className="mx-elevated rounded-xl p-4 space-y-3" aria-label="Hugging Face downloads">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold flex items-center gap-2"><Download size={15} /> Verified model download (whole model)</h3>
        <button type="button" className="mx-btn-ghost text-xs" onClick={() => { setError(''); void refresh(); }}>
          Refresh downloads
        </button>
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        Download public SafeTensors files to this PC. A download does not install an inference runtime or enable generation.
      </p>
      {data?.enabled === false && <p className="text-xs text-amber-300">Downloads are available only on the desktop.</p>}
      {data?.enabled && (
        <>
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void review(); }}>
            <input className="mx-input text-xs flex-1 min-w-[190px]" value={repo}
              aria-label="Hugging Face model ID or link" placeholder="owner/model or Hugging Face model link"
              onChange={(e) => { setRepo(e.target.value); setPlan(null); }} disabled={busy} />
            <button className="mx-btn-ghost text-xs" disabled={!repo.trim() || busy || Boolean(active)} type="submit">
              Review download
            </button>
          </form>
          {plan && (
            <div className="space-y-2 text-xs">
              <p><strong>{plan.repo_id}</strong> · {plan.license} · {mib(plan.total_bytes)} · {plan.files.length} files</p>
              <p className="break-all text-[var(--text-secondary)]">Pinned revision: {plan.revision}</p>
              <details><summary>Files that will be downloaded</summary>
                <ul className="list-disc pl-5">{plan.files.map((file) => <li key={file.name}>{file.name}</li>)}</ul>
              </details>
              <button type="button" className="mx-btn-primary text-xs"
                disabled={busy || Boolean(active) || Boolean(already)} onClick={() => void download()}>
                {already ? 'Already downloaded' : 'Download model'}
              </button>
            </div>
          )}
          {latest && (
            <div className="space-y-1 text-xs" role="status">
              <p>{latest.repo_id}: <strong>{latest.state}</strong>{latest.current_file ? ' · ' + latest.current_file : ''}</p>
              {latest.total_bytes > 0 && (
                <>
                  <progress aria-label="Model download progress" value={latest.downloaded_bytes} max={latest.total_bytes}
                    className="w-full max-w-sm" />
                  <p>{mib(latest.downloaded_bytes)} / {mib(latest.total_bytes)}</p>
                </>
              )}
              {latest.error && <p className="text-rose-300">{latest.error}</p>}
              {active && <button className="mx-btn-ghost text-xs inline-flex items-center gap-1"
                type="button" onClick={() => void cancel(active)}><XCircle size={13} /> Cancel download</button>}
            </div>
          )}
          {data.installed.map((item) => (
            <div className="text-xs" key={item.repo_id + item.revision}>
              <strong>{item.repo_id}</strong> · {mib(item.total_bytes)} · Files downloaded, runner not configured
              <div className="break-all text-[var(--text-secondary)]">{item.folder}</div>
            </div>
          ))}
        </>
      )}
      {error && <p className="text-xs text-rose-300" role="alert">{error}</p>}
    </section>
  );
}
