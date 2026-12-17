import { useState } from 'react';
import {
  supabase,
  supabaseConfigNotice,
  type WaitlistInterest,
} from '../lib/supabase';

export interface WaitlistSubmission {
  email: string;
  interest: WaitlistInterest;
  note?: string;
  source?: string;
}

export type WaitlistStatus =
  | 'idle'
  | 'submitting'
  | 'success'
  | 'duplicate'
  | 'error';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function useWaitlist() {
  const [status, setStatus] = useState<WaitlistStatus>('idle');
  const [message, setMessage] = useState<string | null>(null);

  const reset = () => {
    setStatus('idle');
    setMessage(null);
  };

  const submit = async (input: WaitlistSubmission): Promise<boolean> => {
    const email = input.email.trim().toLowerCase();
    const note = input.note?.trim() ?? '';

    if (!EMAIL_PATTERN.test(email)) {
      setStatus('error');
      setMessage('Enter a valid email address.');
      return false;
    }

    if (note.length > 500) {
      setStatus('error');
      setMessage('Note must be 500 characters or fewer.');
      return false;
    }

    if (!supabase) {
      setStatus('error');
      setMessage(
        supabaseConfigNotice ??
          'Waitlist sync is not configured in this environment. Email heyarkvoid@gmail.com to request access.',
      );
      return false;
    }

    setStatus('submitting');
    setMessage(null);

    try {
      const { error, status: httpStatus } = await supabase.from('waitlist').insert({
        email,
        interest: input.interest,
        note: note.length > 0 ? note : null,
        source: input.source ?? 'web',
      });

      if (error) {
        const errCode = error.code ?? '';
        const errMsg = error.message.toLowerCase();

        if (
          errCode === '23505' ||
          errMsg.includes('duplicate') ||
          errMsg.includes('unique')
        ) {
          setStatus('duplicate');
          setMessage(
            'This email is already on the list. We will write when new seats open.',
          );
          return true;
        }

        if (
          httpStatus === 429 ||
          errCode === '429' ||
          errMsg.includes('rate limit') ||
          errMsg.includes('too many')
        ) {
          setStatus('error');
          setMessage(
            'Too many requests from this browser right now. Please wait a minute and try again.',
          );
          return false;
        }

        setStatus('error');
        setMessage('Could not record your request right now. Please try again.');
        return false;
      }

      setStatus('success');
      setMessage(
        'You are on the list. We will send one note when early access opens.',
      );
      return true;
    } catch {
      setStatus('error');
      setMessage('Network error while connecting. Please try again.');
      return false;
    }
  };

  return {
    status,
    message,
    isConfigured: Boolean(supabase),
    configNotice: supabaseConfigNotice,
    submit,
    reset,
  };
}
