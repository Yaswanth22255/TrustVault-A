import {
  ArrowLeft,
  Download,
  FileWarning,
  Lock,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { PermissionBadge } from '../components/PermissionBadge';
import { apiRequest, ApiError, buildApiUrl } from '../lib/apiClient';
import type { DocumentItem } from '../types/api';
import { formatBytes, formatDateTime } from '../utils/format';

export function DocumentPreviewPage() {
  const { id } = useParams<{ id: string }>();
  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setError(null);
    setTextContent(null);

    apiRequest<{ document: DocumentItem }>(`/api/documents/${id}`)
      .then(async (res) => {
        if (!active) return;
        setDoc(res.document);

        const mime = res.document.mimeType;
        if (
          mime === 'text/plain' ||
          mime === 'text/csv' ||
          mime === 'application/json'
        ) {
          const viewRes = await fetch(buildApiUrl(`/api/documents/${id}/view`), {
            credentials: 'include',
          });
          if (!viewRes.ok) {
            throw new ApiError(viewRes.status, 'PREVIEW_DENIED', 'Access denied while loading content');
          }
          const body = await viewRes.text();
          if (active) setTextContent(body);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Unable to access document');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  const viewUrl = id ? buildApiUrl(`/api/documents/${id}/view`) : '';
  const downloadUrl = id ? buildApiUrl(`/api/documents/${id}/download`) : '';

  return (
    <AppShell
      title={doc ? doc.originalFilename : 'Document Preview'}
      subtitle={
        doc
          ? `Owned by ${doc.ownerName} (${doc.ownerEmail}) • ${formatBytes(doc.sizeBytes)}`
          : 'Authorisation-verified protected document viewer'
      }
      actions={
        <div className="flex items-center gap-2">
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </Link>
          {doc?.canManage && (
            <Link
              to={`/documents/${doc.id}/sharing`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Share2 className="h-3.5 w-3.5" />
              Manage Sharing
            </Link>
          )}
          {doc?.canDownload && (
            <a
              href={downloadUrl}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </a>
          )}
        </div>
      }
    >
      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
          Validating server authorisation and fetching document...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-8 text-center">
          <Lock className="mx-auto h-10 w-10 text-rose-500" />
          <h2 className="mt-3 text-base font-semibold text-rose-900">Access Denied</h2>
          <p className="mt-1 text-sm text-rose-700">{error}</p>
        </div>
      ) : doc ? (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <PermissionBadge role={doc.effectiveRole} />
              <span className="text-xs text-slate-500">
                Type: <strong className="text-slate-800">{doc.mimeType}</strong>
              </span>
              <span className="text-xs text-slate-500">
                Uploaded: <strong className="text-slate-800">{formatDateTime(doc.createdAt)}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              SHA-256: {doc.sha256Checksum.slice(0, 16)}...
            </div>
          </div>

          {!doc.canDownload && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              Your permission is <strong>VIEW ONLY</strong>. Downloading is disabled in the UI and
              strictly blocked by the backend download endpoint.
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            {doc.mimeType === 'application/pdf' ? (
              <iframe
                title={doc.originalFilename}
                src={viewUrl}
                className="h-[72vh] w-full bg-slate-100"
              />
            ) : doc.mimeType.startsWith('image/') ? (
              <div className="flex items-center justify-center bg-slate-100 p-8">
                <img
                  src={viewUrl}
                  alt={doc.originalFilename}
                  className="max-h-[70vh] rounded-lg shadow-sm"
                />
              </div>
            ) : textContent !== null ? (
              <pre className="max-h-[70vh] overflow-auto p-6 text-xs sm:text-sm text-slate-800 font-mono whitespace-pre-wrap leading-relaxed bg-slate-50">
                {textContent}
              </pre>
            ) : (
              <div className="p-12 text-center">
                <FileWarning className="mx-auto h-10 w-10 text-slate-400" />
                <p className="mt-3 text-sm font-semibold text-slate-900">
                  Binary Office Document ({doc.mimeType})
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {doc.canDownload
                    ? 'Use the Download button above to open this document locally.'
                    : 'Inline preview is unavailable for this file format and your VIEW permission does not allow downloading.'}
                </p>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
