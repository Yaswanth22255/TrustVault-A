import { Eye, Download, Shield, Ban, CheckCircle2 } from 'lucide-react';
import type { AuditAction, SharePermission } from '../types/api';

export function PermissionBadge({ role }: { role: 'OWNER' | SharePermission }) {
  if (role === 'OWNER') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-medium text-white">
        <Shield className="w-3 h-3" />
        Owner
      </span>
    );
  }
  if (role === 'DOWNLOAD') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-xs font-medium text-blue-800">
        <Download className="w-3 h-3" />
        View &amp; Download
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-medium text-amber-800">
      <Eye className="w-3 h-3" />
      View Only
    </span>
  );
}

export function StatusBadge({ status }: { status: 'ACTIVE' | 'REVOKED' }) {
  if (status === 'ACTIVE') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
        <CheckCircle2 className="w-3 h-3" />
        Active
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-xs font-medium text-rose-800">
      <Ban className="w-3 h-3" />
      Revoked
    </span>
  );
}

const ACTION_STYLES: Record<AuditAction, string> = {
  LOGIN: 'bg-slate-100 text-slate-700 border-slate-200',
  UPLOAD: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  SHARE: 'bg-blue-50 text-blue-700 border-blue-200',
  REVOKE: 'bg-amber-50 text-amber-800 border-amber-200',
  VIEW: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  DOWNLOAD: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  DELETE: 'bg-rose-50 text-rose-700 border-rose-200',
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
