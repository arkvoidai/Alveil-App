import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import {
  EASE_OUT,
  SPRING_SOFT,
  usePrefersReducedMotion,
} from '../design/motion';
import { useWaitlist } from '../hooks/useWaitlist';
import type { WaitlistInterest } from '../lib/supabase';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { Modal } from './ui/Modal';
import { Segmented, type SegmentedOption } from './ui/Segmented';
import { Textarea } from './ui/Textarea';

export interface WaitlistModalProps {
  open: boolean;
  onClose: () => void;
  source?: string;
}

const INTEREST_OPTIONS: SegmentedOption<WaitlistInterest>[] = [
  { value: 'finance', label: 'Finance' },
  { value: 'operations', label: 'Operations' },
  { value: 'analyst', label: 'Analyst' },
  { value: 'freelancer', label: 'Freelancer' },
  { value: 'team', label: 'Team' },
  { value: 'other', label: 'Other' },
];

export function WaitlistModal({
  open,
  onClose,
  source = 'landing',
}: WaitlistModalProps) {
  const [email, setEmail] = useState('');
  const [interest, setInterest] = useState<WaitlistInterest>('operations');
  const [note, setNote] = useState('');
  const reducedMotion = usePrefersReducedMotion();

  const { status, message, isConfigured, configNotice, submit, reset } =
    useWaitlist();

  useEffect(() => {
    if (!open) {
      return;
    }
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submit({ email, interest, note, source });
  };

  const isDone = status === 'success' || status === 'duplicate';

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isDone ? 'Request recorded' : 'Join the ALVEIL waitlist'}
      description={
        isDone
          ? undefined
          : 'Get notified as new local cleaning, reconciliation, and recipe-sync releases ship.'
      }
    >
      {isDone ? (
        <div className="flex flex-col items-center py-4 text-center">
          <motion.div
            initial={reducedMotion ? { opacity: 0 } : { scale: 0.85, opacity: 0 }}
            animate={reducedMotion ? { opacity: 1 } : { scale: 1, opacity: 1 }}
            transition={reducedMotion ? { duration: 0.15 } : SPRING_SOFT}
            className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--cat-match-bg)] text-[var(--cat-match-ink)]"
          >
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <motion.path
                d="M5 13l4 4L19 7"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                initial={{ pathLength: reducedMotion ? 1 : 0 }}
                animate={{ pathLength: 1 }}
                transition={{ duration: 0.45, ease: EASE_OUT, delay: 0.08 }}
              />
            </svg>
          </motion.div>

          <p className="mt-4 text-[16px] font-medium text-[var(--ink)]">
            {status === 'duplicate'
              ? 'Already on the list'
              : 'You are on the list'}
          </p>
          <p className="mt-1.5 max-w-[38ch] text-[14px] leading-relaxed text-[var(--ink-2)]">
            {message}
          </p>

          <Button
            variant="secondary"
            size="md"
            className="mt-6"
            onClick={onClose}
          >
            Done
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
          {!isConfigured && configNotice && (
            <div
              role="note"
              className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] p-3.5 text-[14px] sm:text-[13px] leading-relaxed text-[var(--ink-2)]"
            >
              {configNotice}
            </div>
          )}

          <Input
            label="Work email"
            type="email"
            autoComplete="email"
            required
            placeholder="name@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={status === 'error' && message ? message : undefined}
          />

          <div className="flex flex-col gap-2">
            <span className="text-[14px] sm:text-[13px] font-medium text-[var(--ink)]">
              Primary workflow
            </span>
            <Segmented
              ariaLabel="Primary workflow"
              options={INTEREST_OPTIONS}
              value={interest}
              onChange={setInterest}
              wrap
            />
          </div>

          <Textarea
            label="What spreadsheets do you compare? (optional)"
            placeholder="e.g. Stripe payouts vs. accounting ledger, vendor SKU lists..."
            maxLength={500}
            showCount
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" size="md" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              loading={status === 'submitting'}
            >
              Request access
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
