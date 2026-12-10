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
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
          Loading system telemetry...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error}
        </div>
      ) : overview ? (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Registered Users</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900">{overview.totalUsers}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Active Documents</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900">
                {overview.activeDocuments}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Active Shares</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900">{overview.activeShares}</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <p className="text-xs font-medium text-slate-500">Audit Events</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900">
                {overview.totalAuditEvents}
              </p>
            </div>
          </div>

          <div
            className={`rounded-2xl border p-5 flex items-center gap-3 ${
              overview.chainVerification.valid
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            {overview.chainVerification.valid ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            ) : (
              <ShieldAlert className="h-5 w-5 text-rose-600" />
            )}
            <span className="text-sm font-medium">
              {overview.chainVerification.valid
                ? `Global Audit Chain Validated (${overview.chainVerification.checkedEvents} events)`
                : overview.chainVerification.reason}
            </span>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4 flex items-center gap-2">
              <Users className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-900">Registered Accounts</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="px-6 py-3">Name</th>
                    <th className="px-6 py-3">Email</th>
                    <th className="px-6 py-3">Role</th>
                    <th className="px-6 py-3">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-6 py-3.5 font-medium text-slate-900">{u.displayName}</td>
                      <td className="px-6 py-3.5 text-slate-600">{u.email}</td>
                      <td className="px-6 py-3.5 font-mono">{u.role}</td>
                      <td className="px-6 py-3.5 text-slate-500">{formatDateTime(u.createdAt)}</td>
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
