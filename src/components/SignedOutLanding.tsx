import React from 'react';
import { Inbox, Clock, MailOpen, ShieldCheck, AlertCircle } from 'lucide-react';

interface SignedOutLandingProps {
  onSignIn: () => void;
  onEnterSimulation?: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export const SignedOutLanding: React.FC<SignedOutLandingProps> = ({
  onSignIn,
  onEnterSimulation,
  isSigningIn,
  notice,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean single-zone top bar */}
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Daybreak
          </span>
          <span className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0">
            Agentic Morning Manager
          </span>
        </div>
      </header>

      {/* Main desktop-proportioned connect section */}
      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          {/* Left column: Value proposition + Official Google Sign-In */}
          <div className="lg:col-span-6 space-y-6">
            <div className="space-y-4">
              <p className="text-xs font-semibold tracking-wide text-blue-600 uppercase">
                Daybreak Agent
              </p>
              <h1
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-[1.15]"
                style={{ textWrap: 'balance' }}
              >
                Clear your morning inbox, schedule, and follow-ups in minutes.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed max-w-lg">
                Connect your Gmail account to group threads into{' '}
                <strong className="font-semibold text-slate-900">Action Needed</strong>,{' '}
                <strong className="font-semibold text-slate-900">Waiting on Reply</strong>,
                and <strong className="font-semibold text-slate-900">FYI Newsletters</strong>{' '}
                alongside a Noise Vault, daily timeline, watched source digests, and
                confirmation-gated actions.
              </p>
            </div>

            {notice && (
              <div
                role="alert"
                className="flex items-start gap-3 p-3.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 text-sm"
              >
                <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" />
                <span>{notice}</span>
              </div>
            )}

            <div className="pt-2 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="gsi-material-button"
                >
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        style={{ display: 'block' }}
                        aria-hidden="true"
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                        <path fill="none" d="M0 0h48v48H0z" />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Connecting Gmail…' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>

                {onEnterSimulation && (
                  <button
                    type="button"
                    onClick={onEnterSimulation}
                    className="h-[44px] px-4 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 hover:border-slate-400 transition-colors whitespace-nowrap shrink-0"
                  >
                    Open Dry-Run Simulation
                  </button>
                )}
              </div>

              <div className="flex items-start gap-2 text-xs text-slate-500 max-w-md">
                <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                <span>
                  Live Gmail access uses your explicit permission and in-memory
                  tokens only. Dry-Run Simulation uses fixture data so you can
                  test every workflow before connecting OAuth.
                </span>
              </div>
            </div>
          </div>

          {/* Right column: Structural explanation of the 3 triage buckets */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            <div className="px-6 py-4 bg-slate-50/70 rounded-t-xl">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                How your morning queue is organized
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live Gmail thread signals sort recent conversations into three focused views
              </p>
            </div>

            <div className="p-6 flex items-start gap-4">
              <div className="w-9 h-9 rounded-lg bg-red-50 border border-red-100 flex items-center justify-center shrink-0 text-red-700">
                <Inbox className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                  <span className="font-semibold text-slate-900 text-sm">
                    01. Action Needed
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Direct requests &amp; questions</span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Incoming threads from people where you are the last person
                  expected to reply, prioritized by questions and urgency cues.
                </p>
              </div>
            </div>

            <div className="p-6 flex items-start gap-4">
              <div className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center shrink-0 text-amber-700">
                <Clock className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                  <span className="font-semibold text-slate-900 text-sm">
                    02. Waiting on Reply
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Elapsed follow-up tracking</span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Threads where you sent the most recent message, showing how
                  long you have been waiting with one-click follow-up templates.
                </p>
              </div>
            </div>

            <div className="p-6 flex items-start gap-4">
              <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0 text-slate-700">
                <MailOpen className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                  <span className="font-semibold text-slate-900 text-sm">
                    03. FYI Newsletters
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Batch-clearable digests</span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Newsletters, digests, and automated updates detected via
                  unsubscribe and list headers so you can skim or archive all at once.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
