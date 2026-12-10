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
import { buildApiUrl } from '../lib/apiClient';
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
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');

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
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by filename or owner..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>
        <select
          aria-label="Filter by file type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-600 focus:outline-none"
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
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
          Loading encrypted document index...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <Lock className="mx-auto h-10 w-10 text-slate-300" />
          <h3 className="mt-3 text-sm font-semibold text-slate-900">{emptyTitle}</h3>
          <p className="mt-1 text-sm text-slate-500">{emptyDescription}</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50/80 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Document</th>
                  <th className="px-5 py-3.5">Owner</th>
                  <th className="px-5 py-3.5">Permission</th>
                  <th className="px-5 py-3.5">Sharing</th>
                  <th className="px-5 py-3.5">Uploaded</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900 max-w-xs">
                            {doc.originalFilename}
                          </p>
                          <p className="text-xs text-slate-500">
                            {doc.mimeType} &bull; {formatBytes(doc.sizeBytes)}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-slate-700">
                      <p className="font-medium text-slate-900">{doc.ownerName}</p>
                      <p className="text-xs text-slate-500">{doc.ownerEmail}</p>
                    </td>
                    <td className="px-5 py-4">
                      <PermissionBadge role={doc.effectiveRole} />
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-600">
                      {doc.canManage ? (
                        doc.activeShareCount > 0 ? (
                          <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 font-medium text-blue-700">
                            Shared ({doc.activeShareCount})
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600">
                            Private
                          </span>
                        )
                      ) : (
                        <span className="text-slate-500">Shared with you</span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTime(doc.createdAt)}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          to={`/documents/${doc.id}/preview`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </Link>
                        {doc.canDownload && (
                          <a
                            href={buildApiUrl(`/api/documents/${doc.id}/download`)}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download
                          </a>
                        )}
                        {doc.canManage && (
                          <>
                            <Link
                              to={`/documents/${doc.id}/sharing`}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Share2 className="h-3.5 w-3.5" />
                              Share
                            </Link>
                            {onRequestDelete && (
                              <button
                                type="button"
                                onClick={() => onRequestDelete(doc)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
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
