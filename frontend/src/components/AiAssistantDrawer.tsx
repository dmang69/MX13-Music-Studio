import React, { useState } from 'react';
import { Bot, CheckCircle2, Send, ShieldAlert, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useStudio } from '../context/StudioContext';

interface AiAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  provider?: string;
  proposedAction?: {
    action_id: string;
    summary: string;
    requires_confirmation: boolean;
  } | null;
}

export const AiAssistantDrawer: React.FC<AiAssistantDrawerProps> = ({ open, onClose }) => {
  const { activeTrack, activeWorkspace, notify } = useStudio();
  const [role, setRole] = useState('music_producer');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      text: 'MX13 Production Assistant ready. Ask for arrangement feedback, vocal mix checks, lyric rewrites, or release prep without leaving your current workspace.',
      provider: 'STUDIO COPILOT',
    },
  ]);

  if (!open) return null;

  const sendMessage = async (textToSend?: string, confirmedActionId?: string) => {
    const content = (textToSend ?? input).trim();
    if (!content && !confirmedActionId) return;
    setSending(true);
    if (!confirmedActionId) {
      setMessages((prev) => [...prev, { id: `u_${Date.now()}`, sender: 'user', text: content }]);
      setInput('');
    }
    try {
      const res = await apiRequest('/api/v1/ai/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: content || 'Confirm proposed action',
          role,
          project_id: activeTrack?.project_id || undefined,
          confirmed_action_id: confirmedActionId,
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          sender: 'assistant',
          text: res.reply || 'Done.',
          provider: res.provider_used || 'LOCAL_STUDIO_ADVISOR',
          proposedAction: res.proposed_action || null,
        },
      ]);
      if (res.executed_action) {
        notify('Confirmed studio action logged.', 'success');
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Assistant request failed', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <aside
      className="fixed top-[53px] bottom-[68px] right-0 z-30 flex w-80 sm:w-96 flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-graphite)] shadow-2xl"
      aria-label="Collapsible AI Production Assistant"
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-[var(--accent-cyan)]" />
          <div>
            <div className="font-display text-xs font-semibold">AI Production Assistant</div>
            <div className="text-[10px] text-[var(--text-muted)]">
              Context: {activeTrack ? activeTrack.title : activeWorkspace}
            </div>
          </div>
        </div>
        <button onClick={onClose} className="mx-btn-ghost p-1.5" aria-label="Close assistant drawer">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="border-b border-[var(--border-subtle)] px-3 py-2 flex items-center gap-2">
        <select
          value={role}
          onChange={(e) => setRole(e.target.value)}
          className="mx-input flex-1 py-1 text-xs"
          aria-label="Assistant specialist role"
        >
          <option value="music_producer">Music Producer</option>
          <option value="songwriting">Songwriting Collaborator</option>
          <option value="mixing_engineer">Mixing &amp; Mastering Engineer</option>
          <option value="video_director">Music Video Director</option>
          <option value="release_coordinator">Release Coordinator</option>
          <option value="marketing">Marketing Strategist</option>
        </select>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-xl p-3 text-xs leading-relaxed ${
              m.sender === 'user'
                ? 'ml-6 bg-[var(--bg-elevated)] border border-[var(--border-strong)]'
                : 'mr-3 bg-[var(--bg-midnight)] border border-[var(--border-subtle)]'
            }`}
          >
            {m.provider && (
              <div className="mb-1 font-mono-tech text-[10px] text-[var(--accent-cyan)]">{m.provider}</div>
            )}
            <p className="whitespace-pre-wrap">{m.text}</p>
            {m.proposedAction?.requires_confirmation && (
              <div className="mt-2.5 rounded-lg border border-amber-500/40 bg-amber-950/20 p-2.5 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Confirmation Required
                </div>
                <p className="text-[11px] text-[var(--text-secondary)]">{m.proposedAction.summary}</p>
                <button
                  type="button"
                  onClick={() => void sendMessage('Confirm action', m.proposedAction!.action_id)}
                  className="mx-btn-gold w-full inline-flex items-center justify-center gap-1.5 py-1.5 text-[11px]"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve &amp; Execute
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="border-t border-[var(--border-subtle)] p-3 space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {['Analyze vocal mix', 'Tighten the chorus', 'Prep release checklist'].map((cmd) => (
            <button
              key={cmd}
              type="button"
              onClick={() => void sendMessage(cmd)}
              className="rounded-md bg-[var(--bg-elevated)] border border-[var(--border-subtle)] px-2 py-1 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              {cmd}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="flex gap-2"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask your studio assistant..."
            className="mx-input flex-1 text-xs"
            disabled={sending}
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="mx-btn-primary px-3 py-1.5"
            aria-label="Send message"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>
    </aside>
  );
};
