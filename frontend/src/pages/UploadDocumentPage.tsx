import { FileUp, Lock, ShieldCheck } from 'lucide-react';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppShell } from '../components/AppShell';
import { useToast } from '../context/ToastContext';
import { apiRequest, ApiError } from '../lib/apiClient';
import type { DocumentItem } from '../types/api';
import { formatBytes } from '../utils/format';

export function UploadDocumentPage() {
  const { notify } = useToast();
  const navigate = useNavigate();

  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const chosen = e.target.files?.[0] ?? null;
    setFile(chosen);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Please select a file to upload.');
      return;
    }

    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiRequest<{ document: DocumentItem }>('/api/documents', {
        method: 'POST',
        body: formData,
      });
      notify('success', `Uploaded "${res.document.originalFilename}" to private storage`);
      navigate(`/documents/${res.document.id}/preview`);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Upload failed';
      setError(msg);
      notify('error', msg);
    } finally {
      setUploading(false);
    }
  };

  return (
    <AppShell
      title="Upload Document"
      subtitle="Files are validated by magic-byte signature and stored privately with zero public URLs"
    >
      <div className="mx-auto max-w-2xl">
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200 bg-white p-8 shadow-xs space-y-6"
        >
          <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 flex items-start gap-3">
            <Lock className="h-5 w-5 text-blue-700 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-700 leading-relaxed">
              <p className="font-semibold text-slate-900">Private by Default</p>
              <p className="mt-0.5">
                Only your authenticated account can access this file until you explicitly share it.
                Allowed types: PDF, PNG, JPG, WEBP, TXT, MD, CSV, JSON, DOCX, XLSX (up to 25 MB).
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              {error}
            </div>
          )}

          <label
            htmlFor="document-file"
            className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-6 py-12 text-center hover:border-blue-500 hover:bg-blue-50/30 transition-colors"
          >
            <FileUp className="h-10 w-10 text-slate-400" />
            <span className="mt-3 text-sm font-semibold text-slate-900">
              {file ? file.name : 'Choose a confidential file to upload'}
            </span>
            <span className="mt-1 text-xs text-slate-500">
              {file
                ? `${formatBytes(file.size)} • ${file.type || 'Detected on backend'}`
                : 'Click to browse from your device'}
            </span>
            <input
              id="document-file"
              type="file"
              onChange={handleFileChange}
              className="sr-only"
            />
          </label>

          <div className="flex items-center justify-between pt-2">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              SHA-256 checksum &amp; UPLOAD audit event recorded atomically
            </div>
            <button
              type="submit"
              disabled={!file || uploading}
              className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              {uploading ? 'Encrypting & Uploading...' : 'Upload Securely'}
            </button>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
