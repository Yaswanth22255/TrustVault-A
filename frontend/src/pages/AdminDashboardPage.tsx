import { CheckCircle2, Share2, ShieldAlert, Trash2, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../context/ToastContext';
import { apiRequest, ApiError } from '../lib/apiClient';
import type { AdminManagedDocument, AdminOverview } from '../types/api';
import { formatBytes, formatDateTime } from '../utils/format';

export function AdminDashboardPage() {
  const { notify } = useToast();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminManagedDocument | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ overview: AdminOverview }>('/api/admin/overview');
      setOverview(res.overview);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Access denied');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/documents/${deleteTarget.id}`, { method: 'DELETE' });
      notify('success', `Deleted "${deleteTarget.originalFilename}" as administrator`);
      setDeleteTarget(null);
      await loadOverview();
    } catch (err) {
      notify('error', err instanceof ApiError ? err.message : 'Unable to delete document');
    } finally {
      setDeleting(false);
    }
  };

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

          <section className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] overflow-hidden">
            <div className="border-b border-[var(--tv-border-line)] px-6 py-4 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[var(--tv-text-primary)]">
                Managed Documents (Metadata &amp; Sharing Governance Only)
              </h2>
              <span className="text-xs text-[var(--tv-text-muted)]">
                Content preview &amp; download require explicit recipient share
              </span>
            </div>
            {overview.documents.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--tv-text-muted)]">
                No active documents in vault.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-[var(--tv-border-line)] text-left text-xs">
                  <thead className="bg-[var(--tv-surface-primary)] text-[var(--tv-text-muted)] uppercase">
                    <tr>
                      <th className="px-6 py-3">Document</th>
                      <th className="px-6 py-3">Owner</th>
                      <th className="px-6 py-3">Size</th>
                      <th className="px-6 py-3">Shares</th>
                      <th className="px-6 py-3">Uploaded</th>
                      <th className="px-6 py-3 text-right">Admin Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--tv-border-line)]/70">
                    {overview.documents.map((doc) => (
                      <tr key={doc.id}>
                        <td className="px-6 py-3.5 font-medium text-[var(--tv-text-primary)]">
                          <div>{doc.originalFilename}</div>
                          <div className="font-mono text-[11px] text-[var(--tv-text-muted)]">{doc.mimeType}</div>
                        </td>
                        <td className="px-6 py-3.5 text-[var(--tv-text-secondary)]">
                          <div>{doc.ownerName}</div>
                          <div className="text-[11px] text-[var(--tv-text-muted)]">{doc.ownerEmail}</div>
                        </td>
                        <td className="px-6 py-3.5 text-[var(--tv-text-secondary)]">{formatBytes(doc.sizeBytes)}</td>
                        <td className="px-6 py-3.5 text-[var(--tv-text-secondary)]">{doc.activeShareCount}</td>
                        <td className="px-6 py-3.5 text-[var(--tv-text-muted)]">{formatDateTime(doc.createdAt)}</td>
                        <td className="px-6 py-3.5">
                          <div className="flex items-center justify-end gap-2">
                            <Link
                              to={`/documents/${doc.id}/sharing`}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--tv-text-primary)] hover:border-[var(--tv-accent-primary)] hover:text-[var(--tv-accent-secondary)]"
                            >
                              <Share2 className="w-3.5 h-3.5" />
                              Manage Sharing
                            </Link>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(doc)}
                              className="inline-flex items-center gap-1 rounded-md border border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--tv-danger)] hover:brightness-110"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <ConfirmDialog
            open={deleteTarget !== null}
            title="Delete Document as Administrator"
            description={
              deleteTarget
                ? `Permanently soft-delete "${deleteTarget.originalFilename}" owned by ${deleteTarget.ownerEmail}, revoke all shares, and record a DELETE audit event?`
                : ''
            }
            confirmLabel="Delete Document"
            busy={deleting}
            onCancel={() => setDeleteTarget(null)}
            onConfirm={handleConfirmDelete}
          />
        </div>
      ) : null}
    </AppShell>
  );
}
