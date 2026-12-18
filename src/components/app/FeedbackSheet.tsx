import { useState, type FormEvent } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useAccountStore } from '../../store/accountStore';
import { Button, Modal, toast } from '../ui';

const APP_VERSION = '0.4.0';

export function FeedbackSheet() {
  const open = useAccountStore((s) => s.feedbackOpen);
  const setOpen = useAccountStore((s) => s.setFeedbackOpen);
  const session = useAccountStore((s) => s.session);
  const location = useLocation();

  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = message.trim();
    if (cleaned.length < 4) {
      setErrorMsg('Please enter at least 4 characters.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'ALVEIL-Client',
      };
      if (session?.access_token) {
        headers['Authorization'] = `Bearer ${session.access_token}`;
      }
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: cleaned,
          page: location.pathname,
          appVersion: APP_VERSION,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error ?? 'Could not send feedback right now.');
      }
      setMessage('');
      setOpen(false);
      toast('Feedback sent', {
        description: 'Thank you — zero files or sheet values were attached.',
        tone: 'success',
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error sending feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title="Send feedback"
      description="Sends only your message, current page route, and app version. Never attach spreadsheet contents or customer data."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="feedback-message" className="text-[13px] font-medium text-[var(--ink-2)]">
            What worked cleanly, broke, or slowed you down?
          </label>
          <textarea
            id="feedback-message"
            rows={4}
            maxLength={2000}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Describe a bug, missing rule pack, or workflow friction..."
            className="w-full rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-2.5 text-[14px] text-[var(--ink)] placeholder:text-[var(--ink-3)] outline-none focus:border-[var(--lime)]"
          />
          {errorMsg && (
            <p className="text-[12px] text-[var(--cat-differs-on-dark)]">{errorMsg}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--ink-3)]">
          <span className="inline-flex items-center gap-1.5">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            Page: {location.pathname} · v{APP_VERSION}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="md" type="button" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              shape="pill"
              type="submit"
              loading={submitting}
              leadingIcon={<Send className="h-3.5 w-3.5" />}
            >
              Send feedback
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
