import {
  Activity,
  ArrowRight,
  Ban,
  FileCheck2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen bg-[var(--tv-bg-main)] text-[var(--tv-text-primary)] flex flex-col">
      <header className="border-b border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] text-[var(--tv-accent-primary)]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <span className="text-lg font-semibold tracking-tight text-[var(--tv-text-primary)]">TrustVault</span>
          </div>
          <div className="flex items-center gap-3">
            {user ? (
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--tv-accent-primary)] px-4 py-2 text-sm font-medium text-[var(--tv-bg-main)] hover:bg-[var(--tv-accent-secondary)] transition-colors"
              >
                Open Dashboard
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-lg px-4 py-2 text-sm font-medium text-[var(--tv-text-secondary)] hover:text-[var(--tv-text-primary)] transition-colors"
                >
                  Sign In
                </Link>
                <Link
                  to="/signup"
                  className="rounded-lg bg-[var(--tv-accent-primary)] px-4 py-2 text-sm font-medium text-[var(--tv-bg-main)] hover:bg-[var(--tv-accent-secondary)] transition-colors"
                >
                  Create Account
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-6 py-20 lg:py-28">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--tv-accent-primary)]/40 bg-[var(--tv-surface-primary)] px-3.5 py-1 text-xs font-medium text-[var(--tv-accent-secondary)]">
              <Lock className="h-3.5 w-3.5" />
              Server-Enforced Authorisation &amp; Cryptographic Audit Chain
            </div>
            <h1 className="mt-6 text-4xl font-semibold tracking-tight text-[var(--tv-text-primary)] sm:text-5xl leading-tight">
              Confidential document sharing with immediate revocation and tamper-evident proof.
            </h1>
            <p className="mt-6 text-lg text-[var(--tv-text-secondary)] leading-relaxed">
              TrustVault enforces every permission check on the server at request time. Private
              storage is never exposed directly, access revocation takes effect instantaneously,
              and every security event is sealed into a SHA-256 hash chain.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link
                to={user ? '/dashboard' : '/signup'}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--tv-accent-primary)] px-6 py-3 text-sm font-semibold text-[var(--tv-bg-main)] shadow-lg shadow-black/30 hover:bg-[var(--tv-accent-secondary)] transition-colors"
              >
                {user ? 'Go to Vault Dashboard' : 'Get Started Free'}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-6 py-3 text-sm font-semibold text-[var(--tv-text-primary)] hover:bg-[var(--tv-surface-secondary)] transition-colors"
              >
                Sign In to Existing Account
              </Link>
            </div>
          </div>

          <div className="mt-16 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)]/80 p-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--tv-info-bg)] text-[var(--tv-accent-secondary)]">
                <FileCheck2 className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-[var(--tv-text-primary)]">
                Strict View vs. Download Control
              </h2>
              <p className="mt-2 text-sm text-[var(--tv-text-secondary)] leading-relaxed">
                Grant granular VIEW or DOWNLOAD permissions. Server endpoints validate live
                authorisation on every request with zero reliance on client-side checks.
              </p>
            </div>

            <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)]/80 p-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--tv-warning-bg)] text-[var(--tv-warning)]">
                <Ban className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-[var(--tv-text-primary)]">
                Instantaneous Revocation
              </h2>
              <p className="mt-2 text-sm text-[var(--tv-text-secondary)] leading-relaxed">
                Revoking a recipient invalidates access immediately in PostgreSQL. No cached
                permissions or long-lived signed URLs can bypass the server gate.
              </p>
            </div>

            <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)]/80 p-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--tv-success-bg)] text-[var(--tv-success)]">
                <Activity className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-[var(--tv-text-primary)]">
                Append-Only Audit Chain
              </h2>
              <p className="mt-2 text-sm text-[var(--tv-text-secondary)] leading-relaxed">
                Every login, upload, share, view, download, revoke, and deletion is chained with
                SHA-256 hashes and protected by database immutability triggers.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--tv-border-line)] py-6 text-center text-xs text-[var(--tv-text-muted)]">
        TrustVault &bull; Zero-Trust Document Sharing &amp; Audit Platform
      </footer>
    </div>
  );
}
