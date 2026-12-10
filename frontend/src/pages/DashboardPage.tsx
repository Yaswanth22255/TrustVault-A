import {
  Activity,
  FileText,
  FolderLock,
  Share2,
  UploadCloud,
  UserCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { AuditActionBadge } from '../components/PermissionBadge';
import { apiRequest, ApiError } from '../lib/apiClient';
import type { DashboardSummary } from '../types/api';
import { formatBytes, formatDateTime } from '../utils/format';

export function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{ summary: DashboardSummary }>('/api/dashboard')
      .then((res) => {
        if (active) setSummary(res.summary);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Failed to load dashboard');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppShell
      title="Security Dashboard"
      subtitle="Overview of your confidential vault, active shares, and audit activity"
      actions={
        <Link
          to="/upload"
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--tv-accent-primary)] px-4 py-2 text-sm font-semibold text-[var(--tv-bg-main)] hover:bg-[var(--tv-accent-secondary)] transition-colors"
        >
          <UploadCloud className="h-4 w-4" />
          Quick Upload
        </Link>
      }
    >
      {loading ? (
        <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-12 text-center text-sm text-[var(--tv-text-secondary)]">
          Loading dashboard telemetry...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] p-6 text-sm text-[var(--tv-danger)]">
          {error}
        </div>
      ) : summary ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <Link
              to="/documents/mine"
              className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-6 shadow-xs hover:border-[var(--tv-accent-primary)] transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[var(--tv-text-secondary)]">Documents Owned</span>
                <div className="rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] p-2 text-[var(--tv-accent-secondary)]">
                  <FolderLock className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-3xl font-semibold text-[var(--tv-text-primary)]">{summary.ownedCount}</p>
            </Link>

            <Link
              to="/documents/shared-with-me"
              className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-6 shadow-xs hover:border-[var(--tv-accent-primary)] transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[var(--tv-text-secondary)]">Shared With Me</span>
                <div className="rounded-lg border border-[var(--tv-info-border)] bg-[var(--tv-info-bg)] p-2 text-[var(--tv-info)]">
                  <UserCheck className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-3xl font-semibold text-[var(--tv-text-primary)]">
                {summary.sharedWithMeCount}
              </p>
            </Link>

            <Link
              to="/documents/shared-by-me"
              className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-6 shadow-xs hover:border-[var(--tv-accent-primary)] transition-colors"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-[var(--tv-text-secondary)]">Shared By Me</span>
                <div className="rounded-lg border border-[var(--tv-success-border)] bg-[var(--tv-success-bg)] p-2 text-[var(--tv-success)]">
                  <Share2 className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-3 text-3xl font-semibold text-[var(--tv-text-primary)]">
                {summary.sharedByMeCount}
              </p>
            </Link>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-6 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-[var(--tv-text-primary)]">Recent Document Activity</h2>
                <Link
                  to="/documents/mine"
                  className="text-xs font-semibold text-[var(--tv-accent-secondary)] hover:text-[var(--tv-accent-primary)]"
                >
                  View all
                </Link>
              </div>
              {summary.recentDocuments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)]/50 p-8 text-center">
                  <FileText className="mx-auto h-8 w-8 text-[var(--tv-text-muted)]" />
                  <p className="mt-2 text-sm font-medium text-[var(--tv-text-primary)]">No documents yet</p>
                  <p className="mt-1 text-xs text-[var(--tv-text-secondary)]">
                    Upload a confidential file to start sharing securely.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[var(--tv-border-line)]">
                  {summary.recentDocuments.map((doc) => (
                    <li key={doc.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <Link
                          to={`/documents/${doc.id}/preview`}
                          className="truncate block text-sm font-medium text-[var(--tv-text-primary)] hover:text-[var(--tv-accent-secondary)]"
                        >
                          {doc.originalFilename}
                        </Link>
                        <p className="text-xs text-[var(--tv-text-secondary)]">
                          {formatBytes(doc.sizeBytes)} &bull;{' '}
                          {doc.relationship === 'OWNER' ? 'Owned by you' : 'Shared with you'}
                        </p>
                      </div>
                      <span className="text-xs text-[var(--tv-text-muted)] shrink-0">
                        {formatDateTime(doc.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-6 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-semibold text-[var(--tv-text-primary)]">Recent Security Events</h2>
                <Link
                  to="/audit"
                  className="text-xs font-semibold text-[var(--tv-accent-secondary)] hover:text-[var(--tv-accent-primary)]"
                >
                  Audit Explorer
                </Link>
              </div>
              {summary.recentSecurityEvents.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)]/50 p-8 text-center">
                  <Activity className="mx-auto h-8 w-8 text-[var(--tv-text-muted)]" />
                  <p className="mt-2 text-sm font-medium text-[var(--tv-text-primary)]">No audit events recorded</p>
                </div>
              ) : (
                <ul className="divide-y divide-[var(--tv-border-line)]">
                  {summary.recentSecurityEvents.map((ev) => (
                    <li key={ev.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <AuditActionBadge action={ev.action} />
                        <div className="min-w-0">
                          <p className="truncate text-sm text-[var(--tv-text-primary)]">
                            {ev.documentFilename || ev.actorEmail || 'Account event'}
                          </p>
                          <p className="truncate text-xs text-[var(--tv-text-muted)]">
                            Seq #{ev.seq} &bull; {ev.actorEmail ?? 'System'}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs text-[var(--tv-text-muted)] shrink-0">
                        {formatDateTime(ev.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
