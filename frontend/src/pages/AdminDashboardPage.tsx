import { CheckCircle2, ShieldAlert, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AppShell } from '../components/AppShell';
import { apiRequest, ApiError } from '../lib/apiClient';
import type { AdminOverview } from '../types/api';
import { formatDateTime } from '../utils/format';

export function AdminDashboardPage() {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ overview: AdminOverview }>('/api/admin/overview')
      .then((res) => setOverview(res.overview))
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Access denied'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppShell
      title="Security Admin Dashboard"
      subtitle="System-wide audit verification & registered accounts overview (private document bytes remain owner-isolated)"
    >
      {loading ? (
        <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-12 text-center text-sm text-[var(--tv-text-secondary)]">
          Loading system telemetry...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] p-6 text-sm text-[var(--tv-danger)]">
          {error}
        </div>
      ) : overview ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-5">
              <p className="text-xs font-medium text-[var(--tv-text-secondary)]">Registered Users</p>
              <p className="mt-2 text-2xl font-semibold text-[var(--tv-text-primary)]">{overview.totalUsers}</p>
            </div>
            <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-5">
              <p className="text-xs font-medium text-[var(--tv-text-secondary)]">Active Documents</p>
              <p className="mt-2 text-2xl font-semibold text-[var(--tv-text-primary)]">
                {overview.activeDocuments}
              </p>
            </div>
            <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-5">
              <p className="text-xs font-medium text-[var(--tv-text-secondary)]">Active Shares</p>
              <p className="mt-2 text-2xl font-semibold text-[var(--tv-text-primary)]">{overview.activeShares}</p>
            </div>
            <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-5">
              <p className="text-xs font-medium text-[var(--tv-text-secondary)]">Audit Events</p>
              <p className="mt-2 text-2xl font-semibold text-[var(--tv-text-primary)]">
                {overview.totalAuditEvents}
              </p>
            </div>
          </div>

          <div
            className={`rounded-2xl border p-5 flex items-center gap-3 ${
              overview.chainVerification.valid
                ? 'border-[var(--tv-success-border)] bg-[var(--tv-success-bg)] text-[var(--tv-success)]'
                : 'border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] text-[var(--tv-danger)]'
            }`}
          >
            {overview.chainVerification.valid ? (
              <CheckCircle2 className="h-5 w-5 text-[var(--tv-success)]" />
            ) : (
              <ShieldAlert className="h-5 w-5 text-[var(--tv-danger)]" />
            )}
            <span className="text-sm font-medium">
              {overview.chainVerification.valid
                ? `Global Audit Chain Validated (${overview.chainVerification.checkedEvents} events)`
                : overview.chainVerification.reason}
            </span>
          </div>

          <section className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] shadow-xs overflow-hidden">
            <div className="border-b border-[var(--tv-border-line)] px-6 py-4 flex items-center gap-2">
              <Users className="h-4 w-4 text-[var(--tv-accent-secondary)]" />
              <h2 className="text-sm font-semibold text-[var(--tv-text-primary)]">Registered Accounts</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[var(--tv-border-line)] text-left text-xs">
                <thead className="bg-[var(--tv-surface-primary)] text-[var(--tv-text-muted)] uppercase">
                  <tr>
                    <th className="px-6 py-3">Name</th>
                    <th className="px-6 py-3">Email</th>
                    <th className="px-6 py-3">Role</th>
                    <th className="px-6 py-3">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--tv-border-line)]/70">
                  {overview.users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-6 py-3.5 font-medium text-[var(--tv-text-primary)]">{u.displayName}</td>
                      <td className="px-6 py-3.5 text-[var(--tv-text-secondary)]">{u.email}</td>
                      <td className="px-6 py-3.5 font-mono text-[var(--tv-accent-secondary)]">{u.role}</td>
                      <td className="px-6 py-3.5 text-[var(--tv-text-muted)]">{formatDateTime(u.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : null}
    </AppShell>
  );
}
