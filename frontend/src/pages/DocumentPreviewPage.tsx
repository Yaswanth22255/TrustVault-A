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
import { useToast } from '../context/ToastContext';
import {
  apiRequest,
  ApiError,
  buildApiUrl,
  downloadProtectedDocument,
} from '../lib/apiClient';
import type { DocumentItem } from '../types/api';
import { formatBytes, formatDateTime } from '../utils/format';

interface LoadedPreviewPayload {
  document: DocumentItem;
  textContent: string | null;
}

// Coalesce back-to-back StrictMode development double-mounts while always expiring immediately after settle
const inFlightPreviewLoads = new Map<string, Promise<LoadedPreviewPayload>>();

function loadDocumentPreview(documentId: string): Promise<LoadedPreviewPayload> {
  const existing = inFlightPreviewLoads.get(documentId);
  if (existing) return existing;

  const task = (async (): Promise<LoadedPreviewPayload> => {
    const res = await apiRequest<{ document: DocumentItem }>(`/api/documents/${documentId}`);
    const mime = res.document.mimeType;
    let textContent: string | null = null;
    if (
      res.document.canView &&
      (mime === 'text/plain' || mime === 'text/csv' || mime === 'application/json')
    ) {
      const viewRes = await fetch(buildApiUrl(`/api/documents/${documentId}/view`), {
        credentials: 'include',
      });
      if (!viewRes.ok) {
        throw new ApiError(viewRes.status, 'PREVIEW_DENIED', 'Access denied while loading content');
      }
      textContent = await viewRes.text();
    }
    return { document: res.document, textContent };
  })().finally(() => {
    setTimeout(() => {
      if (inFlightPreviewLoads.get(documentId) === task) {
        inFlightPreviewLoads.delete(documentId);
      }
    }, 100);
  });

  inFlightPreviewLoads.set(documentId, task);
  return task;
}

export function DocumentPreviewPage() {
  const { id } = useParams<{ id: string }>();
  const { notify } = useToast();
  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setError(null);
    setTextContent(null);

    loadDocumentPreview(id)
      .then((payload) => {
        if (!active) return;
        setDoc(payload.document);
        setTextContent(payload.textContent);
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

  const handleDownload = async () => {
    if (!doc) return;
    setDownloading(true);
    try {
      await downloadProtectedDocument(doc.id, doc.originalFilename);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to download document';
      notify('error', msg);
      if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
        setError(msg);
      }
    } finally {
      setDownloading(false);
    }
  };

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
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] px-3 py-2 text-xs font-medium text-[var(--tv-text-primary)] hover:border-[var(--tv-accent-primary)] hover:text-[var(--tv-accent-secondary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </Link>
          {doc?.canManage && (
            <Link
              to={`/documents/${doc.id}/sharing`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] px-3 py-2 text-xs font-medium text-[var(--tv-text-primary)] hover:border-[var(--tv-accent-primary)] hover:text-[var(--tv-accent-secondary)]"
            >
              <Share2 className="h-3.5 w-3.5" />
              Manage Sharing
            </Link>
          )}
          {doc?.canDownload && (
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--tv-accent-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--tv-bg-main)] hover:bg-[var(--tv-accent-secondary)] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {downloading ? 'Downloading...' : 'Download'}
            </button>
          )}
        </div>
      }
    >
      {loading ? (
        <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-12 text-center text-sm text-[var(--tv-text-secondary)]">
          Validating server authorisation and fetching document...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] p-8 text-center">
          <Lock className="mx-auto h-10 w-10 text-[var(--tv-danger)]" />
          <h2 className="mt-3 text-base font-semibold text-[var(--tv-text-primary)]">Access Denied</h2>
          <p className="mt-1 text-sm text-[var(--tv-danger)]">{error}</p>
        </div>
      ) : doc ? (
        <div className="space-y-6">
          <div className="rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <PermissionBadge role={doc.effectiveRole} />
              <span className="text-xs text-[var(--tv-text-secondary)]">
                Type: <strong className="text-[var(--tv-text-primary)]">{doc.mimeType}</strong>
              </span>
              <span className="text-xs text-[var(--tv-text-secondary)]">
                Uploaded: <strong className="text-[var(--tv-text-primary)]">{formatDateTime(doc.createdAt)}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-[var(--tv-text-muted)] font-mono">
              <ShieldCheck className="h-4 w-4 text-[var(--tv-success)] shrink-0" />
              SHA-256: {doc.sha256Checksum.slice(0, 16)}...
            </div>
          </div>

          {!doc.canDownload && (
            <div className="rounded-xl border border-[var(--tv-warning-border)] bg-[var(--tv-warning-bg)] px-4 py-3 text-xs text-[var(--tv-warning)]">
              Your permission is <strong>VIEW ONLY</strong>. Downloading is disabled in the UI and
              strictly blocked by the backend download endpoint.
            </div>
          )}

          <div className="overflow-hidden rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] shadow-xs">
            {doc.mimeType === 'application/pdf' ? (
              <iframe
                title={doc.originalFilename}
                src={viewUrl}
                className="h-[72vh] w-full bg-[var(--tv-surface-primary)]"
              />
            ) : doc.mimeType.startsWith('image/') ? (
              <div className="flex items-center justify-center bg-[var(--tv-surface-primary)] p-8">
                <img
                  src={viewUrl}
                  alt={doc.originalFilename}
                  className="max-h-[70vh] rounded-lg shadow-sm"
                />
              </div>
            ) : textContent !== null ? (
              <pre className="max-h-[70vh] overflow-auto p-6 text-xs sm:text-sm text-[var(--tv-text-primary)] font-mono whitespace-pre-wrap leading-relaxed bg-[var(--tv-surface-primary)]">
                {textContent}
              </pre>
            ) : (
              <div className="p-12 text-center">
                <FileWarning className="mx-auto h-10 w-10 text-[var(--tv-text-muted)]" />
                <p className="mt-3 text-sm font-semibold text-[var(--tv-text-primary)]">
                  Binary Office Document ({doc.mimeType})
                </p>
                <p className="mt-1 text-xs text-[var(--tv-text-secondary)]">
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
