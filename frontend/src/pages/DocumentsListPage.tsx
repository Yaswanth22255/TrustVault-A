import { UploadCloud } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { DocumentListTable } from '../components/DocumentListTable';
import { useToast } from '../context/ToastContext';
import { apiRequest, ApiError } from '../lib/apiClient';
import type { DocumentItem } from '../types/api';

export type DocumentsScope = 'mine' | 'shared-with-me' | 'shared-by-me';

const PAGE_COPY: Record<
  DocumentsScope,
  { title: string; subtitle: string; endpoint: string; emptyTitle: string; emptyDesc: string }
> = {
  mine: {
    title: 'My Documents',
    subtitle: 'Confidential documents owned by you — private by default',
    endpoint: '/api/documents/mine',
    emptyTitle: 'No owned documents found',
    emptyDesc: 'Upload your first confidential document to store it in private storage.',
  },
  'shared-with-me': {
    title: 'Shared With Me',
    subtitle: 'Documents shared with your account by other owners',
    endpoint: '/api/documents/shared-with-me',
    emptyTitle: 'Nothing shared with you',
    emptyDesc: 'When another registered user grants you VIEW or DOWNLOAD access, it appears here.',
  },
  'shared-by-me': {
    title: 'Shared By Me',
    subtitle: 'Owned documents with active external recipient permissions',
    endpoint: '/api/documents/shared-by-me',
    emptyTitle: 'No active shares',
    emptyDesc: 'Documents you share with colleagues appear here for quick permission oversight.',
  },
};

export function DocumentsListPage({ scope }: { scope: DocumentsScope }) {
  const copy = PAGE_COPY[scope];
  const { notify } = useToast();

  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadDocuments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ documents: DocumentItem[] }>(copy.endpoint);
      setDocuments(res.documents);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load documents');
    } finally {
      setLoading(false);
    }
  }, [copy.endpoint]);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/documents/${deleteTarget.id}`, { method: 'DELETE' });
      notify('success', `Deleted "${deleteTarget.originalFilename}" and revoked all active shares`);
      setDeleteTarget(null);
      await loadDocuments();
    } catch (err) {
      notify('error', err instanceof ApiError ? err.message : 'Failed to delete document');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title={copy.title}
      subtitle={copy.subtitle}
      actions={
        <Link
          to="/upload"
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--tv-accent-primary)] px-4 py-2 text-sm font-semibold text-[var(--tv-bg-main)] hover:bg-[var(--tv-accent-secondary)] transition-colors"
        >
          <UploadCloud className="h-4 w-4" />
          Upload Document
        </Link>
      }
    >
      <DocumentListTable
        documents={documents}
        loading={loading}
        error={error}
        emptyTitle={copy.emptyTitle}
        emptyDescription={copy.emptyDesc}
        onRequestDelete={scope !== 'shared-with-me' ? setDeleteTarget : undefined}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Confidential Document?"
        description={
          deleteTarget
            ? `Permanently delete "${deleteTarget.originalFilename}"? All active recipient permissions will be revoked immediately and the file will be removed from private storage. The audit trail will remain preserved.`
            : ''
        }
        confirmLabel="Delete Document"
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </AppShell>
  );
}
