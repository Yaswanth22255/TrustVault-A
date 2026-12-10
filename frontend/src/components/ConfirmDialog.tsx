import { AlertTriangle } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  danger = true,
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#111619]/75 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-[var(--tv-border-line)] bg-[var(--tv-surface-secondary)] p-6 shadow-2xl">
        <div className="flex items-start gap-3">
          <div
            className={`rounded-full p-2 ${
              danger
                ? 'bg-[var(--tv-danger-bg)] text-[var(--tv-danger)]'
                : 'bg-[var(--tv-info-bg)] text-[var(--tv-accent-secondary)]'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h2 id="confirm-dialog-title" className="text-base font-semibold text-[var(--tv-text-primary)]">
              {title}
            </h2>
            <p className="mt-1.5 text-sm text-[var(--tv-text-secondary)] leading-relaxed">{description}</p>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg border border-[var(--tv-border-line)] bg-[var(--tv-surface-primary)] px-4 py-2 text-sm font-medium text-[var(--tv-text-primary)] hover:border-[var(--tv-accent-primary)] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className={`rounded-lg px-4 py-2 text-sm font-semibold text-[var(--tv-bg-main)] disabled:opacity-50 ${
              danger
                ? 'bg-[var(--tv-danger)] hover:bg-[#EB9494]'
                : 'bg-[var(--tv-accent-primary)] hover:bg-[var(--tv-accent-secondary)]'
            }`}
          >
            {busy ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
