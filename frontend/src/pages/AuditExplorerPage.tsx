import { CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AppShell } from '../components/AppShell';
import { AuditActionBadge } from '../components/PermissionBadge';
import { useToast } from '../context/ToastContext';
import { apiRequest, ApiError } from '../lib/apiClient';
import type { AuditAction, AuditChainVerification, AuditEventItem } from '../types/api';
import { formatDateTime } from '../utils/format';

const ACTIONS: AuditAction[] = [
  'LOGIN',
  'UPLOAD',
  'SHARE',
  'REVOKE',
  'VIEW',
  'DOWNLOAD',
  'DELETE',
  'ADMIN_INSPECT',
];

export function getEventIntegrityBadge(
  seq: number,
  verification: AuditChainVerification | null,
): {
  label: string;
  badgeClass: string;
  rowClass: string;
} {
  if (!verification) {
    return {
      label: 'Pending',
      badgeClass:
        'border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] text-[var(--tv-text-muted)]',
      rowClass: 'hover:bg-[var(--tv-surface-primary)]/60',
    };
  }
  if (verification.valid) {
    return {
      label: 'Chained',
      badgeClass:
        'border-[var(--tv-success-border)] bg-[var(--tv-success-bg)] text-[var(--tv-success)]',
      rowClass: 'hover:bg-[var(--tv-surface-primary)]/60',
    };
  }
  if (verification.firstInvalidSeq !== null && seq === verification.firstInvalidSeq) {
    return {
      label: 'Tampered',
      badgeClass:
        'border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] text-[var(--tv-danger)] font-semibold',
      rowClass: 'bg-[var(--tv-danger-bg)]/45 hover:bg-[var(--tv-danger-bg)]/60',
    };
  }
  if (verification.firstInvalidSeq !== null && seq > verification.firstInvalidSeq) {
    return {
      label: 'Chain Broken',
      badgeClass:
        'border-[var(--tv-warning-border)] bg-[var(--tv-warning-bg)] text-[var(--tv-warning)]',
      rowClass: 'hover:bg-[var(--tv-surface-primary)]/60',
    };
  }
  return {
    label: 'Chained',
    badgeClass:
      'border-[var(--tv-success-border)] bg-[var(--tv-success-bg)] text-[var(--tv-success)]',
    rowClass: 'hover:bg-[var(--tv-surface-primary)]/60',
  };
}

export function AuditExplorerPage() {
  const { notify } = useToast();

  const [events, setEvents] = useState<AuditEventItem[]>([]);
  const [verification, setVerification] = useState<AuditChainVerification | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [actionFilter, setActionFilter] = useState('');
  const [documentIdFilter, setDocumentIdFilter] = useState('');
  const [userIdFilter, setUserIdFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const fetchAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (actionFilter) qs.set('action', actionFilter);
      if (documentIdFilter.trim()) qs.set('documentId', documentIdFilter.trim());
      if (userIdFilter.trim()) qs.set('userId', userIdFilter.trim());
      if (fromDate) qs.set('fromDate', new Date(`${fromDate}T00:00:00.000Z`).toISOString());
      if (toDate) qs.set('toDate', new Date(`${toDate}T23:59:59.999Z`).toISOString());

      const eventsRes = await apiRequest<{ events: AuditEventItem[] }>(`/api/audit/events?${qs.toString()}`);
      const verifyRes = await apiRequest<{ verification: AuditChainVerification }>('/api/audit/verify');
      setEvents(eventsRes.events);
      setVerification(verifyRes.verification);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load audit trail');
    } finally {
      setLoading(false);
    }
  }, [actionFilter, documentIdFilter, userIdFilter, fromDate, toDate]);

  useEffect(() => {
    void fetchAudit();
  }, [fetchAudit]);

  const handleVerifyChain = async () => {
    setVerifying(true);
    try {
      const res = await apiRequest<{ verification: AuditChainVerification }>('/api/audit/verify');
      setVerification(res.verification);
      if (res.verification.valid) {
        notify('success', `Verified ${res.verification.checkedEvents} chained audit events`);
      } else {
        notify('error', res.verification.reason ?? 'Audit chain tampering detected');
      }
    } catch (err) {
      notify('error', err instanceof ApiError ? err.message : 'Verification failed');
    } finally {
      setVerifying(false);
    }
  };

  const handleFilterSubmit = (e: FormEvent) => {
    e.preventDefault();
    void fetchAudit();
  };

  return (
    <AppShell
      title="Audit Explorer"
      subtitle="Append-only, SHA-256 hash-chained security ledger (no edits or deletions permitted)"
      actions={
        <button
          type="button"
          onClick={handleVerifyChain}
          disabled={verifying}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--tv-accent-primary)] px-4 py-2 text-sm font-semibold text-[var(--tv-bg-main)] hover:bg-[var(--tv-accent-secondary)] disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${verifying ? 'animate-spin' : ''}`} />
          Verify Hash Chain
        </button>
      }
    >
      <div className="space-y-6">
        {verification && (
          <div
            className={`rounded-2xl border p-5 flex flex-wrap items-center justify-between gap-4 ${
              verification.valid
                ? 'border-[var(--tv-success-border)] bg-[var(--tv-success-bg)]'
                : 'border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)]'
            }`}
          >
            <div className="flex items-start gap-3">
              {verification.valid ? (
                <CheckCircle2 className="h-6 w-6 text-[var(--tv-success)] shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="h-6 w-6 text-[var(--tv-danger)] shrink-0 mt-0.5" />
              )}
              <div>
                <h2
                  className={`text-sm font-semibold ${
                    verification.valid ? 'text-[var(--tv-text-primary)]' : 'text-[var(--tv-danger)]'
                  }`}
                >
                  {verification.valid
                    ? 'Cryptographic Hash Chain Verified Intact'
                    : 'Audit Chain Integrity Failure Detected'}
                </h2>
                <p
                  className={`mt-0.5 text-xs ${
                    verification.valid ? 'text-[var(--tv-success)]' : 'text-[var(--tv-danger)]'
                  }`}
                >
                  {verification.valid
                    ? `${verification.checkedEvents} of ${verification.totalEvents} sequential events validated with zero breaks.`
                    : `${verification.reason} (first invalid seq: ${verification.firstInvalidSeq})`}
                </p>
              </div>
            </div>
            <div className="text-right font-mono text-[11px] text-[var(--tv-text-secondary)]">
              <p className="uppercase text-[var(--tv-text-muted)]">Head SHA-256</p>
              <p className="break-all max-w-xs">{verification.headHash}</p>
            </div>
          </div>
        )}

        <form
          onSubmit={handleFilterSubmit}
          className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-5 shadow-xs grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          <div>
            <label htmlFor="audit-action" className="block text-xs font-medium text-[var(--tv-text-secondary)]">
              Action
            </label>
            <select
              id="audit-action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-3 py-2 text-xs text-[var(--tv-text-primary)]"
            >
              <option value="">All Actions</option>
              {ACTIONS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="audit-doc-id" className="block text-xs font-medium text-[var(--tv-text-secondary)]">
              Document UUID
            </label>
            <input
              id="audit-doc-id"
              type="text"
              value={documentIdFilter}
              onChange={(e) => setDocumentIdFilter(e.target.value)}
              placeholder="Optional UUID"
              className="mt-1 w-full rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-3 py-2 text-xs text-[var(--tv-text-primary)] placeholder:text-[var(--tv-text-muted)]"
            />
          </div>

          <div>
            <label htmlFor="audit-user-id" className="block text-xs font-medium text-[var(--tv-text-secondary)]">
              Actor/Target UUID
            </label>
            <input
              id="audit-user-id"
              type="text"
              value={userIdFilter}
              onChange={(e) => setUserIdFilter(e.target.value)}
              placeholder="Optional UUID"
              className="mt-1 w-full rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-3 py-2 text-xs text-[var(--tv-text-primary)] placeholder:text-[var(--tv-text-muted)]"
            />
          </div>

          <div>
            <label htmlFor="audit-from" className="block text-xs font-medium text-[var(--tv-text-secondary)]">
              From Date (UTC)
            </label>
            <input
              id="audit-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-3 py-2 text-xs text-[var(--tv-text-primary)]"
            />
          </div>

          <div>
            <label htmlFor="audit-to" className="block text-xs font-medium text-[var(--tv-text-secondary)]">
              To Date (UTC)
            </label>
            <input
              id="audit-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-3 py-2 text-xs text-[var(--tv-text-primary)]"
            />
          </div>
        </form>

        {loading ? (
          <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-12 text-center text-sm text-[var(--tv-text-secondary)]">
            Loading audit events...
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] p-6 text-sm text-[var(--tv-danger)]">
            {error}
          </div>
        ) : events.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-12 text-center text-sm text-[var(--tv-text-secondary)]">
            No matching audit events found for your filter criteria.
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] shadow-xs">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[var(--tv-border-line)] text-left text-xs">
                <thead className="bg-[var(--tv-surface-primary)] font-semibold uppercase tracking-wider text-[var(--tv-text-muted)]">
                  <tr>
                    <th className="px-4 py-3.5">Seq</th>
                    <th className="px-4 py-3.5">Action</th>
                    <th className="px-4 py-3.5">Actor</th>
                    <th className="px-4 py-3.5">Document</th>
                    <th className="px-4 py-3.5">Target Recipient</th>
                    <th className="px-4 py-3.5">UTC Timestamp</th>
                    <th className="px-4 py-3.5">Event Integrity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--tv-border-line)]/70">
                  {events.map((ev) => {
                    const integrity = getEventIntegrityBadge(ev.seq, verification);
                    return (
                    <tr key={ev.id} className={integrity.rowClass}>
                      <td className="px-4 py-3.5 font-mono text-[var(--tv-text-muted)]">#{ev.seq}</td>
                      <td className="px-4 py-3.5">
                        <AuditActionBadge action={ev.action} />
                      </td>
                      <td className="px-4 py-3.5 text-[var(--tv-text-primary)]">
                        <p className="font-medium">{ev.actorName ?? 'System'}</p>
                        <p className="text-[11px] text-[var(--tv-text-muted)]">{ev.actorEmail ?? ev.actorId ?? '—'}</p>
                      </td>
                      <td className="px-4 py-3.5 text-[var(--tv-text-primary)]">
                        {ev.documentFilename ? (
                          <>
                            <p className="font-medium">{ev.documentFilename}</p>
                            <p className="font-mono text-[10px] text-[var(--tv-text-muted)]">
                              {ev.documentId?.slice(0, 12)}...
                            </p>
                          </>
                        ) : (
                          <span className="text-[var(--tv-text-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-[var(--tv-text-secondary)]">
                        {ev.targetEmail ?? ev.targetUserId ?? '—'}
                      </td>
                      <td className="px-4 py-3.5 text-[var(--tv-text-muted)] whitespace-nowrap">
                        {formatDateTime(ev.createdAt)}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${integrity.badgeClass}`}
                        >
                          {integrity.label}
                        </span>
                        <p className="mt-0.5 font-mono text-[10px] text-[var(--tv-text-muted)]">
                          {ev.eventHash.slice(0, 14)}...
                        </p>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
