import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  MessageSquare,
  Percent,
  RefreshCw,
  Send,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import { useStudio } from '../context/StudioContext';

interface CollabItem {
  id: string;
  project_id?: string | null;
  collaborator_name: string;
  collaborator_email: string;
  role: string;
  permission: string;
  status: string;
  notes: string;
  created_at?: string;
}

interface TimestampNote {
  id: string;
  timecode: string;
  author: string;
  section: string;
  text: string;
  resolved: boolean;
}

interface SplitSignoff {
  id: string;
  name: string;
  role: string;
  percentage: number;
  signed: boolean;
}

const COLLAB_ROLES = [
  'Producer',
  'Songwriter',
  'Mixing Engineer',
  'Mastering Engineer',
  'Vocalist',
  'Music Video Director',
  'Manager',
];

export const CollaborationCentre: React.FC = () => {
  const { user, tracks, notify } = useStudio();
  const [collabs, setCollabs] = useState<CollabItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Invite form
  const [name, setName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [role, setRole] = useState<string>('Producer');
  const [permission, setPermission] = useState<string>('comment');
  const [notes, setNotes] = useState<string>('');
  const [inviting, setInviting] = useState<boolean>(false);

  // Timestamped mix/lyric feedback comments
  const [comments, setComments] = useState<TimestampNote[]>([
    {
      id: 'c1',
      timecode: '00:42',
      author: 'Elena Voss (Mastering)',
      section: 'Chorus 1',
      text: 'Tighten sub-bass below 45 Hz by 1.5 dB so vocal air cuts cleanly at -14 LUFS.',
      resolved: false,
    },
    {
      id: 'c2',
      timecode: '01:18',
      author: 'Dan Owings',
      section: 'Verse 2 Lyrics',
      text: 'Swap bar 4 cadence to match the neon snare hit — ready for final vocal take.',
      resolved: true,
    },
  ]);
  const [timecode, setTimecode] = useState<string>('00:54');
  const [section, setSection] = useState<string>('Chorus');
  const [commentText, setCommentText] = useState<string>('');

  // Split proposal sign-off tracker
  const [splitSignoffs, setSplitSignoffs] = useState<SplitSignoff[]>([
    { id: 's1', name: 'Dan Owings', role: 'Executive Producer / Songwriter', percentage: 70, signed: true },
    { id: 's2', name: 'MX13 Publishing', role: 'Label & Administration', percentage: 30, signed: true },
  ]);

  const loadCollabs = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ collaborations: CollabItem[] }>('/api/v1/business/collaborations');
      setCollabs(res.collaborations || []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load collaborations');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCollabs();
  }, [loadCollabs]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) {
      notify('Enter collaborator name and email address.', 'warning');
      return;
    }
    setInviting(true);
    try {
      await apiRequest('/api/v1/business/collaborations', {
        method: 'POST',
        body: JSON.stringify({
          project_id: tracks[0]?.project_id || null,
          collaborator_name: name.trim(),
          collaborator_email: email.trim(),
          role,
          permission,
          notes: notes.trim(),
        }),
      });
      setName('');
      setEmail('');
      setNotes('');
      notify('Collaborator invited to studio session', 'success');
      await loadCollabs();
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Failed to invite collaborator', 'error');
    } finally {
      setInviting(false);
    }
  };

  const addTimestampComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setComments((prev) => [
      {
        id: `c-${Date.now()}`,
        timecode: timecode.trim() || '00:00',
        author: user?.display_name || 'Studio Producer',
        section: section.trim() || 'Mix Note',
        text: commentText.trim(),
        resolved: false,
      },
      ...prev,
    ]);
    setCommentText('');
    notify('Posted timestamped mix/lyric note', 'success');
  };

  const toggleCommentResolved = (id: string) => {
    setComments((prev) => prev.map((c) => (c.id === id ? { ...c, resolved: !c.resolved } : c)));
  };

  const toggleSplitSigned = (id: string) => {
    setSplitSignoffs((prev) => prev.map((s) => (s.id === id ? { ...s, signed: !s.signed } : s)));
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono-tech uppercase tracking-wider text-cyan-400">
            <Users className="h-4 w-4" />
            Workspace 21 · Collaboration Centre
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold">Shared Studio Sessions &amp; Split Sign-Offs</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Invite producers, engineers, and songwriters by role, leave timestamped mix &amp; lyric notes, and track split approvals.
          </p>
        </div>
        <button onClick={() => void loadCollabs()} className="mx-btn-ghost inline-flex items-center gap-1.5 text-xs self-start">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Sessions
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 text-rose-400" /> {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Invite + Collaborator Roster */}
        <div className="lg:col-span-6 space-y-5">
          <form onSubmit={handleInvite} className="mx-panel rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-sm font-bold flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-cyan-400" />
              Invite Collaborator to Project Session
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                value={name}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setName(e.target.value)}
                placeholder="Collaborator Name *"
                className="mx-input text-xs"
              />
              <input
                type="email"
                value={email}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEmail(e.target.value)}
                placeholder="collaborator@studio.com *"
                className="mx-input text-xs"
              />
              <select
                value={role}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setRole(e.target.value)}
                className="mx-input text-xs"
              >
                {COLLAB_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <select
                value={permission}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setPermission(e.target.value)}
                className="mx-input text-xs"
              >
                <option value="view">View Only</option>
                <option value="comment">Comment &amp; Timestamp Feedback</option>
                <option value="edit">Edit DAW / Stems</option>
                <option value="owner">Co-Owner</option>
              </select>
            </div>
            <input
              value={notes}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => setNotes(e.target.value)}
              placeholder="Session scope or mix instructions..."
              className="mx-input w-full text-xs"
            />
            <button type="submit" disabled={inviting} className="mx-btn-primary text-xs">
              {inviting ? 'Sending Invite...' : 'Invite Collaborator'}
            </button>
          </form>

          {/* Active Collaborators */}
          <div className="mx-panel rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold">Session Collaborators ({collabs.length})</h3>
            {collabs.length === 0 ? (
              <div className="mx-elevated rounded-xl p-6 text-center text-xs text-[var(--text-muted)]">
                No collaborators invited yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {collabs.map((c) => (
                  <div key={c.id} className="mx-elevated rounded-xl p-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm">{c.collaborator_name}</div>
                        <div className="text-[11px] text-[var(--text-secondary)]">
                          {c.collaborator_email} · <span className="text-cyan-400">{c.role}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono-tech text-[10px]">
                        <span className="rounded bg-[var(--bg-midnight)] px-2 py-0.5 uppercase text-purple-300">
                          {c.permission}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 uppercase ${
                            c.status === 'active'
                              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                              : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                          }`}
                        >
                          {c.status}
                        </span>
                      </div>
                    </div>
                    {c.notes && <p className="text-xs text-[var(--text-secondary)]">{c.notes}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: Timestamped Mix/Lyric Feedback + Split Sign-Off */}
        <div className="lg:col-span-6 space-y-5">
          {/* Timestamped Feedback */}
          <div className="mx-panel rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-sm font-bold flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-purple-400" />
              Timestamped Mix &amp; Lyric Feedback
            </h2>
            <form onSubmit={addTimestampComment} className="space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={timecode}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTimecode(e.target.value)}
                  placeholder="00:42"
                  className="mx-input text-xs font-mono-tech"
                />
                <input
                  value={section}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSection(e.target.value)}
                  placeholder="Section (e.g. Bridge)"
                  className="mx-input col-span-2 text-xs"
                />
              </div>
              <div className="flex gap-2">
                <input
                  value={commentText}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setCommentText(e.target.value)}
                  placeholder="Add timestamped mix, vocal, or lyric feedback..."
                  className="mx-input flex-1 text-xs"
                />
                <button type="submit" className="mx-btn-primary inline-flex items-center gap-1 text-xs">
                  <Send className="h-3.5 w-3.5" /> Post
                </button>
              </div>
            </form>

            <div className="space-y-2">
              {comments.map((cm) => (
                <div key={cm.id} className="mx-elevated rounded-xl p-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tech rounded bg-cyan-500/15 px-2 py-0.5 text-[11px] font-bold text-cyan-300">
                        @{cm.timecode}
                      </span>
                      <span className="font-semibold">{cm.author}</span>
                      <span className="text-[11px] text-[var(--text-muted)]">· {cm.section}</span>
                    </div>
                    <button
                      onClick={() => toggleCommentResolved(cm.id)}
                      className={`font-mono-tech rounded-full px-2 py-0.5 text-[10px] border cursor-pointer ${
                        cm.resolved
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                          : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                      }`}
                    >
                      {cm.resolved ? 'RESOLVED' : 'OPEN'}
                    </button>
                  </div>
                  <p className="text-[var(--text-secondary)]">{cm.text}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Split Proposal Sign-Off */}
          <div className="mx-panel rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold flex items-center gap-2">
                <Percent className="h-4 w-4 text-amber-400" />
                Split Proposal Sign-Off Tracker
              </h2>
              <span className="font-mono-tech text-xs text-emerald-400">
                {splitSignoffs.reduce((s, r) => s + r.percentage, 0)}% Allocated
              </span>
            </div>
            <div className="space-y-2">
              {splitSignoffs.map((sp) => (
                <div key={sp.id} className="mx-elevated rounded-xl p-3 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold">{sp.name}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{sp.role}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono-tech font-bold text-cyan-300">{sp.percentage}%</span>
                    <button
                      onClick={() => toggleSplitSigned(sp.id)}
                      className={`rounded-full px-2.5 py-1 text-[10px] font-mono-tech font-bold border cursor-pointer inline-flex items-center gap-1 ${
                        sp.signed
                          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                          : 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                      }`}
                    >
                      {sp.signed ? <CheckCircle2 className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                      {sp.signed ? 'SIGNED' : 'PENDING'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
