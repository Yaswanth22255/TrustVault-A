import { CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AppShell } from '../components/AppShell';
import { AuditActionBadge } from '../components/PermissionBadge';
import { useToast } from '../context/ToastContext';
import { apiRequest, ApiError } from '../lib/apiClient';
import type { AuditAction, AuditChainVerification, AuditEventItem } from '../types/api';
import { formatDateTime } from '../utils/format';

const ACTIONS: AuditAction[] = ['LOGIN', 'UPLOAD', 'SHARE', 'REVOKE', 'VIEW', 'DOWNLOAD', 'DELETE'];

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

      const [eventsRes, verifyRes] = await Promise.all([
        apiRequest<{ events: AuditEventItem[] }>(`/api/audit/events?${qs.toString()}`),
        apiRequest<{ verification: AuditChainVerification }>('/api/audit/verify'),
      ]);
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
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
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
                ? 'border-emerald-200 bg-emerald-50/70'
                : 'border-rose-300 bg-rose-50'
            }`}
          >
            <div className="flex items-start gap-3">
              {verification.valid ? (
                <CheckCircle2 className="h-6 w-6 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert className="h-6 w-6 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div>
                <h2
                  className={`text-sm font-semibold ${
                    verification.valid ? 'text-emerald-950' : 'text-rose-950'
                  }`}
                >
                  {verification.valid
                    ? 'Cryptographic Hash Chain Verified Intact'
                    : 'Audit Chain Integrity Failure Detected'}
                </h2>
                <p
                  className={`mt-0.5 text-xs ${
                    verification.valid ? 'text-emerald-800' : 'text-rose-800'
                  }`}
                >
                  {verification.valid
                    ? `${verification.checkedEvents} of ${verification.totalEvents} sequential events validated with zero breaks.`
                    : `${verification.reason} (first invalid seq: ${verification.firstInvalidSeq})`}
                </p>
              </div>
            </div>
            <div className="text-right font-mono text-[11px] text-slate-600">
              <p className="uppercase text-slate-400">Head SHA-256</p>
              <p className="break-all max-w-xs">{verification.headHash}</p>
            </div>
          </div>
        )}

        <form
          onSubmit={handleFilterSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          <div>
            <label htmlFor="audit-action" className="block text-xs font-medium text-slate-600">
              Action
            </label>
            <select
              id="audit-action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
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
            <label htmlFor="audit-doc-id" className="block text-xs font-medium text-slate-600">
              Document UUID
            </label>
            <input
              id="audit-doc-id"
              type="text"
              value={documentIdFilter}
              onChange={(e) => setDocumentIdFilter(e.target.value)}
              placeholder="Optional UUID"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="audit-user-id" className="block text-xs font-medium text-slate-600">
              Actor/Target UUID
            </label>
            <input
              id="audit-user-id"
              type="text"
              value={userIdFilter}
              onChange={(e) => setUserIdFilter(e.target.value)}
              placeholder="Optional UUID"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="audit-from" className="block text-xs font-medium text-slate-600">
              From Date (UTC)
            </label>
            <input
              id="audit-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="audit-to" className="block text-xs font-medium text-slate-600">
              To Date (UTC)
            </label>
            <input
              id="audit-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>
        </form>

        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
            Loading audit events...
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
            {error}
          </div>
        ) : events.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
            No matching audit events found for your filter criteria.
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 font-semibold uppercase tracking-wider text-slate-500">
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
                <tbody className="divide-y divide-slate-100">
                  {events.map((ev) => (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5 font-mono text-slate-500">#{ev.seq}</td>
                      <td className="px-4 py-3.5">
                        <AuditActionBadge action={ev.action} />
                      </td>
                      <td className="px-4 py-3.5 text-slate-800">
                        <p className="font-medium">{ev.actorName ?? 'System'}</p>
                        <p className="text-[11px] text-slate-500">{ev.actorEmail ?? ev.actorId ?? '—'}</p>
                      </td>
                      <td className="px-4 py-3.5 text-slate-800">
                        {ev.documentFilename ? (
                          <>
                            <p className="font-medium">{ev.documentFilename}</p>
                            <p className="font-mono text-[10px] text-slate-400">
                              {ev.documentId?.slice(0, 12)}...
                            </p>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">
                        {ev.targetEmail ?? ev.targetUserId ?? '—'}
                      </td>
                      <td className="px-4 py-3.5 text-slate-500 whitespace-nowrap">
                        {formatDateTime(ev.createdAt)}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            verification?.valid
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {verification?.valid ? 'Chained' : 'Check Chain'}
                        </span>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                          {ev.eventHash.slice(0, 14)}...
                        </p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
