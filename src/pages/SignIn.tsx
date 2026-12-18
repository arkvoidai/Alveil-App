import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { User } from '@supabase/supabase-js';
import { ArrowRight, CheckCircle2, LogOut, Mail } from 'lucide-react';
import { MarketingLayout } from '../components/layout/MarketingLayout';
import { Reveal } from '../components/motion';
import { Button, Card, Input, toast } from '../components/ui';
import { supabase, supabaseConfigNotice, type ProfileRow } from '../lib/supabase';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function SignIn() {
  const location = useLocation();
  const navigate = useNavigate();
  const nextPath = new URLSearchParams(location.search).get('next') || '/app/account';

  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [loadingSession, setLoadingSession] = useState(Boolean(supabase));

  useEffect(() => {
    if (!supabase) {
      setLoadingSession(false);
      return;
    }

    let mounted = true;
    const client = supabase;

    const loadProfile = async (userId: string) => {
      const { data } = await client
        .from('profiles')
        .select('id, display_name, plan, trial_started_at, trial_ends_at, trial_used, created_at')
        .eq('id', userId)
        .maybeSingle();
      if (mounted && data) {
        setProfile(data as ProfileRow);
      }
    };

    client.auth.getSession().then(({ data }) => {
      if (!mounted) {
        return;
      }
      const sessionUser = data.session?.user ?? null;
      setUser(sessionUser);
      setLoadingSession(false);
      if (sessionUser) {
        void loadProfile(sessionUser.id);
      }
    });

    const { data: sub } = client.auth.onAuthStateChange((_event, session) => {
      if (!mounted) {
        return;
      }
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      if (nextUser) {
        void loadProfile(nextUser.id);
      } else {
        setProfile(null);
      }
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    if (!supabase) {
      setErrorMsg(
        supabaseConfigNotice ??
          'Sign-in is offline in this environment. You can still use ALVEIL signed-out.',
      );
      return;
    }
    setGoogleSubmitting(true);
    try {
      const safeTarget = nextPath.startsWith('/') ? nextPath : '/app/account';
      const redirectTo = `${window.location.origin}${safeTarget}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) {
        setErrorMsg(error.message);
        setGoogleSubmitting(false);
      }
    } catch {
      setErrorMsg('Network error starting Google sign-in.');
      setGoogleSubmitting(false);
    }
  };

  const handleMagicLink = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleaned = email.trim().toLowerCase();

    if (!EMAIL_PATTERN.test(cleaned)) {
      setErrorMsg('Enter a valid email address.');
      return;
    }

    if (!supabase) {
      setErrorMsg(
        supabaseConfigNotice ??
          'Sign-in is offline in this environment. You can still use ALVEIL signed-out.',
      );
      return;
    }

    setSubmitting(true);
    try {
      const safeTarget = nextPath.startsWith('/') ? nextPath : '/app/account';
      const redirectTo = `${window.location.origin}${safeTarget}`;
      const { error } = await supabase.auth.signInWithOtp({
        email: cleaned,
        options: { emailRedirectTo: redirectTo },
      });

      if (error) {
        const lower = error.message.toLowerCase();
        if (error.status === 429 || lower.includes('rate')) {
          setErrorMsg('Too many link requests. Please wait a minute and retry.');
        } else {
          setErrorMsg(error.message);
        }
        return;
      }

      setSentTo(cleaned);
      toast('Magic link sent', {
        description: `Check ${cleaned} to finish signing in.`,
        tone: 'success',
      });
    } catch {
      setErrorMsg('Network error while sending magic link.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    if (!supabase) {
      return;
    }
    await supabase.auth.signOut();
    toast('Signed out', { tone: 'info' });
  };

  return (
    <MarketingLayout>
      <section className="mx-auto flex max-w-[560px] flex-col px-4 py-14 sm:px-6 lg:py-20">
        <Reveal>
          <p className="text-label-subtle">Account access</p>
          <h1 className="mt-3 text-display-l text-[var(--ink)]">Sign in</h1>
          <p className="mt-3 text-[16px] leading-relaxed text-[var(--text-2)]">
            Sign in with Google or a single-use email magic link to unlock 14-day Pro trials, subscriptions, and shared team workflow libraries. Spreadsheets stay strictly in your browser, and the workbench runs signed-out.
          </p>
        </Reveal>

        <Reveal delayMs={90}>
          <Card radius="lg" elevation={2} padding="lg" className="mt-8">
            {loadingSession ? (
              <p className="text-[14px] text-[var(--text-2)]">
                Checking session...
              </p>
            ) : user ? (
              <div className="space-y-5">
                <div className="flex items-start gap-3">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cat-match-ink)]"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-[var(--ink)]">
                      Signed in as {user.email}
                    </p>
                    <p className="mt-1 text-[14px] text-[var(--text-2)]">
                      Plan: {profile?.plan ?? 'free'} · Entitlements synced locally
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 pt-2">
                  <Button
                    variant="primary"
                    size="md"
                    shape="pill"
                    trailingIcon={<ArrowRight className="h-4 w-4" />}
                    onClick={() => navigate(nextPath.startsWith('/') ? nextPath : '/app/account')}
                  >
                    Continue to ALVEIL
                  </Button>
                  <Link to="/app/billing">
                    <Button variant="secondary" size="md" shape="pill">
                      Plan &amp; billing
                    </Button>
                  </Link>
                  <Button
                    variant="ghost"
                    size="md"
                    shape="pill"
                    leadingIcon={<LogOut className="h-4 w-4" />}
                    onClick={handleSignOut}
                  >
                    Sign out
                  </Button>
                </div>
              </div>
            ) : sentTo ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <Mail
                    className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ink)]"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <h2 className="text-[17px] font-medium text-[var(--ink)]">
                      Check your inbox
                    </h2>
                    <p className="mt-1 text-[14px] leading-relaxed text-[var(--text-2)]">
                      We sent a single-use sign-in link to{' '}
                      <span className="font-medium text-[var(--ink)]">
                        {sentTo}
                      </span>
                      .
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-3 pt-2">
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => setSentTo(null)}
                  >
                    Use another email
                  </Button>
                  <Link to="/app">
                    <Button variant="ghost" size="md">
                      Continue signed-out
                    </Button>
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                {!supabase && supabaseConfigNotice && (
                  <div
                    role="note"
                    className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3.5 text-[14px] leading-relaxed text-[var(--text-2)]"
                  >
                    {supabaseConfigNotice}
                  </div>
                )}

                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  shape="pill"
                  className="w-full"
                  loading={googleSubmitting}
                  disabled={!supabase || submitting}
                  onClick={() => void handleGoogleSignIn()}
                >
                  Continue with Google
                </Button>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-[var(--line)]" />
                  <span className="mx-3 shrink-0 text-[12px] uppercase tracking-wider text-[var(--text-3)]">
                    or email link
                  </span>
                  <div className="flex-grow border-t border-[var(--line)]" />
                </div>

                <form onSubmit={handleMagicLink} noValidate className="space-y-5">
                  <Input
                    label="Email address"
                    type="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    error={errorMsg ?? undefined}
                  />

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      shape="pill"
                      loading={submitting}
                      disabled={!supabase}
                    >
                      Send magic link
                    </Button>
                    <Link
                      to="/app"
                      className="inline-flex min-h-[44px] items-center text-[14px] font-medium text-[var(--text-2)] hover:text-[var(--ink)]"
                    >
                      Continue without an account
                    </Link>
                  </div>
                </form>
              </div>
            )}
          </Card>
        </Reveal>
      </section>
    </MarketingLayout>
  );
}
