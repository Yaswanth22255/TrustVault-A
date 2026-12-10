import { ArrowLeft, Search, Shield, UserPlus, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PermissionBadge, StatusBadge } from '../components/PermissionBadge';
import { useToast } from '../context/ToastContext';
import { apiRequest, ApiError } from '../lib/apiClient';
import type {
  DocumentItem,
  PermissionEntry,
  RecipientSearchResult,
  SharePermission,
} from '../types/api';
import { formatDateTime } from '../utils/format';

export function ManageSharingPage() {
  const { id } = useParams<{ id: string }>();
  const { notify } = useToast();

  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [permissions, setPermissions] = useState<PermissionEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [userQuery, setUserQuery] = useState('');
  const [searchResults, setSearchResults] = useState<RecipientSearchResult[]>([]);
  const [selectedRecipient, setSelectedRecipient] = useState<RecipientSearchResult | null>(null);
  const [permissionLevel, setPermissionLevel] = useState<SharePermission>('VIEW');
  const [submitting, setSubmitting] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<PermissionEntry | null>(null);
  const [revoking, setRevoking] = useState(false);

  const loadData = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [docRes, permsRes] = await Promise.all([
        apiRequest<{ document: DocumentItem }>(`/api/documents/${id}`),
        apiRequest<{ permissions: PermissionEntry[] }>(`/api/documents/${id}/permissions`),
      ]);
      setDoc(docRes.document);
      setPermissions(permsRes.permissions);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load sharing settings');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const trimmed = userQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(() => {
      apiRequest<{ users: RecipientSearchResult[] }>(
        `/api/users/search?q=${encodeURIComponent(trimmed)}`,
      )
        .then((res) => setSearchResults(res.users))
        .catch(() => setSearchResults([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [userQuery]);

  const handleGrantShare = async (e: FormEvent) => {
    e.preventDefault();
    if (!id || !selectedRecipient) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/documents/${id}/permissions`, {
        method: 'POST',
        body: JSON.stringify({
          recipientId: selectedRecipient.id,
          permission: permissionLevel,
        }),
      });
      notify(
        'success',
        `Granted ${permissionLevel} access to ${selectedRecipient.email}`,
      );
      setSelectedRecipient(null);
      setUserQuery('');
      setSearchResults([]);
      await loadData();
    } catch (err) {
      notify('error', err instanceof ApiError ? err.message : 'Failed to grant permission');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRevoke = async () => {
    if (!id || !revokeTarget) return;
    setRevoking(true);
    try {
      await apiRequest(`/api/documents/${id}/permissions/${revokeTarget.recipientId}`, {
        method: 'DELETE',
      });
      notify('success', `Immediately revoked access for ${revokeTarget.recipientEmail}`);
      setRevokeTarget(null);
      await loadData();
    } catch (err) {
      notify('error', err instanceof ApiError ? err.message : 'Failed to revoke access');
    } finally {
      setRevoking(false);
    }
  };

  return (
    <AppShell
      title={doc ? `Manage Sharing — ${doc.originalFilename}` : 'Manage Sharing'}
      subtitle="Owner-only access control with immediate database revocation"
      actions={
        <Link
          to={id ? `/documents/${id}/preview` : '/documents/mine'}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] px-3 py-2 text-xs font-medium text-[var(--tv-text-primary)] hover:border-[var(--tv-accent-primary)] hover:text-[var(--tv-accent-secondary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Document
        </Link>
      }
    >
      {loading ? (
        <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-12 text-center text-sm text-[var(--tv-text-secondary)]">
          Loading owner permissions...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] p-6 text-sm text-[var(--tv-danger)]">
          {error}
        </div>
      ) : (
        <div className="space-y-6">
          <section className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-6 shadow-xs">
            <h2 className="text-base font-semibold text-[var(--tv-text-primary)] flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-[var(--tv-accent-primary)]" />
              Grant or Update Recipient Access
            </h2>
            <p className="mt-1 text-xs text-[var(--tv-text-secondary)]">
              Search for a registered TrustVault user and assign VIEW or DOWNLOAD permission.
            </p>

            <form onSubmit={handleGrantShare} className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="relative">
                  <label htmlFor="recipient-search" className="block text-xs font-medium text-[var(--tv-text-primary)]">
                    1. Search Registered User
                  </label>
                  <div className="relative mt-1.5">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--tv-text-muted)]" />
                    <input
                      id="recipient-search"
                      type="text"
                      value={selectedRecipient ? `${selectedRecipient.displayName} (${selectedRecipient.email})` : userQuery}
                      onChange={(e) => {
                        setSelectedRecipient(null);
                        setUserQuery(e.target.value);
                      }}
                      placeholder="Type at least 2 chars of email or name..."
                      className="w-full rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] py-2 pl-9 pr-3 text-sm text-[var(--tv-text-primary)] placeholder:text-[var(--tv-text-muted)] focus:border-[var(--tv-accent-primary)] focus:outline-none"
                    />
                  </div>
                  {searchResults.length > 0 && !selectedRecipient && (
                    <ul className="absolute z-20 mt-1 w-full rounded-xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] shadow-lg divide-y divide-[var(--tv-border-line)] max-h-52 overflow-auto">
                      {searchResults.map((u) => (
                        <li key={u.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedRecipient(u);
                              setSearchResults([]);
                            }}
                            className="w-full px-4 py-2.5 text-left text-sm hover:bg-[var(--tv-surface-secondary)]"
                          >
                            <p className="font-medium text-[var(--tv-text-primary)]">{u.displayName}</p>
                            <p className="text-xs text-[var(--tv-text-secondary)]">{u.email}</p>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <label htmlFor="permission-select" className="block text-xs font-medium text-[var(--tv-text-primary)]">
                    2. Permission Level
                  </label>
                  <select
                    id="permission-select"
                    value={permissionLevel}
                    onChange={(e) => setPermissionLevel(e.target.value as SharePermission)}
                    className="mt-1.5 w-full rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-3 py-2 text-sm text-[var(--tv-text-primary)] focus:border-[var(--tv-accent-primary)] focus:outline-none"
                  >
                    <option value="VIEW">VIEW — Inline preview only (download blocked)</option>
                    <option value="DOWNLOAD">DOWNLOAD — Preview and file download</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="text-xs text-[var(--tv-text-secondary)] flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5 text-[var(--tv-accent-secondary)]" />
                  Duplicate active shares for the same user are prevented automatically.
                </span>
                <button
                  type="submit"
                  disabled={!selectedRecipient || submitting}
                  className="rounded-lg bg-[var(--tv-accent-primary)] px-4 py-2 text-sm font-semibold text-[var(--tv-bg-main)] hover:bg-[var(--tv-accent-secondary)] disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : 'Confirm Share'}
                </button>
              </div>
            </form>
          </section>

          <section className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] shadow-xs overflow-hidden">
            <div className="border-b border-[var(--tv-border-line)] px-6 py-4">
              <h2 className="text-base font-semibold text-[var(--tv-text-primary)]">
                Access Control List ({permissions.length})
              </h2>
            </div>
            {permissions.length === 0 ? (
              <div className="p-10 text-center text-sm text-[var(--tv-text-secondary)]">
                This document is completely private and has never been shared.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-[var(--tv-border-line)] text-left text-sm">
                  <thead className="bg-[var(--tv-surface-primary)] text-xs font-semibold uppercase tracking-wider text-[var(--tv-text-muted)]">
                    <tr>
                      <th className="px-6 py-3">Recipient</th>
                      <th className="px-6 py-3">Permission</th>
                      <th className="px-6 py-3">Status</th>
                      <th className="px-6 py-3">Updated</th>
                      <th className="px-6 py-3 text-right">Control</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--tv-border-line)]/70">
                    {permissions.map((perm) => (
                      <tr key={perm.id}>
                        <td className="px-6 py-4">
                          <p className="font-medium text-[var(--tv-text-primary)]">{perm.recipientName}</p>
                          <p className="text-xs text-[var(--tv-text-muted)]">{perm.recipientEmail}</p>
                        </td>
                        <td className="px-6 py-4">
                          <PermissionBadge role={perm.permission} />
                        </td>
                        <td className="px-6 py-4">
                          <StatusBadge status={perm.status} />
                        </td>
                        <td className="px-6 py-4 text-xs text-[var(--tv-text-muted)]">
                          {formatDateTime(perm.revokedAt ?? perm.updatedAt)}
                        </td>
                        <td className="px-6 py-4 text-right">
                          {perm.status === 'ACTIVE' ? (
                            <button
                              type="button"
                              onClick={() => setRevokeTarget(perm)}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] px-3 py-1.5 text-xs font-medium text-[var(--tv-danger)] hover:bg-[#382023]"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Revoke Access
                            </button>
                          ) : (
                            <span className="text-xs text-[var(--tv-text-muted)]">Revoked</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke Recipient Access?"
        description={
          revokeTarget
            ? `Immediately revoke ${revokeTarget.recipientEmail}'s access to this document? All subsequent view, download, and metadata requests by this account will be rejected with HTTP 403.`
            : ''
        }
        confirmLabel="Revoke Immediately"
        busy={revoking}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={handleConfirmRevoke}
      />
    </AppShell>
  );
}
