import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocumentListTable } from '../components/DocumentListTable';
import { AuditActionBadge, PermissionBadge } from '../components/PermissionBadge';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { ApiError, downloadProtectedDocument } from '../lib/apiClient';
import { getEventIntegrityBadge } from '../pages/AuditExplorerPage';
import { LandingPage } from '../pages/LandingPage';
import type { DocumentItem } from '../types/api';

function makeDoc(overrides: Partial<DocumentItem> = {}): DocumentItem {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    originalFilename: 'confidential-brief.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 4096,
    sha256Checksum: 'a'.repeat(64),
    ownerId: '00000000-0000-4000-8000-000000000010',
    ownerEmail: 'owner@trustvault.test',
    ownerName: 'Vault Owner',
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    effectiveRole: 'OWNER',
    canView: true,
    canDownload: true,
    canManage: true,
    activeShareCount: 1,
    ...overrides,
  };
}

describe('F-08 & F-09 — Frontend Permission UI, Safe Downloads & Audit Highlighting', () => {
  const originalFetch = globalThis.fetch;
  const originalDocument = (globalThis as { document?: unknown }).document;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = originalDocument;
    }
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it('renders accurate PermissionBadge and AuditActionBadge variants including ADMIN governance states', () => {
    const html = renderToStaticMarkup(
      <div>
        <PermissionBadge role="OWNER" />
        <PermissionBadge role="ADMIN" />
        <PermissionBadge role="VIEW" />
        <PermissionBadge role="DOWNLOAD" />
        <AuditActionBadge action="ADMIN_INSPECT" />
        <AuditActionBadge action="LOGIN" />
        <AuditActionBadge action="DELETE" />
      </div>,
    );

    expect(html).toContain('Owner');
    expect(html).toContain('Admin Manager');
    expect(html).toContain('View Only');
    expect(html).toContain('View &amp; Download');
    expect(html).toContain('ADMIN_INSPECT');
    expect(html).toContain('LOGIN');
    expect(html).toContain('DELETE');
  });

  it('renders permission-aware actions in DocumentListTable for OWNER, VIEW, DOWNLOAD, and ADMIN', () => {
    const viewOnlyHtml = renderToStaticMarkup(
      <MemoryRouter>
        <ToastProvider>
          <DocumentListTable
            documents={[
              makeDoc({
                effectiveRole: 'VIEW',
                canView: true,
                canDownload: false,
                canManage: false,
              }),
            ]}
            loading={false}
            error={null}
            emptyTitle="Empty"
            emptyDescription="None"
          />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(viewOnlyHtml).toContain('/preview');
    expect(viewOnlyHtml).not.toContain('>Download<');
    expect(viewOnlyHtml).not.toContain('/sharing');
    expect(viewOnlyHtml).not.toContain('>Delete<');

    const adminGovOnlyHtml = renderToStaticMarkup(
      <MemoryRouter>
        <ToastProvider>
          <DocumentListTable
            documents={[
              makeDoc({
                effectiveRole: 'ADMIN',
                canView: false,
                canDownload: false,
                canManage: true,
              }),
            ]}
            loading={false}
            error={null}
            emptyTitle="Empty"
            emptyDescription="None"
            onRequestDelete={() => {}}
          />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(adminGovOnlyHtml).not.toContain('/preview');
    expect(adminGovOnlyHtml).not.toContain('>Download<');
    expect(adminGovOnlyHtml).toContain('/sharing');
    expect(adminGovOnlyHtml).toContain('Delete');
  });

  it('renders the LandingPage cleanly without unauthenticated session data', () => {
    const landingHtml = renderToStaticMarkup(
      <AuthProvider>
        <MemoryRouter>
          <LandingPage />
        </MemoryRouter>
      </AuthProvider>,
    );
    expect(landingHtml).toContain('TrustVault');
  });

  it('highlights only the tampered and downstream broken entries in getEventIntegrityBadge (F-08)', () => {
    const brokenVerification = {
      valid: false,
      checkedEvents: 5,
      totalEvents: 5,
      headHash: 'b'.repeat(64),
      firstInvalidSeq: 3,
      reason: 'Tampering detected at seq 3',
    };

    expect(getEventIntegrityBadge(2, brokenVerification).label).toBe('Chained');
    expect(getEventIntegrityBadge(3, brokenVerification).label).toBe('Tampered');
    expect(getEventIntegrityBadge(4, brokenVerification).label).toBe('Chain Broken');

    const validVerification = {
      valid: true,
      checkedEvents: 5,
      totalEvents: 5,
      headHash: 'c'.repeat(64),
      firstInvalidSeq: null,
      reason: null,
    };
    expect(getEventIntegrityBadge(3, validVerification).label).toBe('Chained');
  });

  it('throws structured ApiError on revoked download (403) and triggers safe blob download on 200 (F-08)', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: async () => ({
        error: {
          code: 'FORBIDDEN',
          message: 'Access to this document has been revoked',
        },
      }),
    } as Response);

    const errPromise = downloadProtectedDocument('doc-123', 'report.pdf');
    await expect(errPromise).rejects.toBeInstanceOf(ApiError);
    await expect(errPromise).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN',
      message: 'Access to this document has been revoked',
    });

    const clickedAnchors: Array<{ href: string; download: string }> = [];
    const fakeAnchor = {
      href: '',
      download: '',
      style: { display: '' },
      click: () => {
        clickedAnchors.push({ href: fakeAnchor.href, download: fakeAnchor.download });
      },
    };
    (globalThis as { document?: unknown }).document = {
      createElement: () => fakeAnchor,
      body: {
        appendChild: () => {},
        removeChild: () => {},
      },
    };
    URL.createObjectURL = vi.fn(() => 'blob:trustvault-test-url');
    URL.revokeObjectURL = vi.fn();

    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({
        'content-disposition': 'attachment; filename="audit-proof.pdf"',
      }),
      blob: async () => new Blob(['pdf-bytes'], { type: 'application/pdf' }),
    } as Response);

    await downloadProtectedDocument('doc-456', 'fallback.pdf');
    expect(clickedAnchors).toEqual([
      { href: 'blob:trustvault-test-url', download: 'audit-proof.pdf' },
    ]);
  });
});
