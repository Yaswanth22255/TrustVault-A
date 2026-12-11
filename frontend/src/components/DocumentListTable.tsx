import {
  Download,
  Eye,
  FileText,
  Lock,
  Search,
  Share2,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useToast } from '../context/ToastContext';
import { ApiError, downloadProtectedDocument } from '../lib/apiClient';
import type { DocumentItem } from '../types/api';
import { formatBytes, formatDateTime } from '../utils/format';
import { PermissionBadge } from './PermissionBadge';

interface DocumentListTableProps {
  documents: DocumentItem[];
  loading: boolean;
  error: string | null;
  emptyTitle: string;
  emptyDescription: string;
  onRequestDelete?: (doc: DocumentItem) => void;
}

export function DocumentListTable({
  documents,
  loading,
  error,
  emptyTitle,
  emptyDescription,
  onRequestDelete,
}: DocumentListTableProps) {
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const handleDownload = async (doc: DocumentItem) => {
    setDownloadingId(doc.id);
    try {
      await downloadProtectedDocument(doc.id, doc.originalFilename);
    } catch (err) {
      notify('error', err instanceof ApiError ? err.message : 'Unable to download document');
    } finally {
      setDownloadingId(null);
    }
  };

  const mimeOptions = useMemo(() => {
    const set = new Set(documents.map((d) => d.mimeType));
    return Array.from(set).sort();
  }, [documents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((doc) => {
      if (typeFilter !== 'ALL' && doc.mimeType !== typeFilter) return false;
      if (!q) return true;
      return (
        doc.originalFilename.toLowerCase().includes(q) ||
        doc.ownerEmail.toLowerCase().includes(q) ||
        doc.ownerName.toLowerCase().includes(q)
      );
    });
  }, [documents, search, typeFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--tv-text-muted)]" />
          <input
            id="documents-filter-search"
            name="search"
            aria-label="Filter documents by filename or owner"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by filename or owner..."
            className="w-full rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] py-2 pl-9 pr-3 text-sm text-[var(--tv-text-primary)] placeholder:text-[var(--tv-text-muted)] focus:border-[var(--tv-accent-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--tv-accent-primary)]/20"
          />
        </div>
        <select
          id="documents-filter-type"
          name="fileType"
          aria-label="Filter by file type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-3 py-2 text-sm text-[var(--tv-text-primary)] focus:border-[var(--tv-accent-primary)] focus:outline-none"
        >
          <option value="ALL">All File Types</option>
          {mimeOptions.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-12 text-center text-sm text-[var(--tv-text-secondary)]">
          Loading encrypted document index...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] p-6 text-sm text-[var(--tv-danger)]">
          {error}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-12 text-center">
          <Lock className="mx-auto h-10 w-10 text-[var(--tv-text-muted)]" />
          <h3 className="mt-3 text-sm font-semibold text-[var(--tv-text-primary)]">{emptyTitle}</h3>
          <p className="mt-1 text-sm text-[var(--tv-text-secondary)]">{emptyDescription}</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[var(--tv-border-line)] text-left text-sm">
              <thead className="bg-[var(--tv-surface-primary)] text-xs font-semibold uppercase tracking-wider text-[var(--tv-text-muted)]">
                <tr>
                  <th className="px-5 py-3.5">Document</th>
                  <th className="px-5 py-3.5">Owner</th>
                  <th className="px-5 py-3.5">Permission</th>
                  <th className="px-5 py-3.5">Sharing</th>
                  <th className="px-5 py-3.5">Uploaded</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--tv-border-line)]/70">
                {filtered.map((doc) => (
                  <tr key={doc.id} className="hover:bg-[var(--tv-surface-primary)]/60 transition-colors">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] text-[var(--tv-accent-secondary)]">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-[var(--tv-text-primary)] max-w-xs">
                            {doc.originalFilename}
                          </p>
                          <p className="text-xs text-[var(--tv-text-muted)]">
                            {doc.mimeType} &bull; {formatBytes(doc.sizeBytes)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-[var(--tv-text-secondary)]">
                      <p className="font-medium text-[var(--tv-text-primary)]">{doc.ownerName}</p>
                      <p className="text-xs text-[var(--tv-text-muted)]">{doc.ownerEmail}</p>
                    </td>
                    <td className="px-5 py-4">
                      <PermissionBadge role={doc.effectiveRole} />
                    </td>
                    <td className="px-5 py-4 text-xs text-[var(--tv-text-secondary)]">
                      {doc.canManage ? (
                        doc.activeShareCount > 0 ? (
                          <span className="inline-flex items-center rounded-full border border-[var(--tv-info-border)] bg-[var(--tv-info-bg)] px-2.5 py-0.5 font-medium text-[var(--tv-accent-secondary)]">
                            Shared ({doc.activeShareCount})
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-2.5 py-0.5 font-medium text-[var(--tv-text-secondary)]">
                            Private
                          </span>
                        )
                      ) : (
                        <span className="text-[var(--tv-text-muted)]">Shared with you</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-xs text-[var(--tv-text-muted)] whitespace-nowrap">
                      {formatDateTime(doc.createdAt)}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-2">
                        {doc.canView && (
                          <Link
                            to={`/documents/${doc.id}/preview`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--tv-text-primary)] hover:border-[var(--tv-accent-primary)] hover:text-[var(--tv-accent-secondary)]"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            View
                          </Link>
                        )}
                        {doc.canDownload && (
                          <button
                            type="button"
                            disabled={downloadingId === doc.id}
                            onClick={() => void handleDownload(doc)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--tv-accent-primary)]/40 bg-[var(--tv-accent-primary)]/15 px-2.5 py-1.5 text-xs font-medium text-[var(--tv-accent-secondary)] hover:bg-[var(--tv-accent-primary)]/25 disabled:opacity-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            {downloadingId === doc.id ? 'Downloading...' : 'Download'}
                          </button>
                        )}
                        {doc.canManage && (
                          <>
                            <Link
                              to={`/documents/${doc.id}/sharing`}
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--tv-text-primary)] hover:border-[var(--tv-accent-primary)] hover:text-[var(--tv-accent-secondary)]"
                            >
                              <Share2 className="h-3.5 w-3.5" />
                              Share
                            </Link>
                            {onRequestDelete && (
                              <button
                                type="button"
                                onClick={() => onRequestDelete(doc)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--tv-danger)] hover:bg-[#382023]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Delete
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
