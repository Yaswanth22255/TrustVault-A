import { Eye, Download, Shield, Ban, CheckCircle2 } from 'lucide-react';
import type { AuditAction, SharePermission } from '../types/api';

export function PermissionBadge({ role }: { role: 'OWNER' | 'ADMIN' | SharePermission }) {
  if (role === 'OWNER') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--tv-accent-primary)]/40 bg-[var(--tv-accent-primary)]/15 px-2.5 py-0.5 text-xs font-medium text-[var(--tv-accent-secondary)]">
        <Shield className="w-3 h-3" />
        Owner
      </span>
    );
  }
  if (role === 'ADMIN') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--tv-warning-border)] bg-[var(--tv-warning-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--tv-warning)]">
        <Shield className="w-3 h-3" />
        Admin Manager
      </span>
    );
  }
  if (role === 'DOWNLOAD') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--tv-info-border)] bg-[var(--tv-info-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--tv-info)]">
        <Download className="w-3 h-3" />
        View &amp; Download
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--tv-warning-border)] bg-[var(--tv-warning-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--tv-warning)]">
      <Eye className="w-3 h-3" />
      View Only
    </span>
  );
}

export function StatusBadge({ status }: { status: 'ACTIVE' | 'REVOKED' }) {
  if (status === 'ACTIVE') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--tv-success-border)] bg-[var(--tv-success-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--tv-success)]">
        <CheckCircle2 className="w-3 h-3" />
        Active
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--tv-danger-border)] bg-[var(--tv-danger-bg)] px-2.5 py-0.5 text-xs font-medium text-[var(--tv-danger)]">
      <Ban className="w-3 h-3" />
      Revoked
    </span>
  );
}

const ACTION_STYLES: Record<AuditAction, string> = {
  LOGIN: 'bg-[var(--tv-surface-primary)] text-[var(--tv-text-secondary)] border-[var(--tv-border-line)]',
  UPLOAD: 'bg-[var(--tv-info-bg)] text-[var(--tv-accent-secondary)] border-[var(--tv-info-border)]',
  SHARE: 'bg-[var(--tv-accent-primary)]/15 text-[var(--tv-accent-secondary)] border-[var(--tv-accent-primary)]/40',
  REVOKE: 'bg-[var(--tv-warning-bg)] text-[var(--tv-warning)] border-[var(--tv-warning-border)]',
  VIEW: 'bg-[var(--tv-success-bg)] text-[var(--tv-success)] border-[var(--tv-success-border)]',
  DOWNLOAD: 'bg-[#15292E] text-[#7DD3FC] border-[#294D56]',
  DELETE: 'bg-[var(--tv-danger-bg)] text-[var(--tv-danger)] border-[var(--tv-danger-border)]',
  ADMIN_INSPECT: 'bg-[#202B2F] text-[#B8D8CE] border-[#39514C]',
};

export function AuditActionBadge({ action }: { action: AuditAction }) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold tracking-wide ${ACTION_STYLES[action]}`}
    >
      {action}
    </span>
  );
}
